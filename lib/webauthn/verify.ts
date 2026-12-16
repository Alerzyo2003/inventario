import { verifyAuthenticationResponse, type AuthenticationResponseJSON } from "@simplewebauthn/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getWebAuthnConfig } from "@/lib/webauthn/server";
import type { AuthenticationPurpose } from "@/lib/webauthn/purposes";

export type VerificationFailure = { ok: false; status: number; error: string };
export type VerificationSuccess = { ok: true; credentialRowId: string };
export type VerificationResult = VerificationFailure | VerificationSuccess;

/**
 * Reclama el challenge de forma atómica, valida la firma WebAuthn y actualiza
 * el contador de la credencial. Lo comparten las rutas de retiro y devolución
 * para que ambas apliquen exactamente las mismas comprobaciones.
 */
export async function claimChallengeAndVerify(options: {
  userId: string;
  purpose: AuthenticationPurpose;
  challengeId: string;
  authenticationResponse: AuthenticationResponseJSON;
}): Promise<VerificationResult> {
  const { rpID, origin } = getWebAuthnConfig();
  const admin = createAdminClient();
  const now = new Date().toISOString();

  // Reclama el challenge de forma atómica para impedir su reutilización.
  const { data: challenge, error: challengeError } = await admin
    .from("webauthn_challenges")
    .update({ used_at: now })
    .eq("id", options.challengeId)
    .eq("user_id", options.userId)
    .eq("purpose", options.purpose)
    .is("used_at", null)
    .gt("expires_at", now)
    .select("challenge")
    .maybeSingle();
  if (challengeError) throw challengeError;
  if (!challenge) {
    return {
      ok: false,
      status: 400,
      error: "La confirmación biométrica expiró o ya fue utilizada. Vuelve a intentarlo.",
    };
  }

  const { data: credential, error: credentialError } = await admin
    .from("webauthn_credentials")
    .select("id, credential_id, public_key, counter, transports")
    .eq("credential_id", options.authenticationResponse.id)
    .eq("user_id", options.userId)
    .maybeSingle();
  if (credentialError) throw credentialError;
  if (!credential) {
    return { ok: false, status: 403, error: "Esta huella no está registrada en tu cuenta." };
  }

  const verification = await verifyAuthenticationResponse({
    response: options.authenticationResponse,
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
    return { ok: false, status: 403, error: "La verificación biométrica no fue válida." };
  }

  const { data: updatedCredential, error: counterError } = await admin
    .from("webauthn_credentials")
    .update({ counter: verification.authenticationInfo.newCounter, last_used_at: now })
    .eq("id", credential.id)
    .eq("user_id", options.userId)
    .select("id")
    .maybeSingle();
  if (counterError) throw counterError;
  if (!updatedCredential) {
    return {
      ok: false,
      status: 403,
      error: "Este teléfono fue desvinculado por administración. Solicita registrar el nuevo dispositivo.",
    };
  }

  return { ok: true, credentialRowId: credential.id };
}
