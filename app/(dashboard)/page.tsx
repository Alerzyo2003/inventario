import { createClient } from "@/lib/supabase/server";
import { DashboardClient } from "@/components/dashboard-client";
import { listUserCredentials } from "@/lib/admin/users";
import {
  MOVEMENT_COLUMNS,
  PRODUCT_COLUMNS,
  type InventorySummary,
  type Movement,
  type Product,
  type ReturnableWithdrawal,
} from "@/lib/types";

const EMPTY_SUMMARY: InventorySummary = {
  total_products: 0,
  with_stock: 0,
  low_stock: 0,
  out_of_stock: 0,
  expiring_soon: 0,
  withdrawals_last_30_days: 0,
};

export default async function DashboardPage() {
  const supabase = await createClient();

  // Los pendientes por devolver y el resumen se calculan en la base de datos.
  // Antes la página traía 500 retiros más sus devoluciones y los sumaba en JS.
  const { data: claimsData } = await supabase.auth.getClaims();
  const userId = typeof claimsData?.claims?.sub === "string" ? claimsData.claims.sub : "";

  const [
    { data: productsData },
    { data: movementsData },
    { data: returnablesData },
    { data: summaryData },
    credentials,
  ] = await Promise.all([
    supabase.from("products").select(PRODUCT_COLUMNS).eq("is_active", true).order("name"),
    supabase.from("stock_movements").select(MOVEMENT_COLUMNS).order("created_at", { ascending: false }).limit(10),
    supabase.rpc("get_returnable_withdrawals"),
    supabase.rpc("get_inventory_summary"),
    userId ? listUserCredentials(userId) : Promise.resolve([]),
  ]);

  const summary = Array.isArray(summaryData) ? summaryData[0] : summaryData;

  return (
    <DashboardClient
      products={(productsData ?? []) as Product[]}
      movements={(movementsData ?? []) as unknown as Movement[]}
      returnableWithdrawals={(returnablesData ?? []) as ReturnableWithdrawal[]}
      summary={(summary ?? EMPTY_SUMMARY) as InventorySummary}
      credentials={credentials}
    />
  );
}
