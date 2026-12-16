import { ArrowDownLeft, ArrowUpRight, SlidersHorizontal, Undo2 } from "lucide-react";
import type { MovementType } from "@/lib/types";

/**
 * Sin "use client": lo usan tanto las páginas renderizadas en el servidor
 * como los componentes de cliente.
 */
export function MovementBadge({ type }: { type: MovementType }) {
  if (type === "retiro") {
    return <span className="movement-pill retiro"><ArrowUpRight size={14} /> Retiro</span>;
  }
  if (type === "devolucion") {
    return <span className="movement-pill devolucion"><Undo2 size={14} /> Devolución</span>;
  }
  if (type === "ajuste") {
    return <span className="movement-pill ajuste"><SlidersHorizontal size={14} /> Ajuste</span>;
  }
  return <span className="movement-pill ingreso"><ArrowDownLeft size={14} /> Ingreso</span>;
}
