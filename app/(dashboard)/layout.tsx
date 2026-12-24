import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { createClient } from "@/lib/supabase/server";
import type { InventoryType, Profile } from "@/lib/types";

export default async function DashboardLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const claims = claimsData?.claims;
  if (!claims?.sub) redirect("/login");

  const { data: profileData } = await supabase
    .from("profiles")
    .select("id, full_name, role, allowed_inventory_types")
    .eq("id", claims.sub)
    .maybeSingle();

  if (!profileData) {
    return (
      <main className="setup-error-page">
        <section className="setup-error-card">
          <h1>Tu cuenta aún no está configurada</h1>
          <p>Solicita a administración que revise tu perfil de acceso en Supabase.</p>
        </section>
      </main>
    );
  }

  const profile = profileData as Profile;

  // Admin siempre ve ambos inventarios; otros usuarios ven solo los que tienen asignados.
  const allowedTypes: InventoryType[] =
    profile.role === "admin"
      ? ["clinico", "aseo"]
      : (profile.allowed_inventory_types ?? ["clinico"]);

  return (
    <AppShell
      profile={profile}
      email={typeof claims.email === "string" ? claims.email : ""}
      allowedInventoryTypes={allowedTypes}
    >
      {children}
    </AppShell>
  );
}
