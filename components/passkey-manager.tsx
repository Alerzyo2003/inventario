"use client";

import { useCallback, useState } from "react";
import { platformAuthenticatorIsAvailable, startRegistration } from "@simplewebauthn/browser";
import { Fingerprint, ShieldCheck, Smartphone } from "lucide-react";
import { friendlyBiometricError, friendlyError } from "@/lib/errors";
import { formatDate } from "@/lib/format";

type CredentialSummary = { id: string; device_name: string; created_at: string; last_used_at: string | null };

export function PasskeyManager({ initialCredentials }: { initialCredentials: CredentialSummary[] }) {
  // El estado inicial viene del servidor; solo se vuelve a consultar
  // después de vincular un teléfono nuevo.
  const [credentials, setCredentials] = useState<CredentialSummary[]>(initialCredentials);
  const [deviceName, setDeviceName] = useState("Mi teléfono");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const loadCredentials = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/webauthn/credentials", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "No se pudieron consultar los dispositivos.");
      setCredentials(data.credentials ?? []);
    } catch (error) {
      setMessage({ type: "error", text: friendlyError(error, "No se pudo consultar la seguridad biométrica.") });
    } finally {
      setLoading(false);
    }
  }, []);

  async function registerDevice() {
    setBusy(true);
    setMessage(null);
    try {
      if (!window.isSecureContext || !window.PublicKeyCredential) {
        throw new Error("Este sitio necesita HTTPS confiable para activar la biometría. Abre el dominio seguro de la clínica.");
      }
      const available = await platformAuthenticatorIsAvailable();
      if (!available) throw new Error("Este teléfono no informa un autenticador biométrico/plataforma disponible. Revisa que tenga bloqueo de pantalla y huella o rostro configurado.");

      const optionsResponse = await fetch("/api/webauthn/register/options", { method: "POST" });
      const optionsData = await optionsResponse.json();
      if (!optionsResponse.ok) throw new Error(optionsData.error ?? "No se pudo iniciar el registro.");

      const attestation = await startRegistration({ optionsJSON: optionsData.options });
      const verifyResponse = await fetch("/api/webauthn/register/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challengeId: optionsData.challengeId, response: attestation, deviceName }),
      });
      const verifyData = await verifyResponse.json();
      if (!verifyResponse.ok || !verifyData.verified) throw new Error(verifyData.error ?? "No se pudo verificar el dispositivo.");

      setMessage({ type: "success", text: verifyData.message ?? "Dispositivo registrado." });
      await loadCredentials();
    } catch (error) {
      setMessage({ type: "error", text: friendlyBiometricError(error, "No se pudo registrar la biometría.") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel biometric-panel">
      <div className="panel-heading">
        <div>
          <div className="panel-icon"><Fingerprint size={18} /></div>
          <h2>Seguridad biométrica</h2>
          <p>Vincula un solo teléfono a tu cuenta. Se solicitará su verificación al confirmar cada retiro.</p>
        </div>
        <span className={`status-pill ${credentials.length ? "normal" : "low"}`}>{loading ? "Consultando…" : credentials.length ? "Activada" : "Pendiente"}</span>
      </div>

      {credentials.length > 0 && (
        <div className="passkey-list">
          {credentials.map((credential) => (
            <div className="passkey-row" key={credential.id}>
              <div className="product-symbol"><Smartphone size={17} /></div>
              <div className="compact-main"><strong>{credential.device_name}</strong><span>Registrado el {formatDate(credential.created_at.slice(0, 10))}</span></div>
              <ShieldCheck size={18} className="passkey-ok" />
            </div>
          ))}
        </div>
      )}

      {credentials.length === 0 ? (
        <div className="passkey-actions">
          <input aria-label="Nombre de este dispositivo" value={deviceName} onChange={(event) => setDeviceName(event.target.value)} maxLength={80} placeholder="Ej. Teléfono de recepción" />
          <button className="button button-secondary" onClick={registerDevice} disabled={busy || loading} type="button">
            <Fingerprint size={17} /> {busy ? "Registrando…" : "Vincular este teléfono"}
          </button>
        </div>
      ) : (
        <div className="users-security-note">
          <ShieldCheck size={17} />
          <span><strong>Ya tienes un teléfono vinculado.</strong> Para cambiarlo, solicita a administración que revoque el dispositivo actual. Después podrás registrar el nuevo teléfono.</span>
        </div>
      )}
      {message && <div className={`inline-message ${message.type}`}>{message.text}</div>}
      <p className="secure-note"><ShieldCheck size={14} /> El teléfono verifica localmente con huella, rostro o PIN seguro. No se envían datos biométricos al servidor; solo se verifica una firma digital.</p>
    </section>
  );
}
