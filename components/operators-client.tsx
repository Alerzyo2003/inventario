"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle, CheckCircle2, Eye, EyeOff, KeyRound, LockOpen, UserPlus, Users, X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { friendlyError } from "@/lib/errors";
import { formatDateTime } from "@/lib/format";
import type { OperatorAdmin } from "@/lib/types";

const ROLE_SUGGESTIONS = ["Asistente", "Odontólogo/a", "Recepción", "Administración", "Esterilización"];

export function OperatorsClient({ operators }: { operators: OperatorAdmin[] }) {
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [pinTarget, setPinTarget] = useState<OperatorAdmin | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const [form, setForm] = useState({ full_name: "", role_label: "Asistente", pin: "" });
  const [newPin, setNewPin] = useState("");

  async function run(action: () => Promise<void>, successText: string) {
    setBusy(true);
    setFeedback(null);
    try {
      await action();
      setFeedback({ type: "success", text: successText });
      setCreating(false);
      setPinTarget(null);
      setForm({ full_name: "", role_label: "Asistente", pin: "" });
      setNewPin("");
      router.refresh();
    } catch (error) {
      setFeedback({ type: "error", text: friendlyError(error, "No se pudo completar la operación.") });
    } finally {
      setBusy(false);
    }
  }

  async function createOperator(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await run(async () => {
      const supabase = createClient();
      const { error } = await supabase.rpc("create_operator", {
        p_full_name: form.full_name.trim(),
        p_role_label: form.role_label.trim(),
        p_pin: form.pin,
      });
      if (error) throw error;
    }, `${form.full_name.trim()} ya puede retirar insumos con su PIN.`);
  }

  async function changePin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!pinTarget) return;
    const target = pinTarget;
    await run(async () => {
      const supabase = createClient();
      const { error } = await supabase.rpc("set_operator_pin", {
        p_operator_id: target.id,
        p_pin: newPin,
      });
      if (error) throw error;
    }, `PIN de ${target.full_name} actualizado. Avísale cuál quedó.`);
  }

  async function toggleActive(operator: OperatorAdmin) {
    await run(async () => {
      const supabase = createClient();
      const { error } = await supabase
        .from("operators")
        .update({ is_active: !operator.is_active })
        .eq("id", operator.id);
      if (error) throw error;
    }, operator.is_active
      ? `${operator.full_name} ya no puede retirar insumos.`
      : `${operator.full_name} vuelve a poder retirar insumos.`);
  }

  async function unlock(operator: OperatorAdmin) {
    await run(async () => {
      const supabase = createClient();
      const { error } = await supabase
        .from("operators")
        .update({ failed_attempts: 0, locked_until: null })
        .eq("id", operator.id);
      if (error) throw error;
    }, `${operator.full_name} puede volver a intentar su PIN.`);
  }

  function isLocked(operator: OperatorAdmin) {
    return Boolean(operator.locked_until && new Date(operator.locked_until) > new Date());
  }

  return (
    <div className="page-stack">
      <section className="page-heading heading-with-action">
        <div>
          <p className="eyebrow">QUIÉNES RETIRAN</p>
          <h1>Operadores</h1>
          <p>Las personas que aparecen en el notebook para registrar retiros.</p>
        </div>
        <button className="button button-primary" onClick={() => { setCreating(true); setFeedback(null); }}>
          <UserPlus size={17} /> Agregar persona
        </button>
      </section>

      {feedback && (
        <div className={`inline-message page-feedback ${feedback.type}`}>
          <span>{feedback.type === "success" ? <CheckCircle2 size={17} /> : <AlertTriangle size={17} />}</span>
          {feedback.text}
          <button className="icon-button message-close" onClick={() => setFeedback(null)} aria-label="Cerrar">
            <X size={16} />
          </button>
        </div>
      )}

      {creating && (
        <section className="panel form-panel">
          <div className="panel-heading">
            <div>
              <div className="panel-icon"><UserPlus size={18} /></div>
              <h2>Agregar persona</h2>
              <p>Aparecerá en la pantalla del notebook. El PIN se guarda cifrado.</p>
            </div>
            <button className="icon-button" onClick={() => setCreating(false)} aria-label="Cerrar">
              <X size={19} />
            </button>
          </div>
          <form onSubmit={createOperator} className="form-grid">
            <div className="form-field form-field-wide">
              <label htmlFor="op-name">Nombre y apellido</label>
              <input
                id="op-name" required maxLength={120} autoFocus placeholder="Ej. Génesis Soto"
                value={form.full_name}
                onChange={(event) => setForm({ ...form, full_name: event.target.value })}
              />
            </div>
            <div className="form-field">
              <label htmlFor="op-role">Cargo</label>
              <input
                id="op-role" list="cargos" maxLength={60} required
                value={form.role_label}
                onChange={(event) => setForm({ ...form, role_label: event.target.value })}
              />
              <datalist id="cargos">
                {ROLE_SUGGESTIONS.map((role) => <option key={role} value={role} />)}
              </datalist>
            </div>
            <div className="form-field">
              <label htmlFor="op-pin">PIN de 4 dígitos</label>
              <input
                id="op-pin" required inputMode="numeric" pattern="[0-9]{4,8}" maxLength={8}
                placeholder="Ej. 2847"
                value={form.pin}
                onChange={(event) => setForm({ ...form, pin: event.target.value.replace(/\D/g, "") })}
              />
            </div>
            <div className="form-field form-field-wide">
              <p className="field-hint">
                Evita fechas de nacimiento y combinaciones como 1234 o 0000: el sistema las rechaza.
                Entrégaselo en persona, no por escrito.
              </p>
            </div>
            <div className="form-actions">
              <button type="button" className="button button-secondary" onClick={() => setCreating(false)}>Cancelar</button>
              <button type="submit" className="button button-primary" disabled={busy}>
                {busy ? "Guardando…" : "Agregar"}
              </button>
            </div>
          </form>
        </section>
      )}

      {pinTarget && (
        <section className="panel form-panel">
          <div className="panel-heading">
            <div>
              <div className="panel-icon"><KeyRound size={18} /></div>
              <h2>Cambiar PIN de {pinTarget.full_name}</h2>
              <p>El PIN anterior deja de servir de inmediato.</p>
            </div>
            <button className="icon-button" onClick={() => setPinTarget(null)} aria-label="Cerrar">
              <X size={19} />
            </button>
          </div>
          <form onSubmit={changePin} className="form-grid">
            <div className="form-field">
              <label htmlFor="new-pin">Nuevo PIN</label>
              <input
                id="new-pin" required inputMode="numeric" pattern="[0-9]{4,8}" maxLength={8} autoFocus
                value={newPin}
                onChange={(event) => setNewPin(event.target.value.replace(/\D/g, ""))}
              />
            </div>
            <div className="form-actions">
              <button type="button" className="button button-secondary" onClick={() => setPinTarget(null)}>Cancelar</button>
              <button type="submit" className="button button-primary" disabled={busy}>
                {busy ? "Guardando…" : "Cambiar PIN"}
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="panel">
        <div className="list-toolbar">
          <div>
            <h2>Personas registradas</h2>
            <p>{operators.filter((operator) => operator.is_active).length} activas de {operators.length}</p>
          </div>
        </div>

        {operators.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Persona</th><th>Cargo</th><th>Último retiro</th><th>Estado</th><th className="actions-column">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {operators.map((operator) => (
                  <tr key={operator.id} className={operator.is_active ? "" : "row-inactive"}>
                    <td data-label="Persona"><strong>{operator.full_name}</strong></td>
                    <td data-label="Cargo">{operator.role_label}</td>
                    <td data-label="Último retiro" className="date-cell">
                      {operator.last_used_at ? formatDateTime(operator.last_used_at) : "Nunca"}
                    </td>
                    <td data-label="Estado">
                      {!operator.is_active
                        ? <span className="status-pill inactive">Inactiva</span>
                        : isLocked(operator)
                          ? <span className="status-pill low"><AlertTriangle size={13} /> PIN bloqueado</span>
                          : <span className="status-pill normal"><CheckCircle2 size={13} /> Activa</span>}
                    </td>
                    <td data-label="Acciones" className="actions-column">
                      <div className="row-actions">
                        <button
                          className="icon-button" title="Cambiar PIN"
                          aria-label={`Cambiar PIN de ${operator.full_name}`}
                          onClick={() => { setPinTarget(operator); setNewPin(""); setFeedback(null); }}
                        >
                          <KeyRound size={16} />
                        </button>
                        {isLocked(operator) && (
                          <button
                            className="icon-button" title="Desbloquear"
                            aria-label={`Desbloquear a ${operator.full_name}`}
                            onClick={() => void unlock(operator)}
                            disabled={busy}
                          >
                            <LockOpen size={16} />
                          </button>
                        )}
                        <button
                          className="icon-button"
                          title={operator.is_active ? "Desactivar" : "Reactivar"}
                          aria-label={`${operator.is_active ? "Desactivar" : "Reactivar"} a ${operator.full_name}`}
                          onClick={() => void toggleActive(operator)}
                          disabled={busy}
                        >
                          {operator.is_active ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state">
            <div className="empty-icon"><Users size={21} /></div>
            <strong>Todavía no hay nadie registrado</strong>
            <span>Hasta que agregues personas, el notebook no permite registrar retiros.</span>
          </div>
        )}
      </section>
    </div>
  );
}
