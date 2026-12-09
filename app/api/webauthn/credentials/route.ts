import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { errorMessage, getSignedInUser } from "@/lib/webauthn/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getSignedInUser();
  if (!user) return NextResponse.json({ error: "Debes iniciar sesión." }, { status: 401 });

  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("webauthn_credentials")
      .select("id, device_name, created_at, last_used_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });
    if (error) throw error;
    return NextResponse.json({ credentials: data ?? [] });
  } catch (error) {
    return NextResponse.json({ error: errorMessage(error, "No se pudieron consultar los dispositivos registrados.") }, { status: 500 });
  }
}
