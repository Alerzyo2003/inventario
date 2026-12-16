"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, Delete, UserRound } from "lucide-react";
import type { OperatorOption } from "@/lib/types";

const PIN_LENGTH = 4;

/**
 * Puerta de entrada del notebook compartido: primero quién eres, después tu PIN.
 *
 * El PIN se verifica en el servidor; aquí nunca se compara ni se guarda nada.
 */
export function OperatorGate({
  operators,
  onAuthenticated,
}: {
  operators: OperatorOption[];
  onAuthenticated: (operator: { id: string; name: string }) => void;
}) {
  const [selected, setSelected] = useState<OperatorOption | null>(null);
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const submittingRef = useRef(false);

  async function submit(code: string) {
    if (!selected || submittingRef.current) return;
    submittingRef.current = true;
    setChecking(true);
    setError("");

    try {
      const response = await fetch("/api/kiosk/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operatorId: selected.id, pin: code }),
      });
      const data = await response.json();

      if (!response.ok) {
        setPin("");
        setError(data.error ?? "No se pudo verificar el PIN.");
        return;
      }

      onAuthenticated(data.operator);
    } catch {
      setPin("");
      setError("No hay conexión con el servidor. Revisa la red.");
    } finally {
      submittingRef.current = false;
      setChecking(false);
    }
  }

  function press(digit: string) {
    if (checking) return;
    setError("");
    setPin((current) => {
      if (current.length >= PIN_LENGTH) return current;
      const next = current + digit;
      if (next.length === PIN_LENGTH) void submit(next);
      return next;
    });
  }

  function back() {
    setSelected(null);
    setPin("");
    setError("");
  }

  // El teclado físico también sirve: es más rápido que tocar la pantalla.
  useEffect(() => {
    if (!selected) return;

    function onKeyDown(event: KeyboardEvent) {
      if (event.key >= "0" && event.key <= "9") {
        event.preventDefault();
        press(event.key);
      } else if (event.key === "Backspace") {
        event.preventDefault();
        setPin((current) => current.slice(0, -1));
      } else if (event.key === "Escape") {
        event.preventDefault();
        back();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  if (!selected) {
    return (
      <div className="gate">
        <div className="gate-header">
          <h1>¿Quién retira?</h1>
          <p>Toca tu nombre para comenzar.</p>
        </div>

        {operators.length ? (
          <div className="operator-grid">
            {operators.map((operator) => (
              <button
                type="button"
                key={operator.id}
                className="operator-card"
                onClick={() => { setSelected(operator); setPin(""); setError(""); }}
              >
                <span className="operator-initials">{initials(operator.full_name)}</span>
                <strong>{operator.full_name}</strong>
                <small>{operator.role_label}</small>
              </button>
            ))}
          </div>
        ) : (
          <div className="focus-placeholder">
            <UserRound size={34} />
            <strong>Todavía no hay personas registradas</strong>
            <span>Administración debe crearlas en Inventario → Operadores.</span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="gate">
      <div className="gate-header">
        <button type="button" className="gate-back" onClick={back}>
          <ArrowLeft size={17} /> Cambiar de persona
        </button>
        <h1>Hola, {selected.full_name.split(" ")[0]}</h1>
        <p>Escribe tu PIN de {PIN_LENGTH} dígitos.</p>
      </div>

      <div className="pin-dots" aria-live="polite" aria-label={`${pin.length} de ${PIN_LENGTH} dígitos`}>
        {Array.from({ length: PIN_LENGTH }, (_, index) => (
          <span key={index} className={index < pin.length ? "filled" : ""} />
        ))}
      </div>

      {error && (
        <p className="pin-error" role="alert">
          <AlertTriangle size={16} /> {error}
        </p>
      )}

      <div className="pin-pad">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((digit) => (
          <button type="button" key={digit} onClick={() => press(digit)} disabled={checking}>
            {digit}
          </button>
        ))}
        <span />
        <button type="button" onClick={() => press("0")} disabled={checking}>0</button>
        <button
          type="button"
          className="pin-delete"
          onClick={() => setPin((current) => current.slice(0, -1))}
          disabled={checking || pin.length === 0}
          aria-label="Borrar último dígito"
        >
          <Delete size={22} />
        </button>
      </div>

      {checking && <p className="pin-checking">Verificando…</p>}
    </div>
  );
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  const first = parts[0]?.[0] ?? "";
  const second = parts.length > 1 ? parts[1][0] : "";
  return (first + second).toUpperCase();
}
