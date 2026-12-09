"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Eye, EyeOff, Fingerprint, LoaderCircle, Mail, Plus, ShieldCheck, Smartphone, Trash2, UserPlus, Users } from "lucide-react";

type ManagedUser = {
  id: string;
  email: string;
  full_name: string;
  role: "admin" | "worker";
  created_at: string;
  email_confirmed: boolean;
  biometric_credential: {
    id: string;
    device_name: string;
    created_at: string;
    last_used_at: string | null;
  } | null;
};

function formatDate(value: string) {
  return new Intl.DateTimeFormat("es-CL", { dateStyle: "medium" }).format(new Date(value));
}

export function UsersClient() {
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/users", { cache: "no-store" });
      const result = await response.json() as { users?: ManagedUser[]; error?: string };
      if (!response.ok) throw new Error(result.error ?? "No se pudieron cargar las cuentas.");
      setUsers(result.users ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron cargar las cuentas.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadUsers(); }, [loadUsers]);

  async function revokeBiometric(user: ManagedUser) {
    const credential = user.biometric_credential;
    if (!credential) return;
    const confirmed = window.confirm(
      `¿Quitar el teléfono "${credential.device_name}" de ${user.full_name}? El teléfono anterior dejará de autorizar retiros y la persona podrá vincular uno nuevo.`,
    );
    if (!confirmed) return;

    setRevokingId(credential.id);
    setError("");
    setSuccess("");
    try {
      const response = await fetch("/api/admin/webauthn/credentials", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ credentialId: credential.id }),
      });
      const result = await response.json() as { error?: string; message?: string };
      if (!response.ok) throw new Error(result.error ?? "No se pudo quitar el dispositivo.");
      setSuccess(`Se quitó el teléfono biométrico de ${user.full_name}. Ya puede registrar otro.`);
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo quitar el dispositivo biométrico.");
    } finally {
      setRevokingId(null);
    }
  }

  async function createUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreating(true);
    setError("");
    setSuccess("");

    try {
      const response = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ full_name: fullName, email, password }),
      });
      const result = await response.json() as { error?: string; message?: string };
      if (!response.ok) throw new Error(result.error ?? "No se pudo crear la cuenta.");

      setSuccess(`${fullName.trim()} ya puede ingresar desde su teléfono con el correo y la contraseña asignada.`);
      setFullName("");
      setEmail("");
      setPassword("");
      setShowPassword(false);
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo crear la cuenta.");
    } finally {
      setCreating(false);
    }
  }

  const admins = users.filter((user) => user.role === "admin").length;
  const workers = users.filter((user) => user.role === "worker").length;

  return (
    <div className="page-stack">
      <section className="page-heading">
        <p className="eyebrow">ADMINISTRACIÓN</p>
        <h1>Usuarios y accesos</h1>
        <p>Crea una cuenta individual para cada persona que registra retiros de insumos.</p>
      </section>

      <section className="user-summary-grid">
        <article className="user-summary-card"><div className="user-summary-icon"><Users size={19} /></div><span>Usuarios registrados</span><strong>{users.length}</strong></article>
        <article className="user-summary-card"><div className="user-summary-icon worker"><UserPlus size={19} /></div><span>Trabajadores</span><strong>{workers}</strong></article>
        <article className="user-summary-card"><div className="user-summary-icon admin"><ShieldCheck size={19} /></div><span>Administradores</span><strong>{admins}</strong></article>
      </section>

      <section className="panel users-create-panel">
        <div className="panel-heading">
          <div><div className="panel-icon"><UserPlus size={18} /></div><h2>Crear cuenta de trabajador</h2><p>La persona usará estos datos para entrar desde su celular.</p></div>
        </div>
        <form onSubmit={createUser} className="form-grid users-form">
          <div className="form-field">
            <label htmlFor="user-full-name">Nombre completo</label>
            <input id="user-full-name" value={fullName} onChange={(event) => setFullName(event.target.value)} placeholder="Ej. Camila González" minLength={2} maxLength={100} autoComplete="name" required />
          </div>
          <div className="form-field">
            <label htmlFor="user-email">Correo electrónico</label>
            <div className="users-input-icon"><Mail size={16} /><input id="user-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="nombre@correo.cl" autoComplete="email" required /></div>
          </div>
          <div className="form-field form-field-wide">
            <label htmlFor="user-password">Contraseña inicial</label>
            <div className="users-password-field"><input id="user-password" type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Mínimo 8 caracteres" minLength={8} maxLength={72} autoComplete="new-password" required /><button type="button" className="icon-button" aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"} onClick={() => setShowPassword((value) => !value)}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></div>
            <span className="field-hint">Entrega esta contraseña directamente al trabajador. No se envía por correo.</span>
          </div>
          {error && <div className="inline-message error form-field-wide"><AlertCircle size={17} />{error}</div>}
          {success && <div className="inline-message success form-field-wide"><CheckCircle2 size={17} />{success}</div>}
          <div className="form-actions"><button className="button button-primary" type="submit" disabled={creating}><Plus size={17} />{creating ? "Creando cuenta…" : "Crear usuario"}</button></div>
        </form>
      </section>

      <section className="panel users-list-panel">
        <div className="panel-heading">
          <div><div className="panel-icon"><Users size={18} /></div><h2>Personal con acceso</h2><p>Cuentas que pueden ingresar al inventario.</p></div>
          <button className="button button-secondary users-refresh" type="button" onClick={() => void loadUsers()} disabled={loading}><LoaderCircle size={15} className={loading ? "spin" : ""} />Actualizar</button>
        </div>
        {loading ? <div className="users-loading">Cargando usuarios…</div> : users.length ? (
          <div className="users-list">
            {users.map((user) => (
              <article className="user-row" key={user.id}>
                <div className="user-row-avatar">{user.full_name.slice(0, 1).toUpperCase()}</div>
                <div className="user-row-main"><strong>{user.full_name}</strong><span>{user.email}</span></div>
                <span className={`user-role-pill ${user.role}`}>{user.role === "admin" ? "Administrador" : "Trabajador"}</span>
                <span className="user-created-date">Desde {formatDate(user.created_at)}</span>
                <div className="user-biometric-row">
                  {user.biometric_credential ? (
                    <>
                      <div className="user-biometric-info">
                        <Fingerprint size={15} />
                        <span><strong>{user.biometric_credential.device_name}</strong><small>Vinculado el {formatDate(user.biometric_credential.created_at)}</small></span>
                        <span className="user-biometric-status">Biometría activa</span>
                      </div>
                      <button
                        className="button button-secondary user-biometric-revoke"
                        type="button"
                        onClick={() => void revokeBiometric(user)}
                        disabled={revokingId === user.biometric_credential.id}
                      >
                        {revokingId === user.biometric_credential.id ? <LoaderCircle size={14} className="spin" /> : <Trash2 size={14} />}
                        {revokingId === user.biometric_credential.id ? "Quitando…" : "Quitar teléfono"}
                      </button>
                    </>
                  ) : (
                    <div className="user-biometric-info user-biometric-empty">
                      <Smartphone size={15} />
                      <span><strong>Sin teléfono vinculado</strong><small>Puede registrar un dispositivo.</small></span>
                    </div>
                  )}
                </div>
              </article>
            ))}
          </div>
        ) : <div className="empty-state"><div className="empty-icon"><Users size={21} /></div><strong>No hay usuarios todavía</strong><span>Crea la primera cuenta para tu equipo.</span></div>}
      </section>

      <aside className="users-security-note"><ShieldCheck size={17} /><span><strong>Acceso individual.</strong> Cada retiro queda asociado a la cuenta que inició sesión. No compartan usuarios ni contraseñas.</span></aside>
    </div>
  );
}
