import { NextResponse, type NextRequest } from "next/server";
import type { AuthenticationResponseJSON } from "@simplewebauthn/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { assertSameOrigin, getSignedInUser, getWebAuthnConfig } from "@/lib/webauthn/server";
import { claimChallengeAndVerify } from "@/lib/webauthn/verify";
import { friendlyError } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Payload = {
  challengeId?: string;
  authenticationResponse?: AuthenticationResponseJSON;
  originalMovementId?: string;
  quantity?: number;
  notes?: string | null;
};

export async function POST(request: NextRequest) {
  const user = await getSignedInUser();
  if (!user) return NextResponse.json({ error: "Tu sesión expiró. Vuelve a iniciar sesión." }, { status: 401 });

  try {
    const { origin } = getWebAuthnConfig();
    const originError = assertSameOrigin(request, origin);
    if (originError) return originError;

    const payload = await request.json() as Payload;
    const quantity = Number(payload.quantity);
    const notes = typeof payload.notes === "string" ? payload.notes.trim() : "";

    if (!payload.challengeId || !payload.authenticationResponse?.id || !payload.originalMovementId) {
      return NextResponse.json({ error: "Faltan datos para procesar la devolución." }, { status: 400 });
    }
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1000000) {
      return NextResponse.json({ error: "La cantidad debe ser mayor que cero y válida." }, { status: 400 });
    }
    if (notes.length > 300) {
      return NextResponse.json({ error: "La observación no puede superar los 300 caracteres." }, { status: 400 });
    }

    const verification = await claimChallengeAndVerify({
      userId: user.id,
      purpose: "return",
      challengeId: payload.challengeId,
      authenticationResponse: payload.authenticationResponse,
    });
    if (!verification.ok) {
      return NextResponse.json({ error: verification.error }, { status: verification.status });
    }

    const admin = createAdminClient();
    const { data: movementId, error: movementError } = await admin.rpc("register_stock_return_biometric", {
      p_user_id: user.id,
      p_credential_id: verification.credentialRowId,
      p_original_movement_id: payload.originalMovementId,
      p_quantity: quantity,
      p_notes: notes || null,
    });
    if (movementError) throw movementError;

    return NextResponse.json({
      success: true,
      movementId,
      message: "Devolución registrada y stock actualizado.",
    });
  } catch (error) {
    return NextResponse.json({ error: friendlyError(error, "No se pudo registrar la devolución.") }, { status: 400 });
  }
}
