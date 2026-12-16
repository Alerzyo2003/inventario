"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Activity, AlertTriangle, Boxes, ClipboardList, Fingerprint, LayoutDashboard, LogOut, Menu, PackageMinus, Users, X } from "lucide-react";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Profile } from "@/lib/types";

export function AppShell({ children, profile, email }: { children: React.ReactNode; profile: Profile; email: string }) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  // El menú va agrupado para que cada pantalla tenga un solo propósito.
  const navigationGroups = [
    {
      label: "DÍA A DÍA",
      items: [
        { href: "/", label: "Retirar", icon: PackageMinus },
        { href: "/inventario", label: "Inventario", icon: Boxes },
        { href: "/alertas", label: "Alertas", icon: AlertTriangle },
      ],
    },
    {
      label: "REVISIÓN",
      items: [
        { href: "/resumen", label: "Resumen", icon: LayoutDashboard },
        { href: "/historial", label: "Historial", icon: ClipboardList },
      ],
    },
    {
      label: "TU CUENTA",
      items: [
        { href: "/seguridad", label: "Seguridad", icon: Fingerprint },
        ...(profile.role === "admin" ? [{ href: "/usuarios", label: "Usuarios", icon: Users }] : []),
      ],
    },
  ];

  const allItems = navigationGroups.flatMap((group) => group.items);
  const pageLabel = pathname === "/"
    ? "Retirar"
    : allItems.find((item) => item.href !== "/" && pathname.startsWith(item.href))?.label ?? "Retirar";

  async function signOut() {
    setSigningOut(true);
    const supabase = createClient();
    await supabase.auth.signOut();
    router.replace("/login");
    router.refresh();
  }

  return (
    <div className="app-frame">
      <aside className={`sidebar ${mobileOpen ? "sidebar-open" : ""}`}>
        <div className="sidebar-brand">
          <div className="brand-mark brand-mark-small"><Activity size={21} strokeWidth={2.4} /></div>
          <div><strong>Clínica Dignidad</strong><span>Control de inventario</span></div>
          <button className="icon-button mobile-close" aria-label="Cerrar menú" onClick={() => setMobileOpen(false)}><X size={20} /></button>
        </div>
        <nav className="side-nav">
          {navigationGroups.map((group) => (
            <div className="nav-group" key={group.label}>
              <div className="sidebar-section-label">{group.label}</div>
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    className={`nav-link ${active ? "nav-link-active" : ""}`}
                  >
                    <Icon size={20} /><span>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-help"><span className="help-dot" />Inventario interno<br /><small>Acceso para personal autorizado</small></div>
          <button className="nav-link logout-link" onClick={signOut} disabled={signingOut}>
            <LogOut size={18} /><span>{signingOut ? "Cerrando…" : "Cerrar sesión"}</span>
          </button>
        </div>
      </aside>

      {mobileOpen && <button className="mobile-backdrop" aria-label="Cerrar menú" onClick={() => setMobileOpen(false)} />}

      <div className="main-column">
        <header className="topbar">
          <button className="icon-button mobile-menu" aria-label="Abrir menú" onClick={() => setMobileOpen(true)}><Menu size={21} /></button>
          <div className="topbar-context"><span>Clínica Dignidad</span><span className="crumb-divider">/</span><strong>{pageLabel}</strong></div>
          <div className="user-chip" title={email}>
            <div className="avatar">{profile.full_name.slice(0, 1).toUpperCase()}</div>
            <div className="user-chip-text"><strong>{profile.full_name}</strong><span>{profile.role === "admin" ? "Administrador" : "Colaborador"}</span></div>
          </div>
        </header>
        <main className="content-area">{children}</main>
        <footer className="app-footer">Clínica Dignidad · Sistema interno de inventario</footer>
      </div>
    </div>
  );
}
