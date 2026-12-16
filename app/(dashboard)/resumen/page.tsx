import Link from "next/link";
import { ArrowUpRight, Boxes, CalendarClock, ChevronRight, Clock3, RefreshCw } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { MovementBadge } from "@/components/shared/movement-badge";
import { formatDateTime, formatNumber } from "@/lib/format";
import { MOVEMENT_COLUMNS, type InventorySummary, type Movement } from "@/lib/types";

const EMPTY_SUMMARY: InventorySummary = {
  total_products: 0,
  with_stock: 0,
  low_stock: 0,
  out_of_stock: 0,
  expiring_soon: 0,
  withdrawals_last_30_days: 0,
};

export default async function SummaryPage() {
  const supabase = await createClient();

  const [{ data: summaryData }, { data: movementsData }] = await Promise.all([
    supabase.rpc("get_inventory_summary"),
    supabase.from("stock_movements").select(MOVEMENT_COLUMNS).order("created_at", { ascending: false }).limit(12),
  ]);

  const summary = (Array.isArray(summaryData) ? summaryData[0] : summaryData) ?? EMPTY_SUMMARY;
  const movements = (movementsData ?? []) as unknown as Movement[];

  return (
    <div className="page-stack">
      <section className="page-heading">
        <p className="eyebrow">VISTA GENERAL</p>
        <h1>Resumen</h1>
        <p>Cómo está el inventario hoy.</p>
      </section>

      <section className="stats-grid">
        <article className="stat-card">
          <div className="stat-icon stat-icon-violet"><Boxes size={22} /></div>
          <span className="stat-label">Insumos activos</span>
          <strong className="stat-value">{formatNumber(summary.total_products)}</strong>
          <span className="stat-foot">{formatNumber(summary.with_stock)} con existencias</span>
        </article>

        <Link href="/alertas" className="stat-card stat-card-link">
          <div className="stat-icon stat-icon-amber"><CalendarClock size={22} /></div>
          <span className="stat-label">Necesitan atención</span>
          <strong className="stat-value">{formatNumber(summary.low_stock + summary.expiring_soon)}</strong>
          <span className="stat-foot">
            {formatNumber(summary.low_stock)} con stock bajo · {formatNumber(summary.expiring_soon)} por vencer
          </span>
        </Link>

        <article className="stat-card">
          <div className="stat-icon stat-icon-green"><ArrowUpRight size={22} /></div>
          <span className="stat-label">Retiros del mes</span>
          <strong className="stat-value">{formatNumber(summary.withdrawals_last_30_days)}</strong>
          <span className="stat-foot">Últimos 30 días</span>
        </article>
      </section>

      <section className="panel movements-panel">
        <div className="panel-heading">
          <div>
            <div className="panel-icon"><Clock3 size={19} /></div>
            <h2>Últimos movimientos</h2>
            <p>Actividad reciente del inventario.</p>
          </div>
          <Link href="/historial" className="text-link">
            Ver historial completo <ChevronRight size={16} />
          </Link>
        </div>

        {movements.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Insumo</th><th>Movimiento</th><th>Cantidad</th><th>Responsable</th><th>Fecha</th>
                </tr>
              </thead>
              <tbody>
                {movements.map((movement) => (
                  <tr key={movement.id}>
                    <td data-label="Insumo"><strong>{movement.products?.name ?? "Producto eliminado"}</strong></td>
                    <td data-label="Movimiento"><MovementBadge type={movement.movement_type} /></td>
                    <td data-label="Cantidad">
                      {formatNumber(movement.quantity)} {movement.products?.unit ?? ""}
                    </td>
                    <td data-label="Responsable">{movement.profiles?.full_name ?? "Usuario"}</td>
                    <td data-label="Fecha" className="date-cell">{formatDateTime(movement.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state">
            <div className="empty-icon"><RefreshCw size={22} /></div>
            <strong>Aún no hay movimientos</strong>
            <span>Los retiros, ingresos y devoluciones aparecerán aquí.</span>
          </div>
        )}
      </section>
    </div>
  );
}
