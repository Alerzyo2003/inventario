"use client";

import Link from "next/link";
import { useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { startAuthentication } from "@simplewebauthn/browser";
import {
  AlertTriangle, ArrowDownLeft, ArrowUpRight, Boxes, CheckCircle2, ChevronRight,
  Clock3, Fingerprint, Minus, PackageMinus, Plus, RefreshCw, RotateCcw, Search,
  Undo2, X,
} from "lucide-react";
import { PasskeyManager } from "@/components/passkey-manager";
import type { Movement, Product, ReturnableWithdrawal } from "@/lib/types";

type Mode = "retiro" | "devolucion";

function formatDate(value: string) {
  return new Intl.DateTimeFormat("es-CL", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function number(value: number) {
  return new Intl.NumberFormat("es-CL", { maximumFractionDigits: 2 }).format(Number(value));
}

async function requestBiometric(purpose: Mode) {
  if (!window.isSecureContext || !window.PublicKeyCredential) {
    throw new Error("La confirmación biométrica requiere abrir la aplicación mediante HTTPS.");
  }
  const optionsResponse = await fetch("/api/webauthn/authentication/options", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ purpose }),
  });
  const optionsData = await optionsResponse.json();
  if (!optionsResponse.ok) throw new Error(optionsData.error ?? "No se pudo preparar la confirmación biométrica.");
  const authenticationResponse = await startAuthentication({ optionsJSON: optionsData.options });
  return { challengeId: optionsData.challengeId, authenticationResponse };
}

export function DashboardClient({
  products,
  movements,
  returnableWithdrawals,
}: {
  products: Product[];
  movements: Movement[];
  returnableWithdrawals: ReturnableWithdrawal[];
}) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("retiro");
  const [search, setSearch] = useState("");
  const [productId, setProductId] = useState("");
  const [withdrawalId, setWithdrawalId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [notes, setNotes] = useState("");
  const [showNotes, setShowNotes] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const lowStock = products.filter((product) => Number(product.stock) <= Number(product.minimum_stock));
  const productsWithStock = products.filter((product) => Number(product.stock) > 0).length;
  const withdrawals = movements.filter((movement) => movement.movement_type === "retiro").length;
  const selectedProduct = products.find((item) => item.id === productId);
  const selectedReturn = returnableWithdrawals.find((item) => item.id === withdrawalId);
  const availableProducts = useMemo(() => products.filter((product) => {
    if (!product.is_active || Number(product.stock) <= 0) return false;
    const query = search.trim().toLowerCase();
    return !query || `${product.name} ${product.category} ${product.sku ?? ""}`.toLowerCase().includes(query);
  }).slice(0, 8), [products, search]);

  function changeMode(nextMode: Mode) {
    setMode(nextMode);
    setMessage(null);
    setQuantity("1");
    setNotes("");
    setShowNotes(false);
    setProductId("");
    setWithdrawalId("");
    setSearch("");
  }

  function selectProduct(product: Product) {
    setProductId(product.id);
    setQuantity("1");
    setSearch(product.name);
    setMessage(null);
  }

  function selectReturn(item: ReturnableWithdrawal) {
    setWithdrawalId(item.id);
    // Por defecto propone devolver todo lo que aún no ha sido devuelto.
    setQuantity(String(item.remaining_quantity));
    setMessage(null);
  }

  function adjustQuantity(direction: -1 | 1, maximum?: number) {
    const current = Number(quantity) || 1;
    const next = Math.max(1, current + direction);
    setQuantity(String(maximum === undefined ? next : Math.min(maximum, next)));
  }

  async function submitMovement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      setMessage({ type: "error", text: "Ingresa una cantidad mayor que cero." });
      return;
    }

    if (mode === "retiro") {
      if (!productId || !selectedProduct) {
        setMessage({ type: "error", text: "Selecciona el insumo que necesitas." });
        return;
      }
      if (qty > Number(selectedProduct.stock)) {
        setMessage({ type: "error", text: `Solo quedan ${number(Number(selectedProduct.stock))} ${selectedProduct.unit}.` });
        return;
      }
    } else {
      if (!withdrawalId || !selectedReturn) {
        setMessage({ type: "error", text: "Selecciona el retiro que quieres devolver." });
        return;
      }
      if (qty > selectedReturn.remaining_quantity) {
        setMessage({ type: "error", text: `Puedes devolver como máximo ${number(selectedReturn.remaining_quantity)} ${selectedReturn.unit}.` });
        return;
      }
    }

    setSubmitting(true);
    try {
      const biometric = await requestBiometric(mode);
      const endpoint = mode === "retiro" ? "/api/withdrawals" : "/api/returns";
      const payload = mode === "retiro"
        ? { ...biometric, productId, quantity: qty, notes: notes.trim() || null }
        : { ...biometric, originalMovementId: withdrawalId, quantity: qty, notes: notes.trim() || null };

      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const responseData = await response.json();
      if (!response.ok) throw new Error(responseData.error ?? "No se pudo registrar el movimiento.");

      setMessage({ type: "success", text: responseData.message ?? (mode === "retiro" ? "Retiro registrado." : "Devolución registrada. El stock fue actualizado.") });
      setProductId("");
      setWithdrawalId("");
      setSearch("");
      setQuantity("1");
      setNotes("");
      setShowNotes(false);
      router.refresh();
    } catch (error) {
      const errorName = error instanceof Error ? error.name : "";
      const errorText = error instanceof Error ? error.message : "No se pudo registrar el movimiento.";
      setMessage({ type: "error", text: errorName === "NotAllowedError" ? "No se completó la verificación del teléfono. Inténtalo nuevamente." : errorText });
    } finally {
      setSubmitting(false);
    }
  }

  const selectedName = mode === "retiro" ? selectedProduct?.name : selectedReturn?.product_name;
  const selectedUnit = mode === "retiro" ? selectedProduct?.unit : selectedReturn?.unit;
  const selectedMax = mode === "retiro" ? Number(selectedProduct?.stock ?? 0) : Number(selectedReturn?.remaining_quantity ?? 0);

  return (
    <div className="page-stack">
      <section className="page-heading heading-with-action">
        <div><p className="eyebrow">PANEL GENERAL</p><h1>Resumen de inventario</h1><p>Registra salidas y devoluciones de insumos en pocos pasos.</p></div>
        <Link href="/inventario" className="button button-secondary"><Boxes size={17} /> Ver inventario</Link>
      </section>

      <section className="stats-grid">
        <article className="stat-card"><div className="stat-icon stat-icon-violet"><Boxes size={20} /></div><span className="stat-label">Insumos activos</span><strong className="stat-value">{products.length}</strong><span className="stat-foot">Productos registrados</span></article>
        <article className="stat-card"><div className="stat-icon stat-icon-blue"><PackageMinus size={20} /></div><span className="stat-label">Con existencias</span><strong className="stat-value">{productsWithStock}</strong><span className="stat-foot">Productos con stock disponible</span></article>
        <article className={`stat-card ${lowStock.length ? "stat-card-warning" : ""}`}><div className="stat-icon stat-icon-amber"><AlertTriangle size={20} /></div><span className="stat-label">Stock bajo</span><strong className="stat-value">{lowStock.length}</strong><span className="stat-foot">En o bajo el mínimo definido</span></article>
        <article className="stat-card"><div className="stat-icon stat-icon-green"><ArrowUpRight size={20} /></div><span className="stat-label">Retiros recientes</span><strong className="stat-value">{withdrawals}</strong><span className="stat-foot">Entre los últimos 8 movimientos</span></article>
      </section>

      <PasskeyManager />

      <section className="panel quick-action-panel">
        <div className="panel-heading quick-action-heading">
          <div><div className="panel-icon"><PackageMinus size={18} /></div><h2>Movimiento rápido</h2><p>Retira lo que necesitas o devuelve lo que no utilizaste.</p></div>
          <span className="subtle-tag">Confirmación biométrica</span>
        </div>

        <div className="quick-mode-switch" role="tablist" aria-label="Tipo de movimiento">
          <button type="button" role="tab" aria-selected={mode === "retiro"} className={mode === "retiro" ? "active" : ""} onClick={() => changeMode("retiro")}><ArrowUpRight size={16} /> Retirar</button>
          <button type="button" role="tab" aria-selected={mode === "devolucion"} className={mode === "devolucion" ? "active" : ""} onClick={() => changeMode("devolucion")}><Undo2 size={16} /> Devolver <span>{returnableWithdrawals.length}</span></button>
        </div>

        <form onSubmit={submitMovement} className="quick-action-form">
          {mode === "retiro" ? (
            <>
              <label className="quick-label" htmlFor="quick-product-search">¿Qué insumo necesitas?</label>
              <div className="quick-search"><Search size={18} /><input id="quick-product-search" autoComplete="off" placeholder="Busca por nombre, código o categoría" value={search} onChange={(event) => { setSearch(event.target.value); setProductId(""); }} /></div>
              {selectedProduct ? (
                <div className="quick-selected-product">
                  <div className="quick-product-icon"><Boxes size={20} /></div>
                  <div className="quick-product-main"><strong>{selectedProduct.name}</strong><span>Disponible: {number(Number(selectedProduct.stock))} {selectedProduct.unit}</span></div>
                  <button type="button" className="quick-clear" onClick={() => { setProductId(""); setSearch(""); }} aria-label="Cambiar insumo"><X size={18} /></button>
                </div>
              ) : (
                <div className="quick-product-list">
                  {availableProducts.length ? availableProducts.map((product) => (
                    <button type="button" className="quick-product-option" key={product.id} onClick={() => selectProduct(product)}>
                      <span className="quick-product-icon"><Boxes size={18} /></span>
                      <span className="quick-product-main"><strong>{product.name}</strong><small>{product.category}</small></span>
                      <span className="quick-product-stock">{number(Number(product.stock))} <small>{product.unit}</small></span>
                      <ChevronRight size={16} />
                    </button>
                  )) : <div className="quick-empty">No hay coincidencias con stock disponible.</div>}
                </div>
              )}
            </>
          ) : (
            <>
              <label className="quick-label">Selecciona el retiro que no utilizaste</label>
              <div className="quick-return-list">
                {returnableWithdrawals.length ? returnableWithdrawals.slice(0, 30).map((item) => (
                  <button type="button" key={item.id} className={`quick-return-option ${withdrawalId === item.id ? "selected" : ""}`} onClick={() => selectReturn(item)}>
                    <span className="quick-product-icon"><RotateCcw size={18} /></span>
                    <span className="quick-product-main"><strong>{item.product_name}</strong><small>Retiraste {number(item.withdrawn_quantity)} {item.unit} · {formatDate(item.created_at)}</small></span>
                    <span className="quick-product-stock"><strong>{number(item.remaining_quantity)}</strong><small>{item.unit} por devolver</small></span>
                    <ChevronRight size={16} />
                  </button>
                )) : <div className="quick-empty"><CheckCircle2 size={20} /><strong>No tienes retiros pendientes de devolución</strong><span>Los insumos que retires aparecerán aquí si queda cantidad por devolver.</span></div>}
              </div>
            </>
          )}

          {(mode === "retiro" ? !!selectedProduct : !!selectedReturn) && (
            <div className="quick-quantity-area">
              <div className="quick-quantity-copy"><span>{mode === "retiro" ? "Cantidad a retirar" : "Cantidad a devolver"}</span><small>{mode === "retiro" ? `Máximo disponible: ${number(selectedMax)} ${selectedUnit}` : `Máximo pendiente: ${number(selectedMax)} ${selectedUnit}`}</small></div>
              <div className="quick-quantity-control">
                <button type="button" aria-label="Disminuir cantidad" onClick={() => adjustQuantity(-1, selectedMax)} disabled={Number(quantity) <= 1}><Minus size={18} /></button>
                <input aria-label="Cantidad" type="number" min="0.01" max={selectedMax} step="0.01" value={quantity} onChange={(event) => setQuantity(event.target.value)} inputMode="decimal" />
                <button type="button" aria-label="Aumentar cantidad" onClick={() => adjustQuantity(1, selectedMax)} disabled={Number(quantity) >= selectedMax}><Plus size={18} /></button>
              </div>
            </div>
          )}

          {(mode === "retiro" ? !!selectedProduct : !!selectedReturn) && (
            <>
              <button type="button" className="quick-notes-toggle" onClick={() => setShowNotes((value) => !value)}>{showNotes ? "Ocultar observación" : "Agregar observación (opcional)"}</button>
              {showNotes && <input className="quick-notes-input" type="text" maxLength={300} placeholder={mode === "retiro" ? "Ej. Insumo para atención clínica" : "Ej. No se abrió, se devuelve completo"} value={notes} onChange={(event) => setNotes(event.target.value)} />}
              <div className="quick-confirm-summary"><span>{mode === "retiro" ? "Vas a retirar" : "Vas a devolver"}</span><strong>{number(qtySafe(quantity))} {selectedUnit} · {selectedName}</strong></div>
            </>
          )}

          {message && <div className={`inline-message ${message.type}`}><span>{message.type === "success" ? <CheckCircle2 size={17} /> : <AlertTriangle size={17} />}</span>{message.text}</div>}
          <button className="button button-primary button-full quick-confirm-button" type="submit" disabled={submitting || (mode === "retiro" ? !selectedProduct : !selectedReturn)}>
            {submitting ? "Verificando…" : mode === "retiro" ? "Confirmar retiro con huella" : "Confirmar devolución con huella"}
            <Fingerprint size={18} />
          </button>
          <p className="secure-note"><CheckCircle2 size={14} /> El movimiento se registra solo después de validar tu dispositivo.</p>
        </form>
      </section>

      <section className="dashboard-grid">
        <article className="panel low-stock-panel">
          <div className="panel-heading"><div><div className="panel-icon amber"><AlertTriangle size={18} /></div><h2>Alertas de stock</h2><p>Insumos que requieren reposición.</p></div><Link className="text-link" href="/inventario">Ver todos <ChevronRight size={15} /></Link></div>
          {lowStock.length ? <div className="compact-list">{lowStock.slice(0, 6).map((product) => <div className="compact-row" key={product.id}><div className="product-symbol"><Boxes size={17} /></div><div className="compact-main"><strong>{product.name}</strong><span>{product.category}</span></div><div className="stock-indicator"><strong>{number(Number(product.stock))}</strong><span>mín. {number(Number(product.minimum_stock))} {product.unit}</span></div></div>)}</div> : <div className="empty-state"><div className="empty-icon success"><CheckCircle2 size={22} /></div><strong>Todo en orden</strong><span>No hay productos bajo el stock mínimo.</span></div>}
        </article>
      </section>

      <section className="panel movements-panel">
        <div className="panel-heading"><div><div className="panel-icon"><Clock3 size={18} /></div><h2>Últimos movimientos</h2><p>Actividad reciente del inventario.</p></div><Link href="/historial" className="text-link">Ver historial completo <ChevronRight size={15} /></Link></div>
        {movements.length ? <div className="table-wrap"><table><thead><tr><th>Insumo</th><th>Movimiento</th><th>Cantidad</th><th>Responsable</th><th>Fecha</th></tr></thead><tbody>{movements.map((movement) => <tr key={movement.id}><td><strong>{movement.products?.name ?? "Producto eliminado"}</strong></td><td><MovementBadge movement={movement.movement_type} /></td><td>{number(Number(movement.quantity))} {movement.products?.unit ?? ""}</td><td>{movement.profiles?.full_name ?? "Usuario"}</td><td className="date-cell">{formatDate(movement.created_at)}</td></tr>)}</tbody></table></div> : <div className="empty-state"><div className="empty-icon"><RefreshCw size={21} /></div><strong>Aún no hay movimientos</strong><span>Los retiros, ingresos y devoluciones aparecerán aquí.</span></div>}
      </section>
    </div>
  );
}

function qtySafe(value: string) {
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? amount : 0;
}

function MovementBadge({ movement }: { movement: Movement["movement_type"] }) {
  if (movement === "retiro") return <span className="movement-pill retiro"><ArrowUpRight size={13} /> Retiro</span>;
  if (movement === "devolucion") return <span className="movement-pill devolucion"><Undo2 size={13} /> Devolución</span>;
  return <span className="movement-pill ingreso"><ArrowDownLeft size={13} /> Ingreso</span>;
}
