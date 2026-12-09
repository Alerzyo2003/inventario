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

-- Una sola credencial biométrica activa por usuario.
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
