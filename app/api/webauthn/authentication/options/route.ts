import { NextResponse, type NextRequest } from "next/server";
import { generateAuthenticationOptions } from "@simplewebauthn/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { assertSameOrigin, errorMessage, getSignedInUser, getWebAuthnConfig } from "@/lib/webauthn/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type AuthenticationPurpose = "withdraw" | "return";

export async function POST(request: NextRequest) {
  const user = await getSignedInUser();
  if (!user) return NextResponse.json({ error: "Debes iniciar sesión." }, { status: 401 });

  try {
    const { rpID, origin } = getWebAuthnConfig();
    const originError = assertSameOrigin(request, origin);
    if (originError) return originError;

    const requestBody = await request.json().catch(() => ({})) as { purpose?: AuthenticationPurpose };
    const purpose: AuthenticationPurpose = requestBody.purpose === "return" ? "return" : "withdraw";

    const admin = createAdminClient();
    const { data: credentials, error: credentialsError } = await admin
      .from("webauthn_credentials")
      .select("credential_id, transports")
      .eq("user_id", user.id);
    if (credentialsError) throw credentialsError;
    if (!credentials?.length) {
      return NextResponse.json({ error: "Primero registra la huella o biometría de este dispositivo en Seguridad biométrica." }, { status: 409 });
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
    return NextResponse.json({ error: errorMessage(error, "No se pudo preparar la confirmación biométrica.") }, { status: 500 });
  }
}
