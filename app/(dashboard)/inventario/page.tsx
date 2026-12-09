import { createClient } from "@/lib/supabase/server";
import { InventoryClient } from "@/components/inventory-client";
import type { Product, UserRole } from "@/lib/types";

export default async function InventoryPage() {
  const supabase = await createClient();
  const [{ data: productsData }, { data: claimsData }] = await Promise.all([
    supabase.from("products").select("id, name, sku, category, unit, stock, minimum_stock, is_active, created_at").order("name"),
    supabase.auth.getClaims(),
  ]);
  const userId = claimsData?.claims?.sub;
  const { data: profileData } = await supabase.from("profiles").select("role").eq("id", userId ?? "").maybeSingle();

  return <InventoryClient products={(productsData ?? []) as Product[]} role={(profileData?.role ?? "worker") as UserRole} />;
}
