import { createClient } from "@/lib/supabase/server";
import { KioskClient } from "@/components/kiosk-client";
import { PRODUCT_COLUMNS, type InventoryType, type OperatorOption, type Product } from "@/lib/types";

export const dynamic = "force-dynamic";

/** Notebook compartido: primero quién retira, después qué se lleva. */
export default async function KioskPage({
  searchParams,
}: {
  searchParams: Promise<{ tipo?: string }>;
}) {
  const supabase = await createClient();
  const { tipo } = await searchParams;

  const inventoryType: InventoryType = tipo === "aseo" ? "aseo" : "clinico";

  const [{ data: operatorsData }, { data: productsData }] = await Promise.all([
    supabase.from("operator_directory").select("id, full_name, role_label"),
    supabase
      .from("products")
      .select(PRODUCT_COLUMNS)
      .eq("is_active", true)
      .eq("inventory_type", inventoryType)
      .gt("stock", 0)
      .order("name"),
  ]);

  return (
    <KioskClient
      operators={(operatorsData ?? []) as OperatorOption[]}
      products={(productsData ?? []) as Product[]}
    />
  );
}
