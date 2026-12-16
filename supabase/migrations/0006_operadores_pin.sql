-- ============================================================
-- INVENTARIO CLÍNICA DIGNIDAD — 0006 Operadores con PIN
--
-- Reemplaza la confirmación biométrica por identificación con PIN
-- en un notebook compartido de la clínica (modelo kiosco).
--
-- Por qué:
--   La huella exigía el teléfono personal de cada trabajador, lo que
--   requiere consentimiento escrito y que el empleador asuma los
--   costos (ORD. N°755 de la Dirección del Trabajo). Con un equipo
--   de la clínica y un PIN, ese problema desaparece: el PIN no es
--   dato biométrico ni dispositivo personal.
--
-- Qué cambia:
--   - Tabla `operators`: quién puede retirar, sin cuenta de Supabase.
--   - PIN cifrado con bcrypt vía pgcrypto. Nunca se guarda en claro.
--   - Bloqueo temporal tras varios intentos fallidos.
--   - `stock_movements.operator_id`: quién retiró de verdad, separado
--     de `user_id`, que es la cuenta con la que se abrió el notebook.
--
-- Idempotente. Ejecutar después de 0005.
-- ============================================================

begin;

create extension if not exists pgcrypto with schema extensions;

-- ------------------------------------------------------------
-- 1) Operadores
-- ------------------------------------------------------------
create table if not exists public.operators (
  id uuid primary key default extensions.gen_random_uuid(),
  full_name text not null check (char_length(trim(full_name)) between 2 and 120),
  role_label text not null default 'Asistente',
  pin_hash text not null,
  is_active boolean not null default true,
  failed_attempts integer not null default 0,
  locked_until timestamptz,
  last_used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists operators_active_idx on public.operators (is_active, full_name);

alter table public.operators enable row level security;

-- La lista de nombres se muestra en el kiosco, pero el hash del PIN
-- jamás debe viajar al navegador: por eso el cliente lee una vista,
-- no la tabla.
drop policy if exists "operators_admin_all" on public.operators;
create policy "operators_admin_all"
on public.operators for all to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

revoke all on public.operators from anon, authenticated;
grant select, insert, update, delete on public.operators to authenticated;

-- Vista pública del kiosco: solo lo necesario para dibujar la grilla.
create or replace view public.operator_directory
with (security_invoker = false) as
  select id, full_name, role_label
  from public.operators
  where is_active = true
  order by full_name;

revoke all on public.operator_directory from anon;
grant select on public.operator_directory to authenticated;

-- ------------------------------------------------------------
-- 2) Quién retiró, separado de con qué cuenta se abrió el equipo
-- ------------------------------------------------------------
alter table public.stock_movements
  add column if not exists operator_id uuid references public.operators(id) on delete set null;

create index if not exists movements_operator_idx on public.stock_movements (operator_id, created_at desc);

-- ------------------------------------------------------------
-- 3) Alta y cambio de PIN (solo administración)
--    El PIN viaja en claro hasta aquí y sale cifrado; nunca se
--    almacena ni se registra sin cifrar.
-- ------------------------------------------------------------
create or replace function public.set_operator_pin(
  p_operator_id uuid,
  p_pin text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Solo administración puede cambiar un PIN.';
  end if;

  if p_pin is null or p_pin !~ '^[0-9]{4,8}$' then
    raise exception 'El PIN debe tener entre 4 y 8 dígitos.';
  end if;

  -- Un PIN de dígitos repetidos o consecutivos se adivina de inmediato.
  if p_pin ~ '^(.)\1+$' or p_pin in ('1234','12345','123456','0000','1111') then
    raise exception 'Ese PIN es demasiado fácil de adivinar. Elige otro.';
  end if;

  update public.operators
  set pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf', 10)),
      failed_attempts = 0,
      locked_until = null
  where id = p_operator_id;

  if not found then
    raise exception 'El operador no existe.';
  end if;
end;
$$;

revoke all on function public.set_operator_pin(uuid, text) from public, anon;
grant execute on function public.set_operator_pin(uuid, text) to authenticated;

create or replace function public.create_operator(
  p_full_name text,
  p_role_label text,
  p_pin text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'Solo administración puede crear operadores.';
  end if;

  if p_pin is null or p_pin !~ '^[0-9]{4,8}$' then
    raise exception 'El PIN debe tener entre 4 y 8 dígitos.';
  end if;

  if p_pin ~ '^(.)\1+$' or p_pin in ('1234','12345','123456','0000','1111') then
    raise exception 'Ese PIN es demasiado fácil de adivinar. Elige otro.';
  end if;

  insert into public.operators (full_name, role_label, pin_hash)
  values (
    trim(p_full_name),
    coalesce(nullif(trim(p_role_label), ''), 'Asistente'),
    extensions.crypt(p_pin, extensions.gen_salt('bf', 10))
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.create_operator(text, text, text) from public, anon;
grant execute on function public.create_operator(text, text, text) to authenticated;

-- ------------------------------------------------------------
-- 4) Verificación del PIN
--    Solo `service_role`: la comprobación ocurre en el servidor, nunca
--    en el navegador. Bloquea 5 minutos tras 5 intentos fallidos, para
--    que no se pueda probar PIN por PIN.
-- ------------------------------------------------------------
create or replace function public.verify_operator_pin(
  p_operator_id uuid,
  p_pin text
)
returns table (ok boolean, full_name text, locked_seconds integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_operator public.operators%rowtype;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'La verificación del PIN solo puede hacerla el servidor.';
  end if;

  select * into v_operator
  from public.operators
  where id = p_operator_id and is_active = true
  for update;

  if not found then
    return query select false, null::text, 0;
    return;
  end if;

  if v_operator.locked_until is not null and v_operator.locked_until > now() then
    return query select
      false,
      v_operator.full_name,
      ceil(extract(epoch from (v_operator.locked_until - now())))::integer;
    return;
  end if;

  if p_pin is null or extensions.crypt(p_pin, v_operator.pin_hash) <> v_operator.pin_hash then
    update public.operators
    set failed_attempts = failed_attempts + 1,
        locked_until = case when failed_attempts + 1 >= 5 then now() + interval '5 minutes' else null end
    where id = p_operator_id;

    return query select
      false,
      v_operator.full_name,
      case when v_operator.failed_attempts + 1 >= 5 then 300 else 0 end;
    return;
  end if;

  update public.operators
  set failed_attempts = 0, locked_until = null, last_used_at = now()
  where id = p_operator_id;

  return query select true, v_operator.full_name, 0;
end;
$$;

revoke all on function public.verify_operator_pin(uuid, text) from public, anon, authenticated;
grant execute on function public.verify_operator_pin(uuid, text) to service_role;

-- ------------------------------------------------------------
-- 5) Retiro y devolución atribuidos al operador
-- ------------------------------------------------------------
create or replace function public.register_withdrawal_batch_operator(
  p_account_id uuid,
  p_operator_id uuid,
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
    raise exception 'El retiro debe registrarse desde el servidor.';
  end if;

  if p_account_id is null or not exists (
    select 1 from public.profiles where id = p_account_id
  ) then
    raise exception 'La cuenta que abrió el equipo no existe.';
  end if;

  -- El operador se bloquea en esta transacción: si administración lo
  -- desactiva en paralelo, el retiro no se registra a medias.
  perform 1
  from public.operators
  where id = p_operator_id and is_active = true
  for update;
  if not found then
    raise exception 'Tu usuario fue desactivado. Avisa a administración.';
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

  select count(distinct item.value->>'product_id') into v_distinct
  from jsonb_array_elements(p_items) as item(value);
  if v_distinct <> v_count then
    raise exception 'Hay un insumo repetido en la lista. Súmalo en una sola línea.';
  end if;

  if p_notes is not null and char_length(p_notes) > 300 then
    raise exception 'La observación no puede superar los 300 caracteres.';
  end if;

  -- Orden estable por id para evitar bloqueos cruzados entre retiros simultáneos.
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

    update public.products set stock = stock - v_quantity where id = v_product_id;

    insert into public.stock_movements (
      product_id, user_id, operator_id, movement_type, quantity,
      stock_before, stock_after, notes
    ) values (
      v_product_id, p_account_id, p_operator_id, 'retiro', v_quantity,
      v_stock, v_stock - v_quantity, nullif(trim(p_notes), '')
    ) returning id into v_movement_id;

    v_movement_ids := array_append(v_movement_ids, v_movement_id);
  end loop;

  return v_movement_ids;
end;
$$;

revoke all on function public.register_withdrawal_batch_operator(uuid, uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.register_withdrawal_batch_operator(uuid, uuid, jsonb, text) to service_role;

create or replace function public.register_return_operator(
  p_account_id uuid,
  p_operator_id uuid,
  p_original_movement_id uuid,
  p_quantity numeric,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_original public.stock_movements%rowtype;
  v_returned numeric(12,2);
  v_stock numeric(12,2);
  v_movement_id uuid;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'La devolución debe registrarse desde el servidor.';
  end if;

  perform 1 from public.operators where id = p_operator_id and is_active = true for update;
  if not found then
    raise exception 'Tu usuario fue desactivado. Avisa a administración.';
  end if;

  if p_quantity is null or p_quantity <= 0 or p_quantity > 1000000 then
    raise exception 'La cantidad debe ser mayor que cero y válida.';
  end if;

  select * into v_original
  from public.stock_movements
  where id = p_original_movement_id and movement_type = 'retiro'
  for update;

  if not found then
    raise exception 'El retiro original no existe.';
  end if;

  -- Solo se devuelve lo que uno mismo retiró.
  if v_original.operator_id is distinct from p_operator_id then
    raise exception 'Solo puedes devolver insumos de tus propios retiros.';
  end if;

  select coalesce(sum(quantity), 0) into v_returned
  from public.stock_movements
  where related_movement_id = v_original.id and movement_type = 'devolucion';

  if v_returned + p_quantity > v_original.quantity then
    raise exception 'Solo quedan % por devolver de ese retiro.', v_original.quantity - v_returned;
  end if;

  select stock into v_stock
  from public.products
  where id = v_original.product_id and is_active = true
  for update;

  if not found then
    raise exception 'El insumo no existe o está inactivo.';
  end if;

  update public.products set stock = stock + p_quantity where id = v_original.product_id;

  insert into public.stock_movements (
    product_id, user_id, operator_id, movement_type, quantity,
    stock_before, stock_after, notes, related_movement_id
  ) values (
    v_original.product_id, p_account_id, p_operator_id, 'devolucion', p_quantity,
    v_stock, v_stock + p_quantity, nullif(trim(p_notes), ''), v_original.id
  ) returning id into v_movement_id;

  return v_movement_id;
end;
$$;

revoke all on function public.register_return_operator(uuid, uuid, uuid, numeric, text) from public, anon, authenticated;
grant execute on function public.register_return_operator(uuid, uuid, uuid, numeric, text) to service_role;

-- ------------------------------------------------------------
-- 6) Pendientes por devolver, ahora por operador
-- ------------------------------------------------------------
create or replace function public.get_operator_returnables(p_operator_id uuid)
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
  join public.products as product on product.id = withdrawal.product_id
  left join lateral (
    select sum(devolucion.quantity) as total
    from public.stock_movements as devolucion
    where devolucion.related_movement_id = withdrawal.id
      and devolucion.movement_type = 'devolucion'
  ) as returned on true
  where withdrawal.operator_id = p_operator_id
    and withdrawal.movement_type = 'retiro'
    and withdrawal.quantity - coalesce(returned.total, 0) > 0
  order by withdrawal.created_at desc
  limit 50;
$$;

revoke all on function public.get_operator_returnables(uuid) from public, anon;
grant execute on function public.get_operator_returnables(uuid) to authenticated, service_role;

-- ------------------------------------------------------------
-- 7) El historial debe poder mostrar el nombre del operador
--    sin exponer su PIN. La policy de lectura se amplía a
--    cualquier cuenta autenticada: ya no hay "movimientos propios",
--    porque la cuenta del notebook es compartida.
-- ------------------------------------------------------------
drop policy if exists "movements_read_own_or_admin" on public.stock_movements;
create policy "movements_read_authenticated"
on public.stock_movements for select to authenticated
using (true);

commit;

-- FIN 0006.
-- Tras ejecutarla, crea los operadores desde Inventario → Operadores.
