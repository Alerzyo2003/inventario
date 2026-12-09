import { createClient } from "@/lib/supabase/server";
import { DashboardClient } from "@/components/dashboard-client";
import type { Movement, Product, ReturnableWithdrawal } from "@/lib/types";

export default async function DashboardPage() {
  const supabase = await createClient();
  const [{ data: productsData }, { data: movementsData }, { data: userData }] = await Promise.all([
    supabase.from("products").select("id, name, sku, category, unit, stock, minimum_stock, is_active, created_at").eq("is_active", true).order("name"),
    supabase.from("stock_movements").select("id, movement_type, related_movement_id, quantity, stock_before, stock_after, notes, created_at, products(name, unit), profiles(full_name)").order("created_at", { ascending: false }).limit(8),
    supabase.auth.getUser(),
  ]);

  const userId = userData.user?.id;
  let returnableWithdrawals: ReturnableWithdrawal[] = [];

  if (userId) {
    const { data: withdrawals } = await supabase
      .from("stock_movements")
      .select("id, product_id, quantity, created_at, products(name, unit)")
      .eq("user_id", userId)
      .eq("movement_type", "retiro")
      .order("created_at", { ascending: false })
      .limit(500);

    const withdrawalRows = withdrawals ?? [];
    const withdrawalIds = withdrawalRows.map((row) => row.id);

    if (withdrawalIds.length) {
      const { data: returns } = await supabase
        .from("stock_movements")
        .select("related_movement_id, quantity")
        .eq("movement_type", "devolucion")
        .in("related_movement_id", withdrawalIds);

      const returnedByWithdrawal = new Map<string, number>();
      for (const item of returns ?? []) {
        if (!item.related_movement_id) continue;
        returnedByWithdrawal.set(
          item.related_movement_id,
          (returnedByWithdrawal.get(item.related_movement_id) ?? 0) + Number(item.quantity),
        );
      }

      returnableWithdrawals = withdrawalRows.flatMap((row) => {
        const returned = returnedByWithdrawal.get(row.id) ?? 0;
        const remaining = Math.max(0, Number(row.quantity) - returned);
        const product = Array.isArray(row.products) ? row.products[0] : row.products;
        if (remaining <= 0 || !product) return [];
        return [{
          id: row.id,
          product_id: row.product_id,
          product_name: product.name,
          unit: product.unit,
          withdrawn_quantity: Number(row.quantity),
          returned_quantity: returned,
          remaining_quantity: remaining,
          created_at: row.created_at,
        }];
      });
    }
  }

  return (
    <DashboardClient
      products={(productsData ?? []) as Product[]}
      movements={(movementsData ?? []) as unknown as Movement[]}
      returnableWithdrawals={returnableWithdrawals}
    />
  );
}
