import { createClient } from "@/lib/supabase/server";
import { KioskClient } from "@/components/kiosk-client";
import { PRODUCT_COLUMNS, type OperatorOption, type Product } from "@/lib/types";

export const dynamic = "force-dynamic";

/** Notebook compartido: primero quién retira, después qué se lleva. */
export default async function KioskPage() {
  const supabase = await createClient();

  const [{ data: operatorsData }, { data: productsData }] = await Promise.all([
    supabase.from("operator_directory").select("id, full_name, role_label"),
    supabase.from("products").select(PRODUCT_COLUMNS).eq("is_active", true).gt("stock", 0).order("name"),
  ]);

  return (
    <KioskClient
      operators={(operatorsData ?? []) as OperatorOption[]}
      products={(productsData ?? []) as Product[]}
    />
  );
}
