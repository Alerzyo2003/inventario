-- ============================================================
-- INVENTARIO CLÍNICA DIGNIDAD
-- Flujo rápido de retiros + devoluciones parciales/totales.
-- Ejecutar UNA SOLA VEZ en Supabase > SQL Editor, después de
-- setup.sql, webauthn-migration.sql y webauthn-single-device-migration.sql.
-- ============================================================

begin;

-- Los movimientos de devolución se enlazan al retiro original.
alter table public.stock_movements
  add column if not exists related_movement_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'stock_movements_related_movement_id_fkey'
      and conrelid = 'public.stock_movements'::regclass
  ) then
    alter table public.stock_movements
      add constraint stock_movements_related_movement_id_fkey
      foreign key (related_movement_id)
      references public.stock_movements(id)
      on delete restrict;
  end if;
end;
$$;

-- Habilitar el nuevo tipo de movimiento sin modificar los registros existentes.
alter table public.stock_movements
  drop constraint if exists stock_movements_movement_type_check;
alter table public.stock_movements
  add constraint stock_movements_movement_type_check
  check (movement_type in ('ingreso', 'retiro', 'devolucion'));

create index if not exists stock_movements_related_movement_idx
  on public.stock_movements (related_movement_id)
  where related_movement_id is not null;

-- Las devoluciones también requieren un challenge WebAuthn distinto al de retiros.
alter table public.webauthn_challenges
  drop constraint if exists webauthn_challenges_purpose_check;
alter table public.webauthn_challenges
  add constraint webauthn_challenges_purpose_check
  check (purpose in ('register', 'withdraw', 'return'));

-- Solo la ruta Node del servidor puede ejecutar esta operación con service_role.
-- La devolución debe corresponder a un retiro del mismo usuario y nunca puede
-- superar la cantidad retirada menos lo que ya se haya devuelto anteriormente.
create or replace function public.register_stock_return_biometric(
  p_user_id uuid,
  p_credential_id uuid,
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
  v_original_user_id uuid;
  v_product_id uuid;
  v_original_quantity numeric(12,2);
  v_returned_quantity numeric(12,2);
  v_stock numeric(12,2);
  v_movement_id uuid;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'La devolución requiere validación biométrica del servidor.';
  end if;

  if p_user_id is null or not exists (
    select 1 from public.profiles where id = p_user_id and role in ('admin', 'worker')
  ) then
    raise exception 'El usuario no existe o no tiene un perfil activo.';
  end if;

  -- Serializa con la revocación de la credencial y evita retiros/devoluciones
  -- que continúen después de que administración desvincule el dispositivo.
  perform 1
  from public.webauthn_credentials
  where id = p_credential_id and user_id = p_user_id
  for update;
  if not found then
    raise exception 'El teléfono fue desvinculado. Vuelve a registrar la biometría.';
  end if;

  if p_quantity is null or p_quantity <= 0 or p_quantity > 1000000 then
    raise exception 'La cantidad debe ser mayor que cero y válida.';
  end if;
  if p_notes is not null and char_length(p_notes) > 300 then
    raise exception 'La observación no puede superar los 300 caracteres.';
  end if;

  -- Bloquea el retiro original para que dos devoluciones simultáneas no
  -- puedan devolver más unidades de las que se retiraron.
  select user_id, product_id, quantity
    into v_original_user_id, v_product_id, v_original_quantity
  from public.stock_movements
  where id = p_original_movement_id
    and movement_type = 'retiro'
  for update;

  if not found then
    raise exception 'No encontramos el retiro original que quieres devolver.';
  end if;
  if v_original_user_id <> p_user_id then
    raise exception 'Solo puedes devolver insumos retirados desde tu propia cuenta.';
  end if;

  select coalesce(sum(quantity), 0)
    into v_returned_quantity
  from public.stock_movements
  where related_movement_id = p_original_movement_id
    and movement_type = 'devolucion';

  if v_returned_quantity + p_quantity > v_original_quantity then
    raise exception 'La devolución supera la cantidad pendiente. Puedes devolver como máximo % unidades.',
      greatest(v_original_quantity - v_returned_quantity, 0);
  end if;

  select stock
    into v_stock
  from public.products
  where id = v_product_id
  for update;

  if not found then
    raise exception 'El producto asociado al retiro ya no existe.';
  end if;

  update public.products
     set stock = stock + p_quantity
   where id = v_product_id;

  insert into public.stock_movements (
    product_id, user_id, movement_type, quantity,
    stock_before, stock_after, notes, related_movement_id
  ) values (
    v_product_id, p_user_id, 'devolucion', p_quantity,
    v_stock, v_stock + p_quantity,
    coalesce(nullif(trim(p_notes), ''), 'Devolución de insumo no utilizado'),
    p_original_movement_id
  ) returning id into v_movement_id;

  return v_movement_id;
end;
$$;

revoke all on function public.register_stock_return_biometric(uuid, uuid, uuid, numeric, text) from public;
revoke all on function public.register_stock_return_biometric(uuid, uuid, uuid, numeric, text) from anon;
revoke all on function public.register_stock_return_biometric(uuid, uuid, uuid, numeric, text) from authenticated;
grant execute on function public.register_stock_return_biometric(uuid, uuid, uuid, numeric, text) to service_role;

commit;

-- FIN. La interfaz permite devolución total o parcial desde el historial personal.
