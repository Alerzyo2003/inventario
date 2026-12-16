import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { assertSameOrigin, getSignedInUser } from "@/lib/api/guards";
import { getOperatorSession, OPERATOR_COOKIE, sessionCookieOptions } from "@/lib/kiosk/session";
import { friendlyError } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Payload = { originalMovementId?: string; quantity?: number; notes?: string | null };

export async function POST(request: NextRequest) {
  const account = await getSignedInUser();
  if (!account) {
    return NextResponse.json({ error: "El equipo no tiene sesión abierta." }, { status: 401 });
  }

  const originError = assertSameOrigin(request);
  if (originError) return originError;

  const operator = await getOperatorSession();
  if (!operator) {
    return NextResponse.json({
      error: "Tu sesión se cerró por inactividad. Vuelve a elegir tu usuario.",
      sessionExpired: true,
    }, { status: 440 });
  }

  try {
    const payload = await request.json() as Payload;
    const quantity = Number(payload.quantity);
    const notes = typeof payload.notes === "string" ? payload.notes.trim() : "";

    if (!payload.originalMovementId) {
      return NextResponse.json({ error: "Falta indicar qué retiro estás devolviendo." }, { status: 400 });
    }
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1000000) {
      return NextResponse.json({ error: "La cantidad debe ser mayor que cero y válida." }, { status: 400 });
    }
    if (notes.length > 300) {
      return NextResponse.json({ error: "La observación no puede superar los 300 caracteres." }, { status: 400 });
    }

    const admin = createAdminClient();
    const { data: movementId, error: movementError } = await admin.rpc("register_return_operator", {
      p_account_id: account.id,
      p_operator_id: operator.id,
      p_original_movement_id: payload.originalMovementId,
      p_quantity: quantity,
      p_notes: notes || null,
    });
    if (movementError) throw movementError;

    const response = NextResponse.json({
      success: true,
      movementId,
      message: `Listo, ${operator.name}. Devolución registrada.`,
    });
    response.cookies.set(OPERATOR_COOKIE, "", { ...sessionCookieOptions(), maxAge: 0 });
    return response;
  } catch (error) {
    return NextResponse.json({ error: friendlyError(error, "No se pudo registrar la devolución.") }, { status: 400 });
  }
}
