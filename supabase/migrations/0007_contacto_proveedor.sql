-- ============================================================
-- INVENTARIO CLÍNICA DIGNIDAD — 0007 Contacto del proveedor
--
-- Agrega dónde y a quién se le compra cada insumo, para tenerlo a
-- mano justo cuando hace falta: en la pantalla de alertas y en la
-- lista de compra.
--
-- Idempotente. Ejecutar después de 0006.
-- ============================================================

begin;

alter table public.products
  add column if not exists supplier_contact text;

comment on column public.products.supplier_contact is
  'Cómo contactar al proveedor: teléfono, WhatsApp, correo, vendedor o enlace. Texto libre.';

-- Evita que un pegado accidental deje un bloque enorme en el campo.
alter table public.products drop constraint if exists products_supplier_contact_check;
alter table public.products
  add constraint products_supplier_contact_check
  check (supplier_contact is null or char_length(supplier_contact) <= 300);

commit;

-- FIN 0007.
