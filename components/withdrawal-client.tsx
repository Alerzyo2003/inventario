"use client";

import Link from "next/link";
import { useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { startAuthentication } from "@simplewebauthn/browser";
import {
  AlertTriangle, ArrowUpRight, CheckCircle2, ChevronRight, Fingerprint,
  Minus, Plus, RotateCcw, Scan, Trash2, Undo2, X,
} from "lucide-react";
import { MOVEMENT_PURPOSE, type MovementMode } from "@/lib/webauthn/purposes";
import { friendlyBiometricError } from "@/lib/errors";
import { formatDateTime, formatNumber } from "@/lib/format";
import type { CartItem, Product, ReturnableWithdrawal } from "@/lib/types";

const MAX_CART_ITEMS = 40;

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

/**
 * Pantalla principal: hacer un retiro, y nada más.
 * El resumen, las alertas y la seguridad biométrica viven en sus propias páginas.
 */
export function WithdrawalClient({
  products,
  returnableWithdrawals,
  hasBiometricDevice,
}: {
  products: Product[];
  returnableWithdrawals: ReturnableWithdrawal[];
  hasBiometricDevice: boolean;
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

  const inCart = useMemo(() => new Set(cart.map((item) => item.product_id)), [cart]);

  const matches = useMemo(() => {
    const query = search.trim().toLowerCase();
    return products
      .filter((product) => {
        if (!product.is_active || Number(product.stock) <= 0) return false;
        if (inCart.has(product.id)) return false;
        if (!query) return true;
        const haystack = `${product.name} ${product.category} ${product.sku ?? ""} ${product.barcode ?? ""}`;
        return haystack.toLowerCase().includes(query);
      })
      .slice(0, 60);
  }, [products, search, inCart]);

  const selectedReturn = returnableWithdrawals.find((item) => item.id === withdrawalId);
  const cartTotal = cart.reduce((total, item) => total + item.quantity, 0);

  function resetForm() {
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
    resetForm();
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

  /** Compatible con lector de códigos: escanear y presionar Enter agrega el insumo. */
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
    const target = exact ?? (matches.length === 1 ? matches[0] : null);

    if (target) addToCart(target);
    else setMessage({ type: "error", text: "No encontramos un insumo con ese código." });
  }

  function selectReturn(item: ReturnableWithdrawal) {
    setWithdrawalId(item.id);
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
      resetForm();
      router.refresh();
    } catch (error) {
      setMessage({ type: "error", text: friendlyBiometricError(error, "No se pudo registrar el movimiento.") });
    } finally {
      setSubmitting(false);
    }
  }

  const canSubmit = mode === "retiro" ? cart.length > 0 : Boolean(selectedReturn);

  return (
    <div className="focus-stack">
      {!hasBiometricDevice && (
        <Link href="/seguridad" className="setup-banner">
          <Fingerprint size={20} />
          <span>
            <strong>Falta vincular tu teléfono</strong>
            Sin un teléfono vinculado no puedes confirmar retiros. Toca aquí para activarlo.
          </span>
          <ChevronRight size={18} />
        </Link>
      )}

      <div className="mode-switch" role="tablist" aria-label="Tipo de movimiento">
        <button
          type="button"
          role="tab"
          aria-selected={mode === "retiro"}
          className={mode === "retiro" ? "active" : ""}
          onClick={() => changeMode("retiro")}
        >
          <ArrowUpRight size={18} /> Retirar
          {cart.length > 0 && <span className="mode-count">{cart.length}</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "devolucion"}
          className={mode === "devolucion" ? "active" : ""}
          onClick={() => changeMode("devolucion")}
        >
          <Undo2 size={18} /> Devolver
          {returnableWithdrawals.length > 0 && <span className="mode-count">{returnableWithdrawals.length}</span>}
        </button>
      </div>

      <form onSubmit={submitMovement} className="focus-form">
        {mode === "retiro" ? (
          <>
            <div className="focus-search">
              <Scan size={22} />
              <input
                ref={searchInputRef}
                autoComplete="off"
                aria-label="Buscar insumo"
                placeholder="Busca o escanea el insumo"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={handleSearchKeyDown}
              />
              {search && (
                <button type="button" onClick={() => setSearch("")} aria-label="Limpiar búsqueda">
                  <X size={20} />
                </button>
              )}
            </div>

            {cart.length > 0 && (
              <section className="cart-block">
                <h2 className="block-title">
                  Tu retiro
                  <span>{cart.length}</span>
                </h2>
                <ul className="cart-list">
                  {cart.map((item) => (
                    <li key={item.product_id} className="cart-row">
                      <div className="cart-row-main">
                        <strong>{item.name}</strong>
                        <small>Quedan {formatNumber(item.available)} {item.unit}</small>
                      </div>
                      <QuantityStepper
                        value={item.quantity}
                        maximum={item.available}
                        unit={item.unit}
                        onChange={(next) => updateCartQuantity(item.product_id, next)}
                      />
                      <button
                        type="button"
                        className="cart-remove"
                        onClick={() => removeFromCart(item.product_id)}
                        aria-label={`Quitar ${item.name}`}
                      >
                        <Trash2 size={19} />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section className="results-block">
              <h2 className="block-title">
                {search ? "Resultados" : "Insumos disponibles"}
                <span>{matches.length}</span>
              </h2>
              {matches.length ? (
                <div className="focus-results scrollable">
                  {matches.map((product) => (
                    <button type="button" key={product.id} onClick={() => addToCart(product)}>
                      <span className="focus-result-main">
                        <strong>{product.name}</strong>
                        <small>{product.category}{product.location ? ` · ${product.location}` : ""}</small>
                      </span>
                      <span className="focus-result-stock">
                        {formatNumber(product.stock)} <small>{product.unit}</small>
                      </span>
                      <Plus size={20} />
                    </button>
                  ))}
                </div>
              ) : (
                <p className="focus-empty">
                  {search
                    ? `No hay insumos con stock que coincidan con «${search}».`
                    : "Ya agregaste todos los insumos disponibles."}
                </p>
              )}
            </section>
          </>
        ) : (
          <>
            {returnableWithdrawals.length ? (
              <div className="focus-results return-list">
                {returnableWithdrawals.map((item) => (
                  <button
                    type="button"
                    key={item.id}
                    className={withdrawalId === item.id ? "selected" : ""}
                    onClick={() => selectReturn(item)}
                  >
                    <span className="focus-result-icon"><RotateCcw size={19} /></span>
                    <span className="focus-result-main">
                      <strong>{item.product_name}</strong>
                      <small>Retiraste {formatNumber(item.withdrawn_quantity)} {item.unit} · {formatDateTime(item.created_at)}</small>
                    </span>
                    <span className="focus-result-stock">
                      {formatNumber(item.remaining_quantity)} <small>por devolver</small>
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="focus-placeholder">
                <CheckCircle2 size={34} />
                <strong>No tienes nada por devolver</strong>
                <span>Los insumos que retires aparecerán aquí si te sobra cantidad.</span>
              </div>
            )}

            {selectedReturn && (
              <div className="focus-quantity">
                <div>
                  <strong>Cantidad a devolver</strong>
                  <small>Máximo {formatNumber(selectedReturn.remaining_quantity)} {selectedReturn.unit}</small>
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
            {showNotes ? (
              <input
                className="focus-notes"
                type="text"
                maxLength={300}
                autoFocus
                placeholder={mode === "retiro" ? "Ej. Insumos para box 3" : "Ej. No se abrió"}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
              />
            ) : (
              <button type="button" className="focus-notes-toggle" onClick={() => setShowNotes(true)}>
                Agregar una observación
              </button>
            )}
          </>
        )}

        {message && (
          <div className={`inline-message ${message.type}`}>
            <span>{message.type === "success" ? <CheckCircle2 size={18} /> : <AlertTriangle size={18} />}</span>
            {message.text}
          </div>
        )}

        <div className="focus-footer">
          {canSubmit && (
            <p className="focus-total">
              {mode === "retiro"
                ? `${cart.length} ${cart.length === 1 ? "insumo" : "insumos"} · ${formatNumber(cartTotal)} unidades`
                : `${formatNumber(Number(returnQuantity) || 0)} ${selectedReturn?.unit} de ${selectedReturn?.product_name}`}
            </p>
          )}
          <button className="focus-confirm" type="submit" disabled={submitting || !canSubmit}>
            <Fingerprint size={22} />
            {submitting
              ? "Verificando…"
              : mode === "retiro"
                ? "Confirmar retiro con huella"
                : "Confirmar devolución con huella"}
          </button>
        </div>
      </form>
    </div>
  );
}

/** Control de cantidad: pasos de 1, acepta decimales escritos. */
export function QuantityStepper({
  value, maximum, unit, onChange,
}: {
  value: number;
  maximum: number;
  unit: string;
  onChange: (value: number) => void;
}) {
  return (
    <div className="stepper">
      <button
        type="button"
        aria-label="Disminuir cantidad"
        onClick={() => onChange(clampQuantity(value - 1, maximum))}
        disabled={value <= 0.01}
      >
        <Minus size={20} />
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
        <Plus size={20} />
      </button>
    </div>
  );
}
