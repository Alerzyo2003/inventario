import { NextResponse, type NextRequest } from "next/server";
import { generateRegistrationOptions } from "@simplewebauthn/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { assertSameOrigin, errorMessage, getSignedInUser, getWebAuthnConfig, RP_NAME } from "@/lib/webauthn/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const user = await getSignedInUser();
  if (!user) return NextResponse.json({ error: "Debes iniciar sesión." }, { status: 401 });

  try {
    const { rpID, origin } = getWebAuthnConfig();
    const originError = assertSameOrigin(request, origin);
    if (originError) return originError;

    const admin = createAdminClient();
    const [{ data: profile }, { data: existing, error: existingError }] = await Promise.all([
      admin.from("profiles").select("full_name").eq("id", user.id).maybeSingle(),
      admin.from("webauthn_credentials").select("id").eq("user_id", user.id).limit(1),
    ]);
    if (existingError) throw existingError;
    if (existing?.length) {
      return NextResponse.json({
        error: "Tu cuenta ya tiene un teléfono vinculado. Solicita a administración que quite la biometría anterior antes de registrar otro.",
      }, { status: 409 });
    }

    const options = await generateRegistrationOptions({
      rpName: RP_NAME,
      rpID,
      userID: new TextEncoder().encode(user.id),
      userName: user.email ?? user.id,
      userDisplayName: profile?.full_name ?? user.email ?? "Trabajador",
      attestationType: "none",
      supportedAlgorithmIDs: [-7, -257],
      authenticatorSelection: {
        authenticatorAttachment: "platform",
        residentKey: "preferred",
        userVerification: "required",
      },
    });

    const { data: challenge, error: challengeError } = await admin
      .from("webauthn_challenges")
      .insert({ user_id: user.id, purpose: "register", challenge: options.challenge })
      .select("id")
      .single();
    if (challengeError) throw challengeError;

    return NextResponse.json({ options, challengeId: challenge.id });
  } catch (error) {
    return NextResponse.json({ error: errorMessage(error, "No se pudieron preparar las opciones biométricas.") }, { status: 500 });
  }
}
