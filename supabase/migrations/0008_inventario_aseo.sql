-- ============================================================
-- INVENTARIO DE ASEO — Separación de inventarios
-- Agrega tipo de inventario a productos y control de acceso por usuario.
-- ============================================================

-- 1) Tipo de inventario en productos.
-- Por defecto "clinico"; los productos de aseo ya insertados tienen categoría "Aseo".
alter table public.products
  add column if not exists inventory_type text not null default 'clinico'
  check (inventory_type in ('clinico', 'aseo'));

-- Marcar productos existentes con categoría "Aseo" como inventario de aseo.
update public.products
  set inventory_type = 'aseo'
  where lower(trim(category)) = 'aseo';

-- 2) Tipos de inventario permitidos por usuario.
-- Por defecto solo clínico; admin asigna acceso a aseo.
alter table public.profiles
  add column if not exists allowed_inventory_types text[] not null default '{clinico}';

-- 3) Actualizar RLS para que los trabajadores solo vean productos de su tipo permitido.
-- Admin sigue viendo todo.
drop policy if exists "products_read_active_or_admin" on public.products;
create policy "products_read_active_or_admin"
on public.products for select to authenticated
using (
  (select public.is_admin())
  or (
    is_active = true
    and inventory_type = any(
      coalesce(
        (select p.allowed_inventory_types from public.profiles p where p.id = auth.uid()),
        '{clinico}'::text[]
      )
    )
  )
);

-- FIN DE MIGRACIÓN INVENTARIO ASEO.
