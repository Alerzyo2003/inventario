"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ClipboardList, Download, Info, Search } from "lucide-react";
import { MovementBadge } from "@/components/shared/movement-badge";
import { downloadCsv, formatDate, formatDateTime, formatNumber } from "@/lib/format";
import type { Movement, MovementType, UserRole } from "@/lib/types";

const TYPE_LABELS: Record<MovementType, string> = {
  ingreso: "Ingreso",
  retiro: "Retiro",
  devolucion: "Devolución",
  ajuste: "Ajuste",
};

export function HistoryClient({
  movements,
  role,
  from,
  to,
  type,
  maxRows,
}: {
  movements: Movement[];
  role: UserRole;
  from: string;
  to: string;
  type: MovementType | null;
  maxRows: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return movements;
    return movements.filter((movement) => {
      const haystack = `${movement.products?.name ?? ""} ${movement.profiles?.full_name ?? ""} ${movement.notes ?? ""} ${movement.batch_code ?? ""}`;
      return haystack.toLowerCase().includes(query);
    });
  }, [movements, search]);

  /** Los filtros de fecha y tipo viajan en la URL para que la consulta la haga la base de datos. */
  function updateRange(next: Partial<{ desde: string; hasta: string; tipo: string }>) {
    const params = new URLSearchParams({ desde: from, hasta: to, ...(type ? { tipo: type } : {}) });
    Object.entries(next).forEach(([key, value]) => {
      if (value) params.set(key, value);
      else params.delete(key);
    });
    startTransition(() => router.push(`/historial?${params.toString()}`));
  }

  function setQuickRange(days: number) {
    const start = new Date();
    start.setDate(start.getDate() - days);
    updateRange({ desde: start.toISOString().slice(0, 10), hasta: new Date().toISOString().slice(0, 10) });
  }

  function exportCsv() {
    downloadCsv(
      "historial-movimientos",
      ["Fecha y hora", "Insumo", "Categoría", "Movimiento", "Cantidad", "Unidad",
        "Stock anterior", "Stock resultante", "Responsable", "Lote", "Vencimiento", "Observación"],
      filtered.map((movement) => [
        formatDateTime(movement.created_at),
        movement.products?.name ?? "Producto eliminado",
        movement.products?.category ?? "",
        TYPE_LABELS[movement.movement_type],
        movement.quantity,
        movement.products?.unit ?? "",
        movement.stock_before,
        movement.stock_after,
        movement.profiles?.full_name ?? "Usuario",
        movement.batch_code ?? "",
        movement.expiry_date ?? "",
        movement.notes ?? "",
      ]),
    );
  }

  return (
    <div className="page-stack">
      <section className="page-heading">
        <p className="eyebrow">TRAZABILIDAD</p>
        <h1>Historial de movimientos</h1>
        <p>
          {role === "admin"
            ? "Consulta quién registró cada ingreso, retiro, devolución o ajuste y cuándo se realizó."
            : "Consulta tus propios retiros y devoluciones registrados."}
        </p>
      </section>

      {role !== "admin" && (
        <div className="inline-message info">
          <span><Info size={17} /></span>
          Por privacidad, aquí ves solo los movimientos registrados con tu cuenta.
        </div>
      )}

      <section className="panel history-panel">
        <div className="list-toolbar history-toolbar">
          <div>
            <h2>Movimientos registrados</h2>
            <p>
              {filtered.length} resultados · {formatDate(from)} a {formatDate(to)}
              {movements.length >= maxRows && " · se muestran los más recientes, acota el rango para ver el resto"}
            </p>
          </div>
          <div className="history-controls">
            <div className="search-box">
              <Search size={17} />
              <input
                type="search"
                placeholder="Buscar insumo, responsable u observación"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
            <button className="button button-secondary" onClick={exportCsv} disabled={!filtered.length}>
              <Download size={17} /> Exportar
            </button>
          </div>
        </div>

        <div className="history-filters">
          <div className="date-range">
            <label>
              Desde
              <input type="date" value={from} max={to} onChange={(event) => updateRange({ desde: event.target.value })} />
            </label>
            <label>
              Hasta
              <input type="date" value={to} min={from} onChange={(event) => updateRange({ hasta: event.target.value })} />
            </label>
          </div>
          <div className="filter-chips">
            <button type="button" className="filter-chip" onClick={() => setQuickRange(7)}>7 días</button>
            <button type="button" className="filter-chip" onClick={() => setQuickRange(30)}>30 días</button>
            <button type="button" className="filter-chip" onClick={() => setQuickRange(90)}>90 días</button>
          </div>
          <select
            aria-label="Filtrar por tipo de movimiento"
            value={type ?? "todos"}
            onChange={(event) => updateRange({ tipo: event.target.value === "todos" ? "" : event.target.value })}
          >
            <option value="todos">Todos los movimientos</option>
            {(Object.keys(TYPE_LABELS) as MovementType[]).map((item) => (
              <option key={item} value={item}>{TYPE_LABELS[item]}</option>
            ))}
          </select>
        </div>

        {pending && <p className="loading-note">Actualizando…</p>}

        {filtered.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Fecha y hora</th>
                  <th>Insumo</th>
                  <th>Movimiento</th>
                  <th>Cantidad</th>
                  <th>Responsable</th>
                  <th>Stock resultante</th>
                  <th>Observación</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((movement) => (
                  <tr key={movement.id}>
                    <td data-label="Fecha" className="date-cell">{formatDateTime(movement.created_at)}</td>
                    <td data-label="Insumo">
                      <strong>{movement.products?.name ?? "Producto eliminado"}</strong>
                      {movement.batch_code && <span className="unit-muted"> · Lote {movement.batch_code}</span>}
                    </td>
                    <td data-label="Movimiento"><MovementBadge type={movement.movement_type} /></td>
                    <td data-label="Cantidad">
                      {formatNumber(movement.quantity)} {movement.products?.unit ?? ""}
                    </td>
                    <td data-label="Responsable">{movement.profiles?.full_name ?? "Usuario"}</td>
                    <td data-label="Stock resultante">
                      {formatNumber(movement.stock_after)} {movement.products?.unit ?? ""}
                      <small className="unit-muted"> (antes {formatNumber(movement.stock_before)})</small>
                    </td>
                    <td data-label="Observación" className="notes-cell">{movement.notes || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state">
            <div className="empty-icon"><ClipboardList size={22} /></div>
            <strong>No hay movimientos en este rango</strong>
            <span>Prueba con otras fechas o quita el filtro de tipo.</span>
          </div>
        )}
      </section>
    </div>
  );
}
