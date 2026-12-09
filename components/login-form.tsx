"use client";

import { FormEvent, useState } from "react";
import { Activity, Eye, EyeOff, LockKeyhole, Mail } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export function LoginForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError("");

    try {
      const supabase = createClient();
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (signInError) throw signInError;
      // Fuerza una petición HTTP nueva para que proxy.ts y los Server Components
      // lean la cookie de Supabase en el mismo host (localhost o IP de la LAN).
      window.location.assign("/");
      return;
    } catch (err) {
      setError(err instanceof Error ? err.message : "No fue posible iniciar sesión.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-card">
        <div className="brand-mark"><Activity size={25} strokeWidth={2.4} /></div>
        <p className="eyebrow">CLÍNICA DIGNIDAD</p>
        <h1>Control de inventario</h1>
        <p className="login-subtitle">Ingresa con tu cuenta para continuar.</p>
        <form onSubmit={handleSubmit} className="login-form">
          <label htmlFor="email">Correo electrónico</label>
          <div className="input-with-icon">
            <Mail size={18} />
            <input id="email" type="email" autoComplete="username" placeholder="nombre@clinicadignidad.cl" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
          <label htmlFor="password">Contraseña</label>
          <div className="input-with-icon">
            <LockKeyhole size={18} />
            <input id="password" type={showPassword ? "text" : "password"} autoComplete="current-password" placeholder="Ingresa tu contraseña" value={password} onChange={(e) => setPassword(e.target.value)} required />
            <button className="icon-button password-toggle" type="button" aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"} onClick={() => setShowPassword((value) => !value)}>
              {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          </div>
          {error && <p className="form-error">{error}</p>}
          <button className="button button-primary login-submit" type="submit" disabled={loading}>
            {loading ? "Ingresando…" : "Iniciar sesión"}
          </button>
        </form>
        <p className="login-footnote">Acceso exclusivo para el equipo de Clínica Dignidad.</p>
      </section>
    </main>
  );
}
