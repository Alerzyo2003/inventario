import { createClient } from "@/lib/supabase/server";
import { InventoryClient } from "@/components/inventory-client";
import { PRODUCT_COLUMNS, type InventoryType, type Product, type UserRole } from "@/lib/types";

const FILTERS = ["todos", "bajo", "sin-stock", "vencimiento", "inactivos"] as const;
export type InventoryFilter = (typeof FILTERS)[number];

export default async function InventoryPage({
  searchParams,
}: {
  searchParams: Promise<{ filtro?: string; tipo?: string }>;
}) {
  const supabase = await createClient();
  const { filtro, tipo } = await searchParams;

  const inventoryType: InventoryType = tipo === "aseo" ? "aseo" : "clinico";

  const [{ data: productsData }, { data: claimsData }, { data: categoriesData }] = await Promise.all([
    supabase
      .from("products")
      .select(PRODUCT_COLUMNS)
      .eq("inventory_type", inventoryType)
      .order("name"),
    supabase.auth.getClaims(),
    supabase.from("product_categories").select("name").order("name"),
  ]);

  const userId = claimsData?.claims?.sub;
  const { data: profileData } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", userId ?? "")
    .maybeSingle();

  const initialFilter: InventoryFilter = FILTERS.includes(filtro as InventoryFilter)
    ? (filtro as InventoryFilter)
    : "todos";

  return (
    <InventoryClient
      products={(productsData ?? []) as Product[]}
      categories={(categoriesData ?? []).map((row) => row.name as string)}
      role={(profileData?.role ?? "worker") as UserRole}
      initialFilter={initialFilter}
    />
  );
}
