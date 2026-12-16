-- ============================================================
-- INVENTARIO CLÍNICA DIGNIDAD
-- Ejecutar completo en Supabase > SQL Editor.
-- Roles: admin / worker. No habilita registro público desde la app.
-- ============================================================

create extension if not exists pgcrypto with schema extensions;

-- 1) Perfiles de acceso vinculados a Supabase Auth.
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default 'Usuario',
  role text not null default 'worker' check (role in ('admin', 'worker')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2) Catálogo de productos e insumos.
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 120),
  sku text unique,
  category text not null default 'General',
  unit text not null default 'unidad',
  stock numeric(12,2) not null default 0 check (stock >= 0),
  minimum_stock numeric(12,2) not null default 0 check (minimum_stock >= 0),
  is_active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3) Libro de movimientos. Los registros se agregan por funciones RPC;
-- no se permite a la aplicación editar ni borrar el historial.
create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete restrict,
  user_id uuid not null references public.profiles(id) on delete restrict,
  movement_type text not null check (movement_type in ('ingreso', 'retiro')),
  quantity numeric(12,2) not null check (quantity > 0),
  stock_before numeric(12,2) not null check (stock_before >= 0),
  stock_after numeric(12,2) not null check (stock_after >= 0),
  notes text check (notes is null or char_length(notes) <= 300),
  created_at timestamptz not null default now()
);

create index if not exists products_name_idx on public.products (name);
create index if not exists products_active_idx on public.products (is_active);
create index if not exists movements_created_at_idx on public.stock_movements (created_at desc);
create index if not exists movements_product_idx on public.stock_movements (product_id);
create index if not exists movements_user_idx on public.stock_movements (user_id, created_at desc);

-- Actualización automática de updated_at.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

drop trigger if exists products_set_updated_at on public.products;
create trigger products_set_updated_at
before update on public.products
for each row execute function public.set_updated_at();

-- Al crear un usuario desde Supabase Auth, se crea un perfil trabajador.
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  v_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'Usuario'
  );

  insert into public.profiles (id, full_name, role)
  values (new.id, v_name, 'worker')
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- Crear perfiles para cuentas que ya existían antes de ejecutar este SQL.
insert into public.profiles (id, full_name, role)
select
  users.id,
  coalesce(
    nullif(trim(users.raw_user_meta_data ->> 'full_name'), ''),
    nullif(split_part(coalesce(users.email, ''), '@', 1), ''),
    'Usuario'
  ),
  'worker'
from auth.users as users
on conflict (id) do nothing;

-- Función auxiliar: se ejecuta con permisos de su propietario y solo devuelve
-- si el usuario autenticado tiene rol admin. search_path vacío por seguridad.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and role = 'admin'
  );
$$;

revoke all on function public.is_admin() from public;
revoke all on function public.is_admin() from anon;
grant execute on function public.is_admin() to authenticated;

-- RLS: todas las tablas tienen Row Level Security activado.
alter table public.profiles enable row level security;
alter table public.products enable row level security;
alter table public.stock_movements enable row level security;

drop policy if exists "profiles_read_self_or_admin" on public.profiles;
create policy "profiles_read_self_or_admin"
on public.profiles for select to authenticated
using (id = (select auth.uid()) or (select public.is_admin()));

-- Trabajadores y administradores pueden consultar productos activos.
drop policy if exists "products_read_active_or_admin" on public.products;
create policy "products_read_active_or_admin"
on public.products for select to authenticated
using (is_active = true or (select public.is_admin()));

-- Solo administración puede crear, editar y desactivar insumos.
drop policy if exists "products_admin_insert" on public.products;
create policy "products_admin_insert"
on public.products for insert to authenticated
with check ((select public.is_admin()));

drop policy if exists "products_admin_update" on public.products;
create policy "products_admin_update"
on public.products for update to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

drop policy if exists "products_admin_delete" on public.products;
create policy "products_admin_delete"
on public.products for delete to authenticated
using ((select public.is_admin()));

-- Administración ve todos los movimientos; cada trabajador ve los propios.
drop policy if exists "movements_read_own_or_admin" on public.stock_movements;
create policy "movements_read_own_or_admin"
on public.stock_movements for select to authenticated
using (user_id = (select auth.uid()) or (select public.is_admin()));

-- Permisos explícitos de acceso a través de la Data API.
grant usage on schema public to authenticated;
grant select on public.profiles to authenticated;
grant select, insert, update, delete on public.products to authenticated;
grant select on public.stock_movements to authenticated;
revoke insert, update, delete, truncate, references, trigger on public.stock_movements from anon, authenticated;
revoke insert, update, delete on public.profiles from anon, authenticated;

-- 4) Registrar retiro: valida al usuario, bloquea el producto, verifica stock,
-- descuenta y escribe el movimiento dentro de una única transacción.
create or replace function public.register_withdrawal(
  p_product_id uuid,
  p_quantity numeric,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_stock numeric(12,2);
  v_movement_id uuid;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'Debes iniciar sesión para registrar un retiro.';
  end if;

  if not exists (select 1 from public.profiles where id = v_user_id) then
    raise exception 'Tu usuario no tiene un perfil activo.';
  end if;

  if p_quantity is null or p_quantity <= 0 or p_quantity > 1000000 then
    raise exception 'La cantidad debe ser mayor que cero y válida.';
  end if;

  if p_notes is not null and char_length(p_notes) > 300 then
    raise exception 'La observación no puede superar los 300 caracteres.';
  end if;

  select stock
    into v_stock
    from public.products
   where id = p_product_id
     and is_active = true
   for update;

  if not found then
    raise exception 'El insumo no existe o está inactivo.';
  end if;

  if v_stock < p_quantity then
    raise exception 'Stock insuficiente. Disponible: %', v_stock;
  end if;

  update public.products
     set stock = stock - p_quantity
   where id = p_product_id;

  insert into public.stock_movements (
    product_id, user_id, movement_type, quantity,
    stock_before, stock_after, notes
  ) values (
    p_product_id, v_user_id, 'retiro', p_quantity,
    v_stock, v_stock - p_quantity, nullif(trim(p_notes), '')
  ) returning id into v_movement_id;

  return v_movement_id;
end;
$$;

-- 5) Registrar ingreso/reposición: solo administración.
create or replace function public.register_stock_entry(
  p_product_id uuid,
  p_quantity numeric,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_stock numeric(12,2);
  v_movement_id uuid;
begin
  v_user_id := auth.uid();
  if v_user_id is null or not public.is_admin() then
    raise exception 'Solo administración puede ingresar stock.';
  end if;

  if p_quantity is null or p_quantity <= 0 or p_quantity > 1000000 then
    raise exception 'La cantidad debe ser mayor que cero y válida.';
  end if;

  if p_notes is not null and char_length(p_notes) > 300 then
    raise exception 'La observación no puede superar los 300 caracteres.';
  end if;

  select stock
    into v_stock
    from public.products
   where id = p_product_id
     and is_active = true
   for update;

  if not found then
    raise exception 'El insumo no existe o está inactivo.';
  end if;

  update public.products
     set stock = stock + p_quantity
   where id = p_product_id;

  insert into public.stock_movements (
    product_id, user_id, movement_type, quantity,
    stock_before, stock_after, notes
  ) values (
    p_product_id, v_user_id, 'ingreso', p_quantity,
    v_stock, v_stock + p_quantity, nullif(trim(p_notes), '')
  ) returning id into v_movement_id;

  return v_movement_id;
end;
$$;

-- Las funciones RPC solo pueden invocarse con una sesión autenticada.
revoke all on function public.register_withdrawal(uuid, numeric, text) from public;
revoke all on function public.register_withdrawal(uuid, numeric, text) from anon;
grant execute on function public.register_withdrawal(uuid, numeric, text) to authenticated;

revoke all on function public.register_stock_entry(uuid, numeric, text) from public;
revoke all on function public.register_stock_entry(uuid, numeric, text) from anon;
grant execute on function public.register_stock_entry(uuid, numeric, text) to authenticated;

-- FIN. Después de ejecutar, designa el primer administrador con el SQL del README.
-- ============================================================
-- INVENTARIO CLÍNICA DIGNIDAD — MIGRACIÓN WEBAuthn
-- Ejecutar UNA VEZ en Supabase > SQL Editor sobre la base existente.
-- Protege retiros: solo el servidor puede ejecutar el RPC después
-- de verificar una firma WebAuthn y userVerification.
-- ============================================================

create table if not exists public.webauthn_credentials (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  credential_id text not null unique,
  public_key text not null,
  counter bigint not null default 0 check (counter >= 0),
  transports text[] not null default '{}',
  device_type text not null default 'singleDevice',
  backed_up boolean not null default false,
  device_name text not null default 'Este dispositivo',
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

create index if not exists webauthn_credentials_user_idx
  on public.webauthn_credentials(user_id, created_at desc);

-- Una sola credencial biométrica activa por cuenta.
create unique index if not exists webauthn_credentials_one_per_user_idx
  on public.webauthn_credentials(user_id);

create table if not exists public.webauthn_challenges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  purpose text not null check (purpose in ('register', 'withdraw')),
  challenge text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '5 minutes'),
  used_at timestamptz
);

create index if not exists webauthn_challenges_user_idx
  on public.webauthn_challenges(user_id, purpose, expires_at desc);

alter table public.webauthn_credentials enable row level security;
alter table public.webauthn_challenges enable row level security;

-- Ningún cliente del navegador puede leer o escribir claves públicas,
-- credenciales o challenges. Solo las rutas Node del servidor usan service_role.
revoke all on public.webauthn_credentials from public, anon, authenticated;
revoke all on public.webauthn_challenges from public, anon, authenticated;
grant all on public.webauthn_credentials to service_role;
grant all on public.webauthn_challenges to service_role;

-- IMPORTANTE: revocar el RPC anterior, que permitía retiro directo con solo
-- una sesión Supabase. La UI no debe poder saltarse la verificación WebAuthn.
revoke all on function public.register_withdrawal(uuid, numeric, text) from public;
revoke all on function public.register_withdrawal(uuid, numeric, text) from anon;
revoke all on function public.register_withdrawal(uuid, numeric, text) from authenticated;

-- Nuevo RPC exclusivamente servidor -> servidor. auth.role() debe ser service_role;
-- p_user_id lo determina la ruta después de validar sesión + firma WebAuthn.
create or replace function public.register_withdrawal_biometric(
  p_user_id uuid,
  p_product_id uuid,
  p_quantity numeric,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_stock numeric(12,2);
  v_movement_id uuid;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'El retiro requiere validación biométrica del servidor.';
  end if;

  if p_user_id is null or not exists (
    select 1 from public.profiles where id = p_user_id and role in ('admin', 'worker')
  ) then
    raise exception 'El usuario no existe o no tiene un perfil activo.';
  end if;

  if p_quantity is null or p_quantity <= 0 or p_quantity > 1000000 then
    raise exception 'La cantidad debe ser mayor que cero y válida.';
  end if;

  if p_notes is not null and char_length(p_notes) > 300 then
    raise exception 'La observación no puede superar los 300 caracteres.';
  end if;

  select stock into v_stock
  from public.products
  where id = p_product_id and is_active = true
  for update;

  if not found then
    raise exception 'El insumo no existe o está inactivo.';
  end if;

  if v_stock < p_quantity then
    raise exception 'Stock insuficiente. Disponible: %', v_stock;
  end if;

  update public.products
  set stock = stock - p_quantity
  where id = p_product_id;

  insert into public.stock_movements (
    product_id, user_id, movement_type, quantity,
    stock_before, stock_after, notes
  ) values (
    p_product_id, p_user_id, 'retiro', p_quantity,
    v_stock, v_stock - p_quantity, nullif(trim(p_notes), '')
  ) returning id into v_movement_id;

  return v_movement_id;
end;
$$;

revoke all on function public.register_withdrawal_biometric(uuid, uuid, numeric, text) from public;
revoke all on function public.register_withdrawal_biometric(uuid, uuid, numeric, text) from anon;
revoke all on function public.register_withdrawal_biometric(uuid, uuid, numeric, text) from authenticated;
grant execute on function public.register_withdrawal_biometric(uuid, uuid, numeric, text) to service_role;

-- FIN DE MIGRACIÓN WEBAuthn.
