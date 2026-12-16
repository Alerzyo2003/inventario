import { createClient } from "@/lib/supabase/server";
import { PasskeyManager } from "@/components/passkey-manager";
import { listUserCredentials } from "@/lib/admin/users";

export const dynamic = "force-dynamic";

export default async function SecurityPage() {
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const userId = typeof claimsData?.claims?.sub === "string" ? claimsData.claims.sub : "";
  const credentials = userId ? await listUserCredentials(userId) : [];

  return (
    <div className="page-stack">
      <section className="page-heading">
        <p className="eyebrow">TU CUENTA</p>
        <h1>Seguridad</h1>
        <p>El teléfono vinculado es el que autoriza tus retiros y devoluciones.</p>
      </section>
      <PasskeyManager initialCredentials={credentials} />
    </div>
  );
}
