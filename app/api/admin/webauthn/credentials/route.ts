import { NextResponse } from "next/server";
import { createClient as createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function verifyAdmin() {
  const supabase = await createServerSupabaseClient();
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) {
    return { response: NextResponse.json({ error: "Debes iniciar sesión." }, { status: 401 }) };
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError || profile?.role !== "admin") {
    return { response: NextResponse.json({ error: "No tienes permisos para administrar biometrías." }, { status: 403 }) };
  }

  return { user };
}

export async function DELETE(request: Request) {
  const authorization = await verifyAdmin();
  if ("response" in authorization) return authorization.response;

  let payload: { credentialId?: unknown };
  try {
    payload = await request.json() as { credentialId?: unknown };
  } catch {
    return NextResponse.json({ error: "La solicitud no contiene datos válidos." }, { status: 400 });
  }

  const credentialId = typeof payload.credentialId === "string" ? payload.credentialId : "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(credentialId)) {
    return NextResponse.json({ error: "Identificador de dispositivo inválido." }, { status: 400 });
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin.rpc("revoke_webauthn_credential", {
      p_credential_id: credentialId,
      p_admin_user_id: authorization.user.id,
    });
    if (error) throw error;

    const result = data as { revoked?: boolean; device_name?: string } | null;
    if (!result?.revoked) {
      return NextResponse.json({ error: "El dispositivo ya no estaba vinculado a esa cuenta." }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      message: `Se revocó el teléfono ${result.device_name ?? "registrado"}. El trabajador ya puede vincular otro dispositivo.`,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo revocar el dispositivo biométrico.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
