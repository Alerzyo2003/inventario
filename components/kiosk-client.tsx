"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { OperatorGate } from "@/components/operator-gate";
import { WithdrawalClient } from "@/components/withdrawal-client";
import { createClient } from "@/lib/supabase/client";
import { SESSION_IDLE_MS } from "@/lib/kiosk/constants";
import type { OperatorOption, Product, ReturnableWithdrawal } from "@/lib/types";

type Operator = { id: string; name: string };

/**
 * Orquesta el notebook compartido: identificar → retirar → volver al inicio.
 *
 * Nadie queda operando bajo el nombre del anterior, porque la sesión se
 * cierra al confirmar un movimiento y también sola por inactividad.
 */
export function KioskClient({
  operators,
  products,
}: {
  operators: OperatorOption[];
  products: Product[];
}) {
  const router = useRouter();
  const [operator, setOperator] = useState<Operator | null>(null);
  const [returnables, setReturnables] = useState<ReturnableWithdrawal[]>([]);
  const [confirmation, setConfirmation] = useState("");
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const endSession = useCallback(async (message?: string) => {
    setOperator(null);
    setReturnables([]);
    if (message) setConfirmation(message);
    try {
      await fetch("/api/kiosk/logout", { method: "POST", headers: { "Content-Type": "application/json" } });
    } catch {
      // Si la red falla, la cookie expira sola por tiempo.
    }
    router.refresh();
  }, [router]);

  async function startSession(next: Operator) {
    setConfirmation("");
    setOperator(next);

    // Lo que esta persona retiró y aún no devuelve.
    const supabase = createClient();
    const { data } = await supabase.rpc("get_operator_returnables", { p_operator_id: next.id });
    setReturnables((data ?? []) as ReturnableWithdrawal[]);
  }

  // Si alguien se va del notebook sin confirmar, la sesión no queda abierta.
  useEffect(() => {
    if (!operator) return;

    function resetTimer() {
      if (idleTimer.current) clearTimeout(idleTimer.current);
      idleTimer.current = setTimeout(() => {
        void endSession("La sesión se cerró por inactividad.");
      }, SESSION_IDLE_MS);
    }

    const events: (keyof WindowEventMap)[] = ["pointerdown", "keydown", "wheel"];
    events.forEach((event) => window.addEventListener(event, resetTimer));
    resetTimer();

    return () => {
      events.forEach((event) => window.removeEventListener(event, resetTimer));
      if (idleTimer.current) clearTimeout(idleTimer.current);
    };
  }, [operator, endSession]);

  if (!operator) {
    return (
      <div className="focus-stack">
        {confirmation && (
          <div className="kiosk-confirmation" role="status">
            <CheckCircle2 size={20} />
            {confirmation}
          </div>
        )}
        <OperatorGate operators={operators} onAuthenticated={startSession} />
      </div>
    );
  }

  return (
    <WithdrawalClient
      operator={operator}
      products={products}
      returnableWithdrawals={returnables}
      onFinished={(message) => void endSession(message)}
      onExit={() => void endSession()}
    />
  );
}
