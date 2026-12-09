import { NextResponse, type NextRequest } from "next/server";
import { verifyAuthenticationResponse, type AuthenticationResponseJSON } from "@simplewebauthn/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { assertSameOrigin, errorMessage, getSignedInUser, getWebAuthnConfig } from "@/lib/webauthn/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Payload = {
  challengeId?: string;
  authenticationResponse?: AuthenticationResponseJSON;
  productId?: string;
  quantity?: number;
  notes?: string | null;
};

export async function POST(request: NextRequest) {
  const user = await getSignedInUser();
  if (!user) return NextResponse.json({ error: "Tu sesión expiró. Vuelve a iniciar sesión." }, { status: 401 });

  try {
    const { rpID, origin } = getWebAuthnConfig();
    const originError = assertSameOrigin(request, origin);
    if (originError) return originError;

    const payload = await request.json() as Payload;
    const quantity = Number(payload.quantity);
    const notes = typeof payload.notes === "string" ? payload.notes.trim() : "";
    if (!payload.challengeId || !payload.authenticationResponse?.id || !payload.productId) {
      return NextResponse.json({ error: "Faltan datos para procesar el retiro." }, { status: 400 });
    }
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1000000) {
      return NextResponse.json({ error: "La cantidad debe ser mayor que cero y válida." }, { status: 400 });
    }
    if (notes.length > 300) return NextResponse.json({ error: "La observación no puede superar los 300 caracteres." }, { status: 400 });

    const admin = createAdminClient();
    const now = new Date().toISOString();
    // Reclama el challenge de forma atómica para impedir su reutilización.
    const { data: challenge, error: challengeError } = await admin
      .from("webauthn_challenges")
      .update({ used_at: now })
      .eq("id", payload.challengeId)
      .eq("user_id", user.id)
      .eq("purpose", "withdraw")
      .is("used_at", null)
      .gt("expires_at", now)
      .select("challenge")
      .maybeSingle();
    if (challengeError) throw challengeError;
    if (!challenge) return NextResponse.json({ error: "La confirmación biométrica expiró o ya fue utilizada. Vuelve a intentarlo." }, { status: 400 });

    const { data: credential, error: credentialError } = await admin
      .from("webauthn_credentials")
      .select("id, credential_id, public_key, counter, transports")
      .eq("credential_id", payload.authenticationResponse.id)
      .eq("user_id", user.id)
      .maybeSingle();
    if (credentialError) throw credentialError;
    if (!credential) return NextResponse.json({ error: "Esta huella no está registrada en tu cuenta." }, { status: 403 });

    const verification = await verifyAuthenticationResponse({
      response: payload.authenticationResponse,
      expectedChallenge: challenge.challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      credential: {
        id: credential.credential_id,
        publicKey: new Uint8Array(Buffer.from(credential.public_key, "base64")),
        counter: Number(credential.counter),
        transports: credential.transports ?? [],
      },
      requireUserVerification: true,
    });

    if (!verification.verified || !verification.authenticationInfo) {
      return NextResponse.json({ error: "La verificación biométrica no fue válida." }, { status: 403 });
    }

    const { data: updatedCredential, error: counterError } = await admin.from("webauthn_credentials").update({
      counter: verification.authenticationInfo.newCounter,
      last_used_at: now,
    }).eq("id", credential.id).eq("user_id", user.id).select("id").maybeSingle();
    if (counterError) throw counterError;
    if (!updatedCredential) {
      return NextResponse.json({ error: "Este teléfono fue desvinculado por administración. Solicita registrar el nuevo dispositivo." }, { status: 403 });
    }

    // El RPC vuelve a bloquear y comprobar la credencial en la misma transacción
    // que descuenta el inventario, para respetar revocaciones concurrentes.
    const { data: movementId, error: movementError } = await admin.rpc("register_withdrawal_biometric", {
      p_user_id: user.id,
      p_credential_id: credential.id,
      p_product_id: payload.productId,
      p_quantity: quantity,
      p_notes: notes || null,
    });
    if (movementError) throw movementError;

    return NextResponse.json({ success: true, movementId, message: "Biometría validada. Retiro registrado y stock actualizado." });
  } catch (error) {
    return NextResponse.json({ error: errorMessage(error, "No se pudo registrar el retiro.") }, { status: 400 });
  }
}
