import { NextResponse, type NextRequest } from "next/server";
import { createClient as createServerSupabaseClient } from "@/lib/supabase/server";

/** La cuenta con la que está abierto el equipo (puede ser la cuenta general del notebook). */
export async function getSignedInUser() {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return data.user;
}

/**
 * Rechaza peticiones que vengan de otro sitio (CSRF).
 *
 * Se compara contra el host de la propia petición en vez de una variable
 * de entorno, así funciona igual en localhost, en la red de la clínica y
 * en Vercel, sin configuración que se pueda desincronizar.
 */
export function assertSameOrigin(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin) {
    // Sin cabecera Origin no hay forma de verificar: se rechaza.
    return NextResponse.json({ error: "Origen de solicitud no verificable." }, { status: 403 });
  }

  try {
    if (new URL(origin).host !== request.headers.get("host")) {
      return NextResponse.json({ error: "Origen de solicitud no autorizado." }, { status: 403 });
    }
  } catch {
    return NextResponse.json({ error: "Origen de solicitud no válido." }, { status: 403 });
  }

  return null;
}

/** Comprueba que la cuenta abierta sea de administración. */
export async function requireAdmin() {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return { response: NextResponse.json({ error: "Debes iniciar sesión." }, { status: 401 }) };
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (profile?.role !== "admin") {
    return { response: NextResponse.json({ error: "Solo administración puede hacer esto." }, { status: 403 }) };
  }

  return { user };
}
