import { NextResponse, type NextRequest } from "next/server";
import { verifyRegistrationResponse, type RegistrationResponseJSON } from "@simplewebauthn/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { assertSameOrigin, errorMessage, getSignedInUser, getWebAuthnConfig } from "@/lib/webauthn/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Payload = { challengeId?: string; response?: RegistrationResponseJSON; deviceName?: string };

export async function POST(request: NextRequest) {
  const user = await getSignedInUser();
  if (!user) return NextResponse.json({ error: "Debes iniciar sesión." }, { status: 401 });

  try {
    const { rpID, origin } = getWebAuthnConfig();
    const originError = assertSameOrigin(request, origin);
    if (originError) return originError;

    const payload = await request.json() as Payload;
    if (!payload.challengeId || !payload.response?.id) {
      return NextResponse.json({ error: "Faltan datos de registro biométrico." }, { status: 400 });
    }

    const admin = createAdminClient();
    const now = new Date().toISOString();
    const { data: challenge, error: challengeError } = await admin
      .from("webauthn_challenges")
      .update({ used_at: now })
      .eq("id", payload.challengeId)
      .eq("user_id", user.id)
      .eq("purpose", "register")
      .is("used_at", null)
      .gt("expires_at", now)
      .select("challenge")
      .maybeSingle();
    if (challengeError) throw challengeError;
    if (!challenge) return NextResponse.json({ error: "El registro expiró o ya fue utilizado. Inténtalo nuevamente." }, { status: 400 });

    const verification = await verifyRegistrationResponse({
      response: payload.response,
      expectedChallenge: challenge.challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
    });

    if (!verification.verified || !verification.registrationInfo) {
      return NextResponse.json({ error: "El dispositivo no confirmó la verificación biométrica." }, { status: 400 });
    }

    const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;

    // Segunda comprobación: otra solicitud podría haber registrado un teléfono
    // mientras el usuario completaba el diálogo biométrico del navegador.
    const { data: existingCredential, error: existingCredentialError } = await admin
      .from("webauthn_credentials")
      .select("id")
      .eq("user_id", user.id)
      .limit(1)
      .maybeSingle();
    if (existingCredentialError) throw existingCredentialError;
    if (existingCredential) {
      return NextResponse.json({
        error: "Esta cuenta ya tiene un teléfono vinculado. Solicita a administración que revoque el anterior antes de registrar otro.",
      }, { status: 409 });
    }

    const deviceName = (payload.deviceName ?? "Este dispositivo").trim().slice(0, 80) || "Este dispositivo";
    const { error: saveError } = await admin.from("webauthn_credentials").insert({
      user_id: user.id,
      credential_id: credential.id,
      public_key: Buffer.from(credential.publicKey).toString("base64"),
      counter: credential.counter,
      transports: credential.transports ?? [],
      device_type: credentialDeviceType,
      backed_up: credentialBackedUp,
      device_name: deviceName,
    });
    if (saveError) {
      if (saveError.code === "23505") return NextResponse.json({ error: "Esta cuenta ya tiene un teléfono vinculado. Solicita a administración que revoque el anterior antes de registrar otro." }, { status: 409 });
      throw saveError;
    }

    return NextResponse.json({ verified: true, message: "Este dispositivo quedó registrado para autorizar retiros." });
  } catch (error) {
    return NextResponse.json({ error: errorMessage(error, "No se pudo verificar el registro biométrico.") }, { status: 400 });
  }
}
