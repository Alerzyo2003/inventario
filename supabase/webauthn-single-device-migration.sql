-- INVENTARIO CLÍNICA DIGNIDAD — una credencial biométrica por cuenta
-- Ejecutar UNA VEZ en Supabase > SQL Editor.
-- Conserva la credencial más recientemente utilizada/registrada por cuenta,
-- revoca registros adicionales antiguos y aplica una restricción única real.

begin;

-- Auditoría de revocaciones administrativas. No almacena material biométrico.
create table if not exists public.webauthn_credential_audit (
  id uuid primary key default gen_random_uuid(),
  credential_row_id uuid not null,
  user_id uuid not null,
  admin_user_id uuid not null,
  device_name text not null,
  action text not null default 'revoked' check (action = 'revoked'),
  created_at timestamptz not null default now()
);

alter table public.webauthn_credential_audit enable row level security;
revoke all on public.webauthn_credential_audit from public, anon, authenticated;
grant all on public.webauthn_credential_audit to service_role;

-- Si había más de un teléfono por cuenta, se conserva el último utilizado;
-- si ninguno se utilizó, se conserva el registro más reciente.
with ranked_credentials as (
  select
    id,
    row_number() over (
      partition by user_id
      order by last_used_at desc nulls last, created_at desc, id desc
    ) as position
  from public.webauthn_credentials
)
delete from public.webauthn_credentials as credential
using ranked_credentials as ranked
where credential.id = ranked.id
  and ranked.position > 1;

-- Esta restricción impide registrar dos credenciales para una misma cuenta,
-- incluso si dos solicitudes de registro llegan simultáneamente.
create unique index if not exists webauthn_credentials_one_per_user_idx
  on public.webauthn_credentials(user_id);

create or replace function public.revoke_webauthn_credential(
  p_credential_id uuid,
  p_admin_user_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_device_name text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'La revocación debe realizarse desde el servidor.';
  end if;

  if not exists (
    select 1
    from public.profiles
    where id = p_admin_user_id and role = 'admin'
  ) then
    raise exception 'El usuario no tiene permisos de administración.';
  end if;

  select user_id, device_name
    into v_user_id, v_device_name
  from public.webauthn_credentials
  where id = p_credential_id
  for update;

  if not found then
    return jsonb_build_object('revoked', false);
  end if;

  insert into public.webauthn_credential_audit (
    credential_row_id, user_id, admin_user_id, device_name, action
  ) values (
    p_credential_id, v_user_id, p_admin_user_id, v_device_name, 'revoked'
  );

  delete from public.webauthn_credentials
  where id = p_credential_id;

  -- Challenges de registro pendientes se invalidan para permitir un reinicio limpio.
  update public.webauthn_challenges
  set used_at = now()
  where user_id = v_user_id
    and purpose = 'register'
    and used_at is null;

  return jsonb_build_object(
    'revoked', true,
    'user_id', v_user_id,
    'device_name', v_device_name
  );
end;
$$;

revoke all on function public.revoke_webauthn_credential(uuid, uuid) from public;
revoke all on function public.revoke_webauthn_credential(uuid, uuid) from anon;
revoke all on function public.revoke_webauthn_credential(uuid, uuid) from authenticated;
grant execute on function public.revoke_webauthn_credential(uuid, uuid) to service_role;


-- Nuevo contrato de RPC para la versión actual de la aplicación. El RPC anterior puede
-- permanecer durante el despliegue: solo service_role puede invocarlo y la versión anterior
-- de la ruta también verifica WebAuthn antes de llamarlo.

create or replace function public.register_withdrawal_biometric(
  p_user_id uuid,
  p_credential_id uuid,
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

  -- Si administración revoca en paralelo, ambas operaciones se serializan
  -- sobre esta fila. Si ya fue eliminada, el retiro no puede continuar.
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

revoke all on function public.register_withdrawal_biometric(uuid, uuid, uuid, numeric, text) from public;
revoke all on function public.register_withdrawal_biometric(uuid, uuid, uuid, numeric, text) from anon;
revoke all on function public.register_withdrawal_biometric(uuid, uuid, uuid, numeric, text) from authenticated;
grant execute on function public.register_withdrawal_biometric(uuid, uuid, uuid, numeric, text) to service_role;

commit;
