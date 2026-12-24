"use client";

import { FormEvent, useCallback, useState } from "react";
import { Activity, AlertCircle, CheckCircle2, Eye, EyeOff, LoaderCircle, Mail, Plus, ShieldCheck, Sparkles, UserPlus, Users } from "lucide-react";
import type { ManagedUser } from "@/lib/admin/users";
import type { InventoryType } from "@/lib/types";

function formatDate(value: string) {
  return new Intl.DateTimeFormat("es-CL", { dateStyle: "medium" }).format(new Date(value));
}

export function UsersClient({ initialUsers }: { initialUsers: ManagedUser[] }) {
  // La primera carga llega renderizada desde el servidor: ya no hay
  // una consulta extra del navegador al montar el componente.
  const [users, setUsers] = useState<ManagedUser[]>(initialUsers);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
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

  async function toggleInventoryAccess(user: ManagedUser, type: InventoryType) {
    const current = user.allowed_inventory_types;
    const has = current.includes(type);
    const next = has ? current.filter((t) => t !== type) : [...current, type];
    if (next.length === 0) return; // must keep at least one

    // Optimistic update
    setUsers((prev) =>
      prev.map((u) => (u.id === user.id ? { ...u, allowed_inventory_types: next } : u)),
    );

    try {
      const response = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_id: user.id, allowed_inventory_types: next }),
      });
      if (!response.ok) {
        const result = await response.json() as { error?: string };
        throw new Error(result.error ?? "Error al actualizar acceso.");
      }
    } catch (err) {
      // Revert on failure
      setUsers((prev) =>
        prev.map((u) => (u.id === user.id ? { ...u, allowed_inventory_types: current } : u)),
      );
      setError(err instanceof Error ? err.message : "Error al actualizar acceso.");
    }
  }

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
                {user.role === "worker" && (
                  <div className="user-access-toggles">
                    <button
                      type="button"
                      className={`access-toggle-btn ${user.allowed_inventory_types.includes("clinico") ? "active" : ""}`}
                      onClick={() => void toggleInventoryAccess(user, "clinico")}
                      title="Acceso a inventario clínico"
                    >
                      <Activity size={13} /> Clínico
                    </button>
                    <button
                      type="button"
                      className={`access-toggle-btn ${user.allowed_inventory_types.includes("aseo") ? "active" : ""}`}
                      onClick={() => void toggleInventoryAccess(user, "aseo")}
                      title="Acceso a inventario de aseo"
                    >
                      <Sparkles size={13} /> Aseo
                    </button>
                  </div>
                )}
                <span className="user-created-date">Desde {formatDate(user.created_at)}</span>
              </article>
            ))}
          </div>
        ) : <div className="empty-state"><div className="empty-icon"><Users size={21} /></div><strong>No hay usuarios todavía</strong><span>Crea la primera cuenta para tu equipo.</span></div>}
      </section>

      <aside className="users-security-note"><ShieldCheck size={17} /><span><strong>Acceso individual.</strong> Cada retiro queda asociado a la cuenta que inició sesión. No compartan usuarios ni contraseñas.</span></aside>
    </div>
  );
}
