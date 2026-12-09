import { createClient } from "@/lib/supabase/server";
import { DashboardClient } from "@/components/dashboard-client";
import type { Movement, Product } from "@/lib/types";

export default async function DashboardPage() {
  const supabase = await createClient();
  const [{ data: productsData }, { data: movementsData }] = await Promise.all([
    supabase.from("products").select("id, name, sku, category, unit, stock, minimum_stock, is_active, created_at").eq("is_active", true).order("name"),
    supabase.from("stock_movements").select("id, movement_type, quantity, stock_before, stock_after, notes, created_at, products(name, unit), profiles(full_name)").order("created_at", { ascending: false }).limit(8),
  ]);

  return (
    <DashboardClient
      products={(productsData ?? []) as Product[]}
      movements={(movementsData ?? []) as unknown as Movement[]}
    />
  );
}
