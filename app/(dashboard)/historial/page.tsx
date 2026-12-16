import { createClient } from "@/lib/supabase/server";
import { HistoryClient } from "@/components/history-client";
import { MOVEMENT_COLUMNS, type Movement, type MovementType, type UserRole } from "@/lib/types";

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
  searchParams: Promise<{ desde?: string; hasta?: string; tipo?: string }>;
}) {
  const supabase = await createClient();
  const params = await searchParams;

  // El rango se filtra en la base de datos: antes se traían siempre los
  // últimos 500 movimientos y se filtraban en el navegador.
  const from = /^\d{4}-\d{2}-\d{2}$/.test(params.desde ?? "") ? params.desde! : defaultFrom();
  const to = /^\d{4}-\d{2}-\d{2}$/.test(params.hasta ?? "") ? params.hasta! : new Date().toISOString().slice(0, 10);
  const type = MOVEMENT_TYPES.includes(params.tipo as MovementType) ? (params.tipo as MovementType) : null;

  let query = supabase
    .from("stock_movements")
    .select(MOVEMENT_COLUMNS)
    .gte("created_at", `${from}T00:00:00`)
    .lte("created_at", `${to}T23:59:59`)
    .order("created_at", { ascending: false })
    .limit(MAX_ROWS);

  if (type) query = query.eq("movement_type", type);

  const [{ data }, { data: claimsData }] = await Promise.all([query, supabase.auth.getClaims()]);

  const { data: profileData } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", claimsData?.claims?.sub ?? "")
    .maybeSingle();

  return (
    <HistoryClient
      movements={(data ?? []) as unknown as Movement[]}
      role={(profileData?.role ?? "worker") as UserRole}
      from={from}
      to={to}
      type={type}
      maxRows={MAX_ROWS}
    />
  );
}
