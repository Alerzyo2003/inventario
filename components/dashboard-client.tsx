"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { startAuthentication } from "@simplewebauthn/browser";
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, Boxes, CheckCircle2, ChevronRight, Clock3, PackagePlus, PackageMinus, RefreshCw, Fingerprint } from "lucide-react";
import { PasskeyManager } from "@/components/passkey-manager";
import type { Movement, Product } from "@/lib/types";

function formatDate(value: string) {
  return new Intl.DateTimeFormat("es-CL", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function number(value: number) {
  return new Intl.NumberFormat("es-CL", { maximumFractionDigits: 2 }).format(Number(value));
}

export function DashboardClient({ products, movements }: { products: Product[]; movements: Movement[] }) {
  const router = useRouter();
  const [productId, setProductId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const lowStock = products.filter((product) => Number(product.stock) <= Number(product.minimum_stock));
  const productsWithStock = products.filter((product) => Number(product.stock) > 0).length;
  const withdrawals = movements.filter((movement) => movement.movement_type === "retiro").length;

  async function submitWithdrawal(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    if (!productId) return setMessage({ type: "error", text: "Selecciona un insumo." });
    if (!Number.isFinite(Number(quantity)) || Number(quantity) <= 0) return setMessage({ type: "error", text: "Ingresa una cantidad mayor que cero." });
    setSubmitting(true);
    try {
      if (!window.isSecureContext || !window.PublicKeyCredential) {
        throw new Error("La confirmación biométrica requiere abrir la dirección HTTPS local de la clínica.");
      }

      const optionsResponse = await fetch("/api/webauthn/authentication/options", { method: "POST" });
      const optionsData = await optionsResponse.json();
      if (!optionsResponse.ok) throw new Error(optionsData.error ?? "No se pudo preparar la confirmación biométrica.");

      // El navegador muestra el diálogo nativo del teléfono (huella/rostro o PIN del dispositivo).
      const authenticationResponse = await startAuthentication({ optionsJSON: optionsData.options });
      const withdrawalResponse = await fetch("/api/withdrawals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          challengeId: optionsData.challengeId,
          authenticationResponse,
          productId,
          quantity: Number(quantity),
          notes: notes.trim() || null,
        }),
      });
      const withdrawalData = await withdrawalResponse.json();
      if (!withdrawalResponse.ok) throw new Error(withdrawalData.error ?? "No se pudo registrar el retiro.");

      setMessage({ type: "success", text: withdrawalData.message ?? "Retiro autorizado y stock actualizado." });
      setProductId("");
      setQuantity("1");
      setNotes("");
      router.refresh();
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "No se pudo registrar el retiro." });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="page-stack">
      <section className="page-heading heading-with-action">
        <div><p className="eyebrow">PANEL GENERAL</p><h1>Resumen de inventario</h1><p>Revisa el stock disponible y registra los retiros de insumos.</p></div>
        <Link href="/inventario" className="button button-secondary"><Boxes size={17} /> Ver inventario</Link>
      </section>

      <section className="stats-grid">
        <article className="stat-card"><div className="stat-icon stat-icon-violet"><Boxes size={20} /></div><span className="stat-label">Insumos activos</span><strong className="stat-value">{products.length}</strong><span className="stat-foot">Productos registrados</span></article>
        <article className="stat-card"><div className="stat-icon stat-icon-blue"><PackagePlus size={20} /></div><span className="stat-label">Con existencias</span><strong className="stat-value">{productsWithStock}</strong><span className="stat-foot">Productos con stock disponible</span></article>
        <article className={`stat-card ${lowStock.length ? "stat-card-warning" : ""}`}><div className="stat-icon stat-icon-amber"><AlertTriangle size={20} /></div><span className="stat-label">Stock bajo</span><strong className="stat-value">{lowStock.length}</strong><span className="stat-foot">En o bajo el mínimo definido</span></article>
        <article className="stat-card"><div className="stat-icon stat-icon-green"><ArrowUpRight size={20} /></div><span className="stat-label">Retiros recientes</span><strong className="stat-value">{withdrawals}</strong><span className="stat-foot">Entre los últimos 8 movimientos</span></article>
      </section>

      <PasskeyManager />

      <section className="dashboard-grid">
        <article className="panel withdrawal-panel">
          <div className="panel-heading"><div><div className="panel-icon"><PackageMinus size={18} /></div><h2>Registrar retiro</h2><p>El retiro quedará asociado a tu usuario. Confirma con la biometría o bloqueo seguro registrado de este dispositivo.</p></div><span className="subtle-tag">Salida de stock</span></div>
          <form onSubmit={submitWithdrawal} className="stack-form">
            <label htmlFor="withdraw-product">Insumo</label>
            <select id="withdraw-product" value={productId} onChange={(event) => setProductId(event.target.value)} required>
              <option value="">Selecciona un producto</option>
              {products.map((product) => <option key={product.id} value={product.id}>{product.name} · Stock: {number(Number(product.stock))} {product.unit}</option>)}
            </select>
            {productId && (() => { const product = products.find((item) => item.id === productId); return product ? <p className="field-hint">Disponible: <strong>{number(Number(product.stock))} {product.unit}</strong></p> : null; })()}
            <label htmlFor="withdraw-quantity">Cantidad a retirar</label>
            <input id="withdraw-quantity" type="number" min="0.01" step="0.01" value={quantity} onChange={(event) => setQuantity(event.target.value)} required />
            <label htmlFor="withdraw-notes">Observación <span className="optional-label">(opcional)</span></label>
            <input id="withdraw-notes" type="text" maxLength={300} placeholder="Ej. Uso en atención clínica" value={notes} onChange={(event) => setNotes(event.target.value)} />
            {message && <div className={`inline-message ${message.type}`}><span>{message.type === "success" ? <CheckCircle2 size={17} /> : <AlertTriangle size={17} />}</span>{message.text}</div>}
            <button className="button button-primary button-full" type="submit" disabled={submitting || products.length === 0}>{submitting ? "Validando y registrando…" : "Validar biometría y retirar"}<Fingerprint size={17} /></button>
          </form>
          <p className="secure-note"><CheckCircle2 size={14} /> El stock solo se descuenta después de validar la credencial biométrica en el servidor.</p>
        </article>

        <article className="panel low-stock-panel">
          <div className="panel-heading"><div><div className="panel-icon amber"><AlertTriangle size={18} /></div><h2>Alertas de stock</h2><p>Insumos que requieren reposición.</p></div><Link className="text-link" href="/inventario">Ver todos <ChevronRight size={15} /></Link></div>
          {lowStock.length ? <div className="compact-list">{lowStock.slice(0, 6).map((product) => <div className="compact-row" key={product.id}><div className="product-symbol"><Boxes size={17} /></div><div className="compact-main"><strong>{product.name}</strong><span>{product.category}</span></div><div className="stock-indicator"><strong>{number(Number(product.stock))}</strong><span>mín. {number(Number(product.minimum_stock))} {product.unit}</span></div></div>)}</div> : <div className="empty-state"><div className="empty-icon success"><CheckCircle2 size={22} /></div><strong>Todo en orden</strong><span>No hay productos bajo el stock mínimo.</span></div>}
        </article>
      </section>

      <section className="panel movements-panel">
        <div className="panel-heading"><div><div className="panel-icon"><Clock3 size={18} /></div><h2>Últimos movimientos</h2><p>Actividad reciente del inventario.</p></div><Link href="/historial" className="text-link">Ver historial completo <ChevronRight size={15} /></Link></div>
        {movements.length ? <div className="table-wrap"><table><thead><tr><th>Insumo</th><th>Movimiento</th><th>Cantidad</th><th>Responsable</th><th>Fecha</th></tr></thead><tbody>{movements.map((movement) => <tr key={movement.id}><td><strong>{movement.products?.name ?? "Producto eliminado"}</strong></td><td><span className={`movement-pill ${movement.movement_type}`}>{movement.movement_type === "retiro" ? <ArrowUpRight size={13} /> : <ArrowDownLeft size={13} />}{movement.movement_type === "retiro" ? "Retiro" : "Ingreso"}</span></td><td>{number(Number(movement.quantity))} {movement.products?.unit ?? ""}</td><td>{movement.profiles?.full_name ?? "Usuario"}</td><td className="date-cell">{formatDate(movement.created_at)}</td></tr>)}</tbody></table></div> : <div className="empty-state"><div className="empty-icon"><RefreshCw size={21} /></div><strong>Aún no hay movimientos</strong><span>Los retiros e ingresos aparecerán aquí.</span></div>}
      </section>
    </div>
  );
}
