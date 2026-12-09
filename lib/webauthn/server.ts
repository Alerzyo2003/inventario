import { NextResponse, type NextRequest } from "next/server";
import { createClient as createServerSupabaseClient } from "@/lib/supabase/server";

export const RP_NAME = "Inventario Clínica Dignidad";

export function getWebAuthnConfig() {
  const rpID = process.env.WEBAUTHN_RP_ID?.trim().toLowerCase();
  const origin = process.env.WEBAUTHN_ORIGIN?.trim().replace(/\/$/, "");
  if (!rpID || !origin) {
    throw new Error("Configura WEBAUTHN_RP_ID y WEBAUTHN_ORIGIN en .env.local.");
  }
  const url = new URL(origin);
  if (url.protocol !== "https:") {
    throw new Error("WebAuthn para la red local requiere HTTPS con un certificado confiable.");
  }
  if (url.hostname.toLowerCase() !== rpID) {
    throw new Error("WEBAUTHN_RP_ID debe coincidir con el dominio de WEBAUTHN_ORIGIN.");
  }
  return { rpID, origin };
}

export async function getSignedInUser() {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return data.user;
}

export function assertSameOrigin(request: NextRequest, expectedOrigin: string) {
  const requestOrigin = request.headers.get("origin");
  if (requestOrigin !== expectedOrigin) {
    return NextResponse.json({ error: "Origen de solicitud no autorizado." }, { status: 403 });
  }
  return null;
}

export function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}
