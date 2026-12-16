"use client";

import Link from "next/link";
import { useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { startAuthentication } from "@simplewebauthn/browser";
import {
  AlertTriangle, ArrowDownLeft, ArrowUpRight, Boxes, CalendarClock, CheckCircle2,
  ChevronRight, Clock3, Fingerprint, Minus, PackageMinus, Plus, RefreshCw,
  RotateCcw, Scan, SlidersHorizontal, Trash2, Undo2, X,
} from "lucide-react";
import { PasskeyManager } from "@/components/passkey-manager";
import { MOVEMENT_PURPOSE, type MovementMode } from "@/lib/webauthn/purposes";
import { friendlyBiometricError } from "@/lib/errors";
import { expiryLabel, expiryState, formatDateTime, formatNumber } from "@/lib/format";
import type {
  CartItem, InventorySummary, Movement, MovementType, Product, ReturnableWithdrawal,
} from "@/lib/types";

const MAX_CART_ITEMS = 40;

/** Redondea a 2 decimales sin arrastrar errores de punto flotante. */
function round2(value: number) {
  return Math.round(value * 100) / 100;
}

function clampQuantity(value: number, maximum: number) {
  return round2(Math.min(Math.max(value, 0.01), Math.max(maximum, 0.01)));
}

async function requestBiometric(mode: MovementMode) {
  if (!window.isSecureContext || !window.PublicKeyCredential) {
    throw new Error("La confirmación biométrica requiere abrir la aplicación mediante HTTPS.");
  }

  const optionsResponse = await fetch("/api/webauthn/authentication/options", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    // El propósito sale de la tabla compartida con el servidor.
    body: JSON.stringify({ purpose: MOVEMENT_PURPOSE[mode] }),
  });
  const optionsData = await optionsResponse.json();
  if (!optionsResponse.ok) {
    throw new Error(optionsData.error ?? "No se pudo preparar la confirmación biométrica.");
  }

  const authenticationResponse = await startAuthentication({ optionsJSON: optionsData.options });
  return { challengeId: optionsData.challengeId, authenticationResponse };
}

export function DashboardClient({
  products,
  movements,
  returnableWithdrawals,
  summary,
  credentials,
}: {
  products: Product[];
  movements: Movement[];
  returnableWithdrawals: ReturnableWithdrawal[];
  summary: InventorySummary;
  credentials: { id: string; device_name: string; created_at: string; last_used_at: string | null }[];
}) {
  const router = useRouter();
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [mode, setMode] = useState<MovementMode>("retiro");
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [withdrawalId, setWithdrawalId] = useState("");
  const [returnQuantity, setReturnQuantity] = useState("1");
  const [notes, setNotes] = useState("");
  const [showNotes, setShowNotes] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const lowStock = useMemo(
    () => products.filter((product) => Number(product.stock) <= Number(product.minimum_stock)),
    [products],
  );

  const expiringSoon = useMemo(
    () => products
      .filter((product) => ["soon", "expired"].includes(expiryState(product.expiry_date)))
      .sort((a, b) => (a.expiry_date ?? "").localeCompare(b.expiry_date ?? "")),
    [products],
  );

  const inCart = useMemo(() => new Set(cart.map((item) => item.product_id)), [cart]);

  const availableProducts = useMemo(() => {
    const query = search.trim().toLowerCase();
    return products
      .filter((product) => {
        if (!product.is_active || Number(product.stock) <= 0) return false;
        if (inCart.has(product.id)) return false;
        if (!query) return true;
        const haystack = `${product.name} ${product.category} ${product.sku ?? ""} ${product.barcode ?? ""}`;
        return haystack.toLowerCase().includes(query);
      })
      .slice(0, 8);
  }, [products, search, inCart]);

  const selectedReturn = returnableWithdrawals.find((item) => item.id === withdrawalId);
  const cartTotal = cart.reduce((total, item) => total + item.quantity, 0);

  function resetMovementForm() {
    setCart([]);
    setWithdrawalId("");
    setReturnQuantity("1");
    setNotes("");
    setShowNotes(false);
    setSearch("");
  }

  function changeMode(nextMode: MovementMode) {
    setMode(nextMode);
    setMessage(null);
    resetMovementForm();
  }

  function addToCart(product: Product) {
    setMessage(null);
    setCart((current) => {
      if (current.some((item) => item.product_id === product.id)) return current;
      if (current.length >= MAX_CART_ITEMS) {
        setMessage({ type: "error", text: `Puedes retirar hasta ${MAX_CART_ITEMS} insumos distintos por vez.` });
        return current;
      }
      return [...current, {
        product_id: product.id,
        name: product.name,
        unit: product.unit,
        quantity: 1,
        available: Number(product.stock),
      }];
    });
    setSearch("");
    searchInputRef.current?.focus();
  }

  function updateCartQuantity(productId: string, quantity: number) {
    setCart((current) => current.map((item) => (
      item.product_id === productId
        ? { ...item, quantity: clampQuantity(quantity, item.available) }
        : item
    )));
  }

  function removeFromCart(productId: string) {
    setCart((current) => current.filter((item) => item.product_id !== productId));
  }

  /**
   * Permite trabajar con lector de código de barras: al presionar Enter se
   * agrega la coincidencia exacta de código, o la única coincidencia visible.
   */
  function handleSearchKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const query = search.trim().toLowerCase();
    if (!query) return;

    const exact = products.find((product) => (
      product.is_active
      && Number(product.stock) > 0
      && !inCart.has(product.id)
      && ((product.barcode ?? "").toLowerCase() === query || (product.sku ?? "").toLowerCase() === query)
    ));
    const target = exact ?? (availableProducts.length === 1 ? availableProducts[0] : null);

    if (target) addToCart(target);
    else setMessage({ type: "error", text: "No encontramos un insumo con ese código." });
  }

  function selectReturn(item: ReturnableWithdrawal) {
    setWithdrawalId(item.id);
    // Por defecto propone devolver todo lo que aún no ha sido devuelto.
    setReturnQuantity(String(item.remaining_quantity));
    setMessage(null);
  }

  async function submitMovement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);

    if (mode === "retiro" && cart.length === 0) {
      setMessage({ type: "error", text: "Agrega al menos un insumo al retiro." });
      return;
    }

    if (mode === "devolucion") {
      if (!selectedReturn) {
        setMessage({ type: "error", text: "Selecciona el retiro que quieres devolver." });
        return;
      }
      const quantity = Number(returnQuantity);
      if (!Number.isFinite(quantity) || quantity <= 0) {
        setMessage({ type: "error", text: "Ingresa una cantidad mayor que cero." });
        return;
      }
      if (quantity > selectedReturn.remaining_quantity) {
        setMessage({
          type: "error",
          text: `Puedes devolver como máximo ${formatNumber(selectedReturn.remaining_quantity)} ${selectedReturn.unit}.`,
        });
        return;
      }
    }

    setSubmitting(true);
    try {
      const biometric = await requestBiometric(mode);
      const endpoint = mode === "retiro" ? "/api/withdrawals" : "/api/returns";
      const payload = mode === "retiro"
        ? {
            ...biometric,
            items: cart.map((item) => ({ productId: item.product_id, quantity: item.quantity })),
            notes: notes.trim() || null,
          }
        : {
            ...biometric,
            originalMovementId: withdrawalId,
            quantity: Number(returnQuantity),
            notes: notes.trim() || null,
          };

      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const responseData = await response.json();
      if (!response.ok) throw new Error(responseData.error ?? "No se pudo registrar el movimiento.");

      setMessage({ type: "success", text: responseData.message ?? "Movimiento registrado." });
      resetMovementForm();
      router.refresh();
    } catch (error) {
      setMessage({ type: "error", text: friendlyBiometricError(error, "No se pudo registrar el movimiento.") });
    } finally {
      setSubmitting(false);
    }
  }

  const canSubmit = mode === "retiro" ? cart.length > 0 : Boolean(selectedReturn);

  return (
    <div className="page-stack">
      <section className="page-heading heading-with-action">
        <div>
          <p className="eyebrow">PANEL GENERAL</p>
          <h1>Resumen de inventario</h1>
          <p>Registra salidas y devoluciones de insumos en pocos pasos.</p>
        </div>
        <Link href="/inventario" className="button button-secondary">
          <Boxes size={17} /> Ver inventario
        </Link>
      </section>

      <section className="stats-grid">
        <StatCard
          tone="violet"
          icon={<Boxes size={20} />}
          label="Insumos activos"
          value={summary.total_products}
          foot={`${formatNumber(summary.with_stock)} con existencias`}
        />
        <StatCard
          tone="amber"
          icon={<AlertTriangle size={20} />}
          label="Stock bajo"
          value={summary.low_stock}
          foot={`${formatNumber(summary.out_of_stock)} sin stock`}
          warning={summary.low_stock > 0}
          href="/inventario?filtro=bajo"
        />
        <StatCard
          tone="blue"
          icon={<CalendarClock size={20} />}
          label="Por vencer"
          value={summary.expiring_soon}
          foot="Vencen dentro de 60 días"
          warning={summary.expiring_soon > 0}
          href="/inventario?filtro=vencimiento"
        />
        <StatCard
          tone="green"
          icon={<ArrowUpRight size={20} />}
          label="Retiros del mes"
          value={summary.withdrawals_last_30_days}
          foot="Últimos 30 días"
        />
      </section>

      <section className="panel quick-action-panel">
        <div className="panel-heading quick-action-heading">
          <div>
            <div className="panel-icon"><PackageMinus size={18} /></div>
            <h2>Movimiento rápido</h2>
            <p>Arma el retiro completo y confirma una sola vez con tu huella.</p>
          </div>
          <span className="subtle-tag"><Fingerprint size={14} /> Confirmación biométrica</span>
        </div>

        <div className="quick-mode-switch" role="tablist" aria-label="Tipo de movimiento">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "retiro"}
            className={mode === "retiro" ? "active" : ""}
            onClick={() => changeMode("retiro")}
          >
            <ArrowUpRight size={16} /> Retirar
            {cart.length > 0 && <span>{cart.length}</span>}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "devolucion"}
            className={mode === "devolucion" ? "active" : ""}
            onClick={() => changeMode("devolucion")}
          >
            <Undo2 size={16} /> Devolver
            {returnableWithdrawals.length > 0 && <span>{returnableWithdrawals.length}</span>}
          </button>
        </div>

        <form onSubmit={submitMovement} className="quick-action-form">
          {mode === "retiro" ? (
            <>
              <label className="quick-label" htmlFor="quick-product-search">
                ¿Qué insumos necesitas?
              </label>
              <div className="quick-search">
                <Scan size={18} />
                <input
                  id="quick-product-search"
                  ref={searchInputRef}
                  autoComplete="off"
                  placeholder="Busca o escanea el código del insumo"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  onKeyDown={handleSearchKeyDown}
                />
                {search && (
                  <button type="button" className="quick-clear" onClick={() => setSearch("")} aria-label="Limpiar búsqueda">
                    <X size={16} />
                  </button>
                )}
              </div>
              <p className="quick-hint">
                Toca un insumo para sumarlo al retiro. Con lector de códigos, escanea y presiona Enter.
              </p>

              <div className="quick-product-list">
                {availableProducts.length ? availableProducts.map((product) => (
                  <button
                    type="button"
                    className="quick-product-option"
                    key={product.id}
                    onClick={() => addToCart(product)}
                  >
                    <span className="quick-product-icon"><Boxes size={18} /></span>
                    <span className="quick-product-main">
                      <strong>{product.name}</strong>
                      <small>{product.category}{product.location ? ` · ${product.location}` : ""}</small>
                    </span>
                    <span className="quick-product-stock">
                      {formatNumber(product.stock)} <small>{product.unit}</small>
                    </span>
                    <Plus size={16} />
                  </button>
                )) : (
                  <div className="quick-empty">
                    {search ? "No hay coincidencias con stock disponible." : "Todos los insumos disponibles ya están en el retiro."}
                  </div>
                )}
              </div>

              {cart.length > 0 && (
                <div className="cart-panel">
                  <div className="cart-heading">
                    <strong>Retiro en preparación</strong>
                    <span>{cart.length} {cart.length === 1 ? "insumo" : "insumos"} · {formatNumber(cartTotal)} unidades</span>
                  </div>
                  <ul className="cart-list">
                    {cart.map((item) => (
                      <li key={item.product_id} className="cart-row">
                        <div className="cart-row-main">
                          <strong>{item.name}</strong>
                          <small>Disponible: {formatNumber(item.available)} {item.unit}</small>
                        </div>
                        <QuantityStepper
                          value={item.quantity}
                          maximum={item.available}
                          unit={item.unit}
                          onChange={(next) => updateCartQuantity(item.product_id, next)}
                        />
                        <button
                          type="button"
                          className="icon-button cart-remove"
                          onClick={() => removeFromCart(item.product_id)}
                          aria-label={`Quitar ${item.name} del retiro`}
                        >
                          <Trash2 size={17} />
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          ) : (
            <>
              <label className="quick-label">Selecciona el retiro que no utilizaste</label>
              <div className="quick-return-list">
                {returnableWithdrawals.length ? returnableWithdrawals.map((item) => (
                  <button
                    type="button"
                    key={item.id}
                    className={`quick-return-option ${withdrawalId === item.id ? "selected" : ""}`}
                    onClick={() => selectReturn(item)}
                  >
                    <span className="quick-product-icon"><RotateCcw size={18} /></span>
                    <span className="quick-product-main">
                      <strong>{item.product_name}</strong>
                      <small>
                        Retiraste {formatNumber(item.withdrawn_quantity)} {item.unit} · {formatDateTime(item.created_at)}
                      </small>
                    </span>
                    <span className="quick-product-stock">
                      <strong>{formatNumber(item.remaining_quantity)}</strong>
                      <small>{item.unit} por devolver</small>
                    </span>
                    <ChevronRight size={16} />
                  </button>
                )) : (
                  <div className="quick-empty">
                    <CheckCircle2 size={20} />
                    <strong>No tienes retiros pendientes de devolución</strong>
                    <span>Los insumos que retires aparecerán aquí si queda cantidad por devolver.</span>
                  </div>
                )}
              </div>

              {selectedReturn && (
                <div className="quick-quantity-area">
                  <div className="quick-quantity-copy">
                    <span>Cantidad a devolver</span>
                    <small>
                      Máximo pendiente: {formatNumber(selectedReturn.remaining_quantity)} {selectedReturn.unit}
                    </small>
                  </div>
                  <QuantityStepper
                    value={Number(returnQuantity) || 0}
                    maximum={selectedReturn.remaining_quantity}
                    unit={selectedReturn.unit}
                    onChange={(next) => setReturnQuantity(String(next))}
                  />
                </div>
              )}
            </>
          )}

          {canSubmit && (
            <>
              <button
                type="button"
                className="quick-notes-toggle"
                onClick={() => setShowNotes((value) => !value)}
              >
                {showNotes ? "Ocultar observación" : "Agregar observación (opcional)"}
              </button>
              {showNotes && (
                <input
                  className="quick-notes-input"
                  type="text"
                  maxLength={300}
                  placeholder={mode === "retiro" ? "Ej. Insumos para box 3" : "Ej. No se abrió, se devuelve completo"}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                />
              )}
              <div className="quick-confirm-summary">
                <span>{mode === "retiro" ? "Vas a retirar" : "Vas a devolver"}</span>
                <strong>
                  {mode === "retiro"
                    ? `${cart.length} ${cart.length === 1 ? "insumo" : "insumos"} · ${formatNumber(cartTotal)} unidades`
                    : `${formatNumber(Number(returnQuantity) || 0)} ${selectedReturn?.unit} · ${selectedReturn?.product_name}`}
                </strong>
              </div>
            </>
          )}

          {message && (
            <div className={`inline-message ${message.type}`}>
              <span>{message.type === "success" ? <CheckCircle2 size={17} /> : <AlertTriangle size={17} />}</span>
              {message.text}
            </div>
          )}

          <button
            className="button button-primary button-full quick-confirm-button"
            type="submit"
            disabled={submitting || !canSubmit}
          >
            {submitting
              ? "Verificando…"
              : mode === "retiro"
                ? "Confirmar retiro con huella"
                : "Confirmar devolución con huella"}
            <Fingerprint size={18} />
          </button>
          <p className="secure-note">
            <CheckCircle2 size={14} /> El movimiento se registra solo después de validar tu dispositivo.
          </p>
        </form>
      </section>

      <section className="dashboard-grid">
        <article className="panel low-stock-panel">
          <div className="panel-heading">
            <div>
              <div className="panel-icon amber"><AlertTriangle size={18} /></div>
              <h2>Alertas de stock</h2>
              <p>Insumos que requieren reposición.</p>
            </div>
            <Link className="text-link" href="/inventario?filtro=bajo">Ver todos <ChevronRight size={15} /></Link>
          </div>
          {lowStock.length ? (
            <div className="compact-list">
              {lowStock.slice(0, 6).map((product) => (
                <div className="compact-row" key={product.id}>
                  <div className="product-symbol"><Boxes size={17} /></div>
                  <div className="compact-main">
                    <strong>{product.name}</strong>
                    <span>{product.category}</span>
                  </div>
                  <div className="stock-indicator">
                    <strong>{formatNumber(product.stock)}</strong>
                    <span>mín. {formatNumber(product.minimum_stock)} {product.unit}</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="empty-state">
              <div className="empty-icon success"><CheckCircle2 size={22} /></div>
              <strong>Todo en orden</strong>
              <span>No hay productos bajo el stock mínimo.</span>
            </div>
          )}
        </article>

        <article className="panel low-stock-panel">
          <div className="panel-heading">
            <div>
              <div className="panel-icon amber"><CalendarClock size={18} /></div>
              <h2>Próximos a vencer</h2>
              <p>Lotes que conviene usar primero.</p>
            </div>
            <Link className="text-link" href="/inventario?filtro=vencimiento">Ver todos <ChevronRight size={15} /></Link>
          </div>
          {expiringSoon.length ? (
            <div className="compact-list">
              {expiringSoon.slice(0, 6).map((product) => (
                <div className="compact-row" key={product.id}>
                  <div className="product-symbol"><CalendarClock size={17} /></div>
                  <div className="compact-main">
                    <strong>{product.name}</strong>
                    <span>{product.batch_code ? `Lote ${product.batch_code}` : product.category}</span>
                  </div>
                  <div className="stock-indicator">
                    <span className={`status-pill ${expiryState(product.expiry_date) === "expired" ? "low" : "warning"}`}>
                      {expiryLabel(product.expiry_date)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="empty-state">
              <div className="empty-icon success"><CheckCircle2 size={22} /></div>
              <strong>Sin vencimientos próximos</strong>
              <span>Ningún insumo vence en los próximos 60 días.</span>
            </div>
          )}
        </article>
      </section>

      <PasskeyManager initialCredentials={credentials} />

      <section className="panel movements-panel">
        <div className="panel-heading">
          <div>
            <div className="panel-icon"><Clock3 size={18} /></div>
            <h2>Últimos movimientos</h2>
            <p>Actividad reciente del inventario.</p>
          </div>
          <Link href="/historial" className="text-link">
            Ver historial completo <ChevronRight size={15} />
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
            <div className="empty-icon"><RefreshCw size={21} /></div>
            <strong>Aún no hay movimientos</strong>
            <span>Los retiros, ingresos y devoluciones aparecerán aquí.</span>
          </div>
        )}
      </section>
    </div>
  );
}

function StatCard({
  icon, label, value, foot, tone, warning, href,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
  foot: string;
  tone: "violet" | "blue" | "amber" | "green";
  warning?: boolean;
  href?: string;
}) {
  const content = (
    <>
      <div className={`stat-icon stat-icon-${tone}`}>{icon}</div>
      <span className="stat-label">{label}</span>
      <strong className="stat-value">{formatNumber(value)}</strong>
      <span className="stat-foot">{foot}</span>
    </>
  );

  const className = `stat-card ${warning ? "stat-card-warning" : ""}`;
  if (href) return <Link href={href} className={`${className} stat-card-link`}>{content}</Link>;
  return <article className={className}>{content}</article>;
}

/** Control de cantidad reutilizable: pasos de 1, acepta decimales escritos. */
export function QuantityStepper({
  value, maximum, unit, onChange,
}: {
  value: number;
  maximum: number;
  unit: string;
  onChange: (value: number) => void;
}) {
  return (
    <div className="quick-quantity-control">
      <button
        type="button"
        aria-label="Disminuir cantidad"
        onClick={() => onChange(clampQuantity(value - 1, maximum))}
        disabled={value <= 0.01}
      >
        <Minus size={18} />
      </button>
      <input
        aria-label={`Cantidad en ${unit}`}
        type="number"
        min="0.01"
        max={maximum}
        step="0.01"
        value={value}
        inputMode="decimal"
        onChange={(event) => {
          const next = Number(event.target.value);
          if (Number.isFinite(next)) onChange(next);
        }}
        onBlur={(event) => onChange(clampQuantity(Number(event.target.value) || 0.01, maximum))}
      />
      <button
        type="button"
        aria-label="Aumentar cantidad"
        onClick={() => onChange(clampQuantity(value + 1, maximum))}
        disabled={value >= maximum}
      >
        <Plus size={18} />
      </button>
    </div>
  );
}

export function MovementBadge({ type }: { type: MovementType }) {
  if (type === "retiro") {
    return <span className="movement-pill retiro"><ArrowUpRight size={13} /> Retiro</span>;
  }
  if (type === "devolucion") {
    return <span className="movement-pill devolucion"><Undo2 size={13} /> Devolución</span>;
  }
  if (type === "ajuste") {
    return <span className="movement-pill ajuste"><SlidersHorizontal size={13} /> Ajuste</span>;
  }
  return <span className="movement-pill ingreso"><ArrowDownLeft size={13} /> Ingreso</span>;
}
