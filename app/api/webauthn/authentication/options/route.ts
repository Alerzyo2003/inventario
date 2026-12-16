import { NextResponse, type NextRequest } from "next/server";
import { generateAuthenticationOptions } from "@simplewebauthn/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { assertSameOrigin, getSignedInUser, getWebAuthnConfig } from "@/lib/webauthn/server";
import { isAuthenticationPurpose } from "@/lib/webauthn/purposes";
import { friendlyError } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const user = await getSignedInUser();
  if (!user) return NextResponse.json({ error: "Debes iniciar sesión." }, { status: 401 });

  try {
    const { rpID, origin } = getWebAuthnConfig();
    const originError = assertSameOrigin(request, origin);
    if (originError) return originError;

    const requestBody = await request.json().catch(() => ({})) as { purpose?: unknown };

    // Antes un valor desconocido caía silenciosamente en "withdraw", lo que
    // rompía las devoluciones. Ahora un propósito inválido se rechaza.
    if (!isAuthenticationPurpose(requestBody.purpose)) {
      return NextResponse.json({ error: "Tipo de movimiento no reconocido." }, { status: 400 });
    }
    const purpose = requestBody.purpose;

    const admin = createAdminClient();
    const { data: credentials, error: credentialsError } = await admin
      .from("webauthn_credentials")
      .select("credential_id, transports")
      .eq("user_id", user.id);
    if (credentialsError) throw credentialsError;
    if (!credentials?.length) {
      return NextResponse.json({
        error: "Primero registra la huella o biometría de este dispositivo en Seguridad biométrica.",
      }, { status: 409 });
    }

    const options = await generateAuthenticationOptions({
      rpID,
      allowCredentials: credentials.map((credential) => ({
        id: credential.credential_id,
        transports: credential.transports ?? [],
      })),
      userVerification: "required",
    });

    const { data: challenge, error: challengeError } = await admin
      .from("webauthn_challenges")
      .insert({ user_id: user.id, purpose, challenge: options.challenge })
      .select("id")
      .single();
    if (challengeError) throw challengeError;

    return NextResponse.json({ options, challengeId: challenge.id });
  } catch (error) {
    return NextResponse.json({
      error: friendlyError(error, "No se pudo preparar la confirmación biométrica."),
    }, { status: 500 });
  }
}
