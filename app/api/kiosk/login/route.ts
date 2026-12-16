import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { assertSameOrigin, getSignedInUser } from "@/lib/api/guards";
import { createSessionToken, OPERATOR_COOKIE, sessionCookieOptions } from "@/lib/kiosk/session";
import { friendlyError } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Identifica a la persona que va a retirar. El PIN se verifica en el servidor. */
export async function POST(request: NextRequest) {
  const account = await getSignedInUser();
  if (!account) {
    return NextResponse.json({ error: "El equipo no tiene sesión abierta." }, { status: 401 });
  }

  const originError = assertSameOrigin(request);
  if (originError) return originError;

  try {
    const body = await request.json() as { operatorId?: unknown; pin?: unknown };
    const operatorId = typeof body.operatorId === "string" ? body.operatorId : "";
    const pin = typeof body.pin === "string" ? body.pin : "";

    if (!operatorId || !/^[0-9]{4,8}$/.test(pin)) {
      return NextResponse.json({ error: "Escribe tu PIN." }, { status: 400 });
    }

    const admin = createAdminClient();
    const { data, error } = await admin.rpc("verify_operator_pin", {
      p_operator_id: operatorId,
      p_pin: pin,
    });
    if (error) throw error;

    const result = Array.isArray(data) ? data[0] : data;

    if (!result?.ok) {
      if (result?.locked_seconds > 0) {
        const minutes = Math.ceil(result.locked_seconds / 60);
        return NextResponse.json({
          error: `Demasiados intentos. Vuelve a probar en ${minutes} ${minutes === 1 ? "minuto" : "minutos"}.`,
        }, { status: 429 });
      }
      // Mismo mensaje exista o no el operador: no se confirma quién está registrado.
      return NextResponse.json({ error: "PIN incorrecto." }, { status: 401 });
    }

    const response = NextResponse.json({
      operator: { id: operatorId, name: result.full_name },
    });
    response.cookies.set(OPERATOR_COOKIE, createSessionToken(operatorId, result.full_name), sessionCookieOptions());
    return response;
  } catch (error) {
    return NextResponse.json({ error: friendlyError(error, "No se pudo verificar el PIN.") }, { status: 500 });
  }
}
