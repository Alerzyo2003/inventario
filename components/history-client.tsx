"use client";

import { useMemo, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, ClipboardList, Search, Undo2 } from "lucide-react";
import type { Movement } from "@/lib/types";

function formatDate(value: string) {
  return new Intl.DateTimeFormat("es-CL", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}
function fmt(value: number) {
  return new Intl.NumberFormat("es-CL", { maximumFractionDigits: 2 }).format(Number(value));
}
function MovementBadge({ type }: { type: Movement["movement_type"] }) {
  if (type === "retiro") return <span className="movement-pill retiro"><ArrowUpRight size={13} /> Retiro</span>;
  if (type === "devolucion") return <span className="movement-pill devolucion"><Undo2 size={13} /> Devolución</span>;
  return <span className="movement-pill ingreso"><ArrowDownLeft size={13} /> Ingreso</span>;
}

export function HistoryClient({ movements }: { movements: Movement[] }) {
  const [search, setSearch] = useState("");
  const [type, setType] = useState("todos");
  const filtered = useMemo(() => movements.filter((movement) => {
    const query = `${movement.products?.name ?? ""} ${movement.profiles?.full_name ?? ""} ${movement.notes ?? ""}`.toLowerCase();
    return query.includes(search.toLowerCase()) && (type === "todos" || movement.movement_type === type);
  }), [movements, search, type]);

  return (
    <div className="page-stack">
      <section className="page-heading"><p className="eyebrow">TRAZABILIDAD</p><h1>Historial de movimientos</h1><p>Consulta quién registró cada ingreso, retiro o devolución y cuándo se realizó.</p></section>
      <section className="panel history-panel">
        <div className="list-toolbar history-toolbar"><div><h2>Movimientos registrados</h2><p>{filtered.length} resultados · Hasta 500 registros recientes</p></div><div className="history-controls"><div className="search-box"><Search size={17} /><input type="search" placeholder="Buscar insumo o responsable" value={search} onChange={(e) => setSearch(e.target.value)} /></div><select aria-label="Filtrar por tipo de movimiento" value={type} onChange={(e) => setType(e.target.value)}><option value="todos">Todos</option><option value="retiro">Retiros</option><option value="devolucion">Devoluciones</option><option value="ingreso">Ingresos</option></select></div></div>
        {filtered.length ? <div className="table-wrap"><table><thead><tr><th>Fecha y hora</th><th>Insumo</th><th>Movimiento</th><th>Cantidad</th><th>Responsable</th><th>Stock resultante</th><th>Observación</th></tr></thead><tbody>{filtered.map((movement) => <tr key={movement.id}><td className="date-cell">{formatDate(movement.created_at)}</td><td><strong>{movement.products?.name ?? "Producto eliminado"}</strong></td><td><MovementBadge type={movement.movement_type} /></td><td>{fmt(Number(movement.quantity))} {movement.products?.unit ?? ""}</td><td>{movement.profiles?.full_name ?? "Usuario"}</td><td>{fmt(Number(movement.stock_after))} {movement.products?.unit ?? ""}</td><td className="notes-cell">{movement.notes || "—"}</td></tr>)}</tbody></table></div> : <div className="empty-state"><div className="empty-icon"><ClipboardList size={22} /></div><strong>No hay movimientos para mostrar</strong><span>Cuando se registren retiros, ingresos o devoluciones, aparecerán aquí.</span></div>}
      </section>
    </div>
  );
}
