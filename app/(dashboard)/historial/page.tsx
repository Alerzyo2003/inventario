import { createClient } from "@/lib/supabase/server";
import { HistoryClient } from "@/components/history-client";
import type { Movement } from "@/lib/types";

export default async function HistoryPage() {
  const supabase = await createClient();
  const { data } = await supabase
    .from("stock_movements")
    .select("id, movement_type, related_movement_id, quantity, stock_before, stock_after, notes, created_at, products(name, unit), profiles(full_name)")
    .order("created_at", { ascending: false })
    .limit(500);

  return <HistoryClient movements={(data ?? []) as unknown as Movement[]} />;
}
