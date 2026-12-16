-- ============================================================
-- INVENTARIO CLÍNICA DIGNIDAD — 0005 Gestión real de inventario
--
-- Qué agrega:
--   1. Campos operativos del insumo (código de barras, proveedor,
--      ubicación, lote y vencimiento en uso, costo unitario).
--   2. Movimiento de tipo 'ajuste' para cuadrar el stock físico.
--   3. Retiro de varios insumos con UNA sola verificación biométrica.
--   4. Función de pendientes por devolver (reemplaza el cálculo en JS).
--   5. Índices y catálogo de categorías para evitar duplicados.
--
-- Idempotente: se puede ejecutar varias veces sin romper nada.
-- Ejecutar en Supabase > SQL Editor después de 0004.
-- ============================================================

begin;

-- ------------------------------------------------------------
-- 1) Campos operativos del insumo
-- ------------------------------------------------------------
alter table public.products
  add column if not exists barcode text,
  add column if not exists supplier text,
  add column if not exists location text,
  add column if not exists unit_cost numeric(12,2),
  add column if not exists batch_code text,
  add column if not exists expiry_date date;

-- El código de barras es único, pero puede quedar vacío en insumos a granel.
create unique index if not exists products_barcode_key
  on public.products (barcode)
  where barcode is not null;

alter table public.products
  drop constraint if exists products_unit_cost_check;
alter table public.products
  add constraint products_unit_cost_check
  check (unit_cost is null or unit_cost >= 0);

create index if not exists products_category_idx on public.products (category);
create index if not exists products_expiry_idx
  on public.products (expiry_date)
  where expiry_date is not null;

-- ------------------------------------------------------------
-- 2) Catálogo de categorías (evita "Odontología" vs "odontologia")
-- ------------------------------------------------------------
create table if not exists public.product_categories (
  name text primary key check (char_length(trim(name)) between 2 and 80),
  created_at timestamptz not null default now()
);

insert into public.product_categories (name)
select distinct trim(category)
from public.products
where trim(coalesce(category, '')) <> ''
on conflict (name) do nothing;

insert into public.product_categories (name) values
  ('Odontología'), ('Esterilización'), ('Radiografía'),
  ('Protección personal'), ('Aseo y desinfección'),
  ('Prótesis'), ('Oficina'), ('General')
on conflict (name) do nothing;

alter table public.product_categories enable row level security;

drop policy if exists "categories_read_authenticated" on public.product_categories;
create policy "categories_read_authenticated"
on public.product_categories for select to authenticated
using (true);

drop policy if exists "categories_admin_write" on public.product_categories;
create policy "categories_admin_write"
on public.product_categories for insert to authenticated
with check ((select public.is_admin()));

grant select, insert on public.product_categories to authenticated;

-- ------------------------------------------------------------
-- 3) Nuevo tipo de movimiento: 'ajuste'
--    Permite corregir el stock cuando el conteo físico no cuadra.
--    stock_after puede ser mayor o menor que stock_before.
-- ------------------------------------------------------------
alter table public.stock_movements
  drop constraint if exists stock_movements_movement_type_check;
alter table public.stock_movements
  add constraint stock_movements_movement_type_check
  check (movement_type in ('ingreso', 'retiro', 'devolucion', 'ajuste'));

-- Lote y vencimiento declarados en el ingreso, para trazabilidad.
alter table public.stock_movements
  add column if not exists batch_code text,
  add column if not exists expiry_date date;

-- ------------------------------------------------------------
-- 4) Ingreso de stock con lote/vencimiento (reemplaza al anterior)
-- ------------------------------------------------------------
create or replace function public.register_stock_entry(
  p_product_id uuid,
  p_quantity numeric,
  p_notes text default null,
  p_batch_code text default null,
  p_expiry_date date default null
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

  if p_expiry_date is not null and p_expiry_date < current_date then
    raise exception 'La fecha de vencimiento no puede ser anterior a hoy.';
  end if;

  select stock into v_stock
  from public.products
  where id = p_product_id and is_active = true
  for update;

  if not found then
    raise exception 'El insumo no existe o está inactivo.';
  end if;

  update public.products
  set stock = stock + p_quantity,
      batch_code = coalesce(nullif(trim(p_batch_code), ''), batch_code),
      expiry_date = coalesce(p_expiry_date, expiry_date)
  where id = p_product_id;

  insert into public.stock_movements (
    product_id, user_id, movement_type, quantity,
    stock_before, stock_after, notes, batch_code, expiry_date
  ) values (
    p_product_id, v_user_id, 'ingreso', p_quantity,
    v_stock, v_stock + p_quantity, nullif(trim(p_notes), ''),
    nullif(trim(p_batch_code), ''), p_expiry_date
  ) returning id into v_movement_id;

  return v_movement_id;
end;
$$;

revoke all on function public.register_stock_entry(uuid, numeric, text, text, date) from public, anon;
grant execute on function public.register_stock_entry(uuid, numeric, text, text, date) to authenticated;

-- ------------------------------------------------------------
-- 5) Ajuste de inventario (cuadratura de conteo físico)
--    Se exige una observación: todo ajuste debe tener motivo.
-- ------------------------------------------------------------
create or replace function public.register_stock_adjustment(
  p_product_id uuid,
  p_counted_stock numeric,
  p_notes text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_stock numeric(12,2);
  v_difference numeric(12,2);
  v_movement_id uuid;
begin
  v_user_id := auth.uid();
  if v_user_id is null or not public.is_admin() then
    raise exception 'Solo administración puede ajustar el inventario.';
  end if;

  if p_counted_stock is null or p_counted_stock < 0 or p_counted_stock > 1000000 then
    raise exception 'El stock contado debe ser un número válido mayor o igual a cero.';
  end if;

  if p_notes is null or char_length(trim(p_notes)) < 3 then
    raise exception 'Todo ajuste necesita un motivo de al menos 3 caracteres.';
  end if;

  if char_length(p_notes) > 300 then
    raise exception 'El motivo no puede superar los 300 caracteres.';
  end if;

  select stock into v_stock
  from public.products
  where id = p_product_id
  for update;

  if not found then
    raise exception 'El insumo no existe.';
  end if;

  v_difference := p_counted_stock - v_stock;
  if v_difference = 0 then
    raise exception 'El stock contado es igual al registrado. No hay nada que ajustar.';
  end if;

  update public.products
  set stock = p_counted_stock
  where id = p_product_id;

  insert into public.stock_movements (
    product_id, user_id, movement_type, quantity,
    stock_before, stock_after, notes
  ) values (
    p_product_id, v_user_id, 'ajuste', abs(v_difference),
    v_stock, p_counted_stock, trim(p_notes)
  ) returning id into v_movement_id;

  return v_movement_id;
end;
$$;

revoke all on function public.register_stock_adjustment(uuid, numeric, text) from public, anon;
grant execute on function public.register_stock_adjustment(uuid, numeric, text) to authenticated;

-- ------------------------------------------------------------
-- 6) Retiro de VARIOS insumos con una sola verificación biométrica
--    p_items: [{"product_id": "...", "quantity": 2}, ...]
--    Todo se descuenta en una única transacción: si un insumo falla,
--    no se descuenta ninguno.
-- ------------------------------------------------------------
create or replace function public.register_withdrawal_batch_biometric(
  p_user_id uuid,
  p_credential_id uuid,
  p_items jsonb,
  p_notes text default null
)
returns uuid[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
  v_product_id uuid;
  v_quantity numeric(12,2);
  v_stock numeric(12,2);
  v_product_name text;
  v_movement_id uuid;
  v_movement_ids uuid[] := '{}';
  v_count integer;
  v_distinct integer;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'El retiro requiere validación biométrica del servidor.';
  end if;

  if p_user_id is null or not exists (
    select 1 from public.profiles where id = p_user_id and role in ('admin', 'worker')
  ) then
    raise exception 'El usuario no existe o no tiene un perfil activo.';
  end if;

  -- La credencial debe seguir vigente dentro de esta misma transacción:
  -- serializa con una revocación hecha por administración en paralelo.
  perform 1
  from public.webauthn_credentials
  where id = p_credential_id and user_id = p_user_id
  for update;
  if not found then
    raise exception 'El teléfono fue desvinculado. Vuelve a registrar la biometría.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'La lista de insumos no es válida.';
  end if;

  v_count := jsonb_array_length(p_items);
  if v_count = 0 then
    raise exception 'No seleccionaste ningún insumo.';
  end if;
  if v_count > 40 then
    raise exception 'Puedes retirar hasta 40 insumos distintos por vez.';
  end if;

  -- Un mismo producto repetido dos veces produciría un descuento ambiguo.
  select count(distinct item.value->>'product_id') into v_distinct
  from jsonb_array_elements(p_items) as item(value);
  if v_distinct <> v_count then
    raise exception 'Hay un insumo repetido en la lista. Súmalo en una sola línea.';
  end if;

  if p_notes is not null and char_length(p_notes) > 300 then
    raise exception 'La observación no puede superar los 300 caracteres.';
  end if;

  -- Orden estable por id para evitar deadlocks entre retiros simultáneos.
  for v_item in
    select item.value
    from jsonb_array_elements(p_items) as item(value)
    order by (item.value->>'product_id')
  loop
    v_product_id := (v_item->>'product_id')::uuid;
    v_quantity := (v_item->>'quantity')::numeric;

    if v_quantity is null or v_quantity <= 0 or v_quantity > 1000000 then
      raise exception 'La cantidad de cada insumo debe ser mayor que cero y válida.';
    end if;

    select stock, name into v_stock, v_product_name
    from public.products
    where id = v_product_id and is_active = true
    for update;

    if not found then
      raise exception 'Uno de los insumos no existe o está inactivo.';
    end if;

    if v_stock < v_quantity then
      raise exception 'Stock insuficiente de %. Disponible: %', v_product_name, v_stock;
    end if;

    update public.products
    set stock = stock - v_quantity
    where id = v_product_id;

    insert into public.stock_movements (
      product_id, user_id, movement_type, quantity,
      stock_before, stock_after, notes
    ) values (
      v_product_id, p_user_id, 'retiro', v_quantity,
      v_stock, v_stock - v_quantity, nullif(trim(p_notes), '')
    ) returning id into v_movement_id;

    v_movement_ids := array_append(v_movement_ids, v_movement_id);
  end loop;

  return v_movement_ids;
end;
$$;

revoke all on function public.register_withdrawal_batch_biometric(uuid, uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.register_withdrawal_batch_biometric(uuid, uuid, jsonb, text) to service_role;

-- ------------------------------------------------------------
-- 7) Pendientes por devolver, calculado en la base de datos
--    Antes la app traía 500 retiros + sus devoluciones y sumaba en JS.
-- ------------------------------------------------------------
create or replace function public.get_returnable_withdrawals()
returns table (
  id uuid,
  product_id uuid,
  product_name text,
  unit text,
  withdrawn_quantity numeric,
  returned_quantity numeric,
  remaining_quantity numeric,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    withdrawal.id,
    withdrawal.product_id,
    product.name,
    product.unit,
    withdrawal.quantity,
    coalesce(returned.total, 0),
    withdrawal.quantity - coalesce(returned.total, 0),
    withdrawal.created_at
  from public.stock_movements as withdrawal
  join public.products as product
    on product.id = withdrawal.product_id
  left join lateral (
    select sum(devolucion.quantity) as total
    from public.stock_movements as devolucion
    where devolucion.related_movement_id = withdrawal.id
      and devolucion.movement_type = 'devolucion'
  ) as returned on true
  where withdrawal.user_id = auth.uid()
    and withdrawal.movement_type = 'retiro'
    and withdrawal.quantity - coalesce(returned.total, 0) > 0
  order by withdrawal.created_at desc
  limit 100;
$$;

revoke all on function public.get_returnable_withdrawals() from public, anon;
grant execute on function public.get_returnable_withdrawals() to authenticated;

-- ------------------------------------------------------------
-- 8) Resumen del panel calculado en la base de datos
--    Antes "Retiros recientes" contaba los retiros dentro de los
--    últimos 8 movimientos, lo que no significaba nada.
-- ------------------------------------------------------------
create or replace function public.get_inventory_summary()
returns table (
  total_products integer,
  with_stock integer,
  low_stock integer,
  out_of_stock integer,
  expiring_soon integer,
  withdrawals_last_30_days integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select count(*)::integer from public.products where is_active),
    (select count(*)::integer from public.products where is_active and stock > 0),
    (select count(*)::integer from public.products where is_active and stock <= minimum_stock),
    (select count(*)::integer from public.products where is_active and stock = 0),
    (select count(*)::integer from public.products
      where is_active and expiry_date is not null
        and expiry_date <= current_date + interval '60 days'),
    (select count(*)::integer from public.stock_movements
      where movement_type = 'retiro'
        and created_at >= now() - interval '30 days');
$$;

revoke all on function public.get_inventory_summary() from public, anon;
grant execute on function public.get_inventory_summary() to authenticated;

-- ------------------------------------------------------------
-- 9) Limpieza: la versión antigua de 4 parámetros quedó obsoleta
--    cuando 0003 agregó p_credential_id.
-- ------------------------------------------------------------
drop function if exists public.register_withdrawal_biometric(uuid, uuid, numeric, text);
drop function if exists public.register_stock_entry(uuid, numeric, text);

-- Los challenges vencidos no sirven para nada; conviene purgarlos.
create or replace function public.purge_expired_webauthn_challenges()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer;
begin
  delete from public.webauthn_challenges
  where expires_at < now() - interval '1 day';
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke all on function public.purge_expired_webauthn_challenges() from public, anon, authenticated;
grant execute on function public.purge_expired_webauthn_challenges() to service_role;

commit;

-- FIN 0005.
