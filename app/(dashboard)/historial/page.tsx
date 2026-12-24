import { createClient } from "@/lib/supabase/server";
import { HistoryClient } from "@/components/history-client";
import { MOVEMENT_COLUMNS, type InventoryType, type Movement, type MovementType } from "@/lib/types";

const MOVEMENT_TYPES: MovementType[] = ["ingreso", "retiro", "devolucion", "ajuste"];
const MAX_ROWS = 1000;

function defaultFrom() {
  const date = new Date();
  date.setDate(date.getDate() - 30);
  return date.toISOString().slice(0, 10);
}

export default async function HistoryPage({
  searchParams,
}: {
  searchParams: Promise<{ desde?: string; hasta?: string; tipo?: string; movimiento?: string }>;
}) {
  const supabase = await createClient();
  const params = await searchParams;

  const inventoryType: InventoryType = params.tipo === "aseo" ? "aseo" : "clinico";

  const from = /^\d{4}-\d{2}-\d{2}$/.test(params.desde ?? "") ? params.desde! : defaultFrom();
  const to = /^\d{4}-\d{2}-\d{2}$/.test(params.hasta ?? "") ? params.hasta! : new Date().toISOString().slice(0, 10);
  const type = MOVEMENT_TYPES.includes(params.movimiento as MovementType) ? (params.movimiento as MovementType) : null;

  // Get product IDs for this inventory type to filter movements
  const { data: productsData } = await supabase
    .from("products")
    .select("id")
    .eq("inventory_type", inventoryType);

  const productIds = (productsData ?? []).map((p) => p.id);

  let query = supabase
    .from("stock_movements")
    .select(MOVEMENT_COLUMNS)
    .in("product_id", productIds.length > 0 ? productIds : ["00000000-0000-0000-0000-000000000000"])
    .gte("created_at", `${from}T00:00:00`)
    .lte("created_at", `${to}T23:59:59`)
    .order("created_at", { ascending: false })
    .limit(MAX_ROWS);

  if (type) query = query.eq("movement_type", type);

  const { data } = await query;

  return (
    <HistoryClient
      movements={(data ?? []) as unknown as Movement[]}
      from={from}
      to={to}
      type={type}
      maxRows={MAX_ROWS}
    />
  );
}
