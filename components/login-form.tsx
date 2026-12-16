"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { Activity, Eye, EyeOff, LockKeyhole, Mail } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { friendlyError } from "@/lib/errors";

/** Solo se acepta una ruta interna, para que `?next=` no sirva de redirección abierta. */
function safeNextPath() {
  if (typeof window === "undefined") return "/";
  const next = new URLSearchParams(window.location.search).get("next");
  if (!next || !next.startsWith("/") || next.startsWith("//")) return "/";
  return next;
}

export function LoginForm() {
  const router = useRouter();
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
      // `refresh()` vuelve a renderizar los Server Components ya con la cookie
      // de Supabase, y devuelve a la página que la persona intentaba abrir.
      router.replace(safeNextPath());
      router.refresh();
      return;
    } catch (err) {
      setError(friendlyError(err, "No fue posible iniciar sesión. Revisa tu correo y contraseña."));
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
