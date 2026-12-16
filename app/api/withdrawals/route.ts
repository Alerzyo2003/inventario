import { NextResponse, type NextRequest } from "next/server";
import type { AuthenticationResponseJSON } from "@simplewebauthn/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { assertSameOrigin, getSignedInUser, getWebAuthnConfig } from "@/lib/webauthn/server";
import { claimChallengeAndVerify } from "@/lib/webauthn/verify";
import { friendlyError } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_ITEMS = 40;

type RequestItem = { productId?: string; quantity?: number };

type Payload = {
  challengeId?: string;
  authenticationResponse?: AuthenticationResponseJSON;
  /** Retiro de varios insumos con una sola verificación biométrica. */
  items?: RequestItem[];
  /** Forma antigua de un solo insumo; se mantiene por compatibilidad. */
  productId?: string;
  quantity?: number;
  notes?: string | null;
};

function normalizeItems(payload: Payload): { items: { product_id: string; quantity: number }[]; error?: string } {
  const source: RequestItem[] = Array.isArray(payload.items) && payload.items.length
    ? payload.items
    : [{ productId: payload.productId, quantity: payload.quantity }];

  if (source.length > MAX_ITEMS) {
    return { items: [], error: `Puedes retirar hasta ${MAX_ITEMS} insumos distintos por vez.` };
  }

  const items: { product_id: string; quantity: number }[] = [];
  const seen = new Set<string>();

  for (const entry of source) {
    const productId = typeof entry.productId === "string" ? entry.productId.trim() : "";
    const quantity = Number(entry.quantity);
    if (!productId) return { items: [], error: "Falta indicar el insumo que quieres retirar." };
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1000000) {
      return { items: [], error: "La cantidad debe ser mayor que cero y válida." };
    }
    if (seen.has(productId)) {
      return { items: [], error: "Hay un insumo repetido en la lista. Súmalo en una sola línea." };
    }
    seen.add(productId);
    items.push({ product_id: productId, quantity });
  }

  return { items };
}

export async function POST(request: NextRequest) {
  const user = await getSignedInUser();
  if (!user) return NextResponse.json({ error: "Tu sesión expiró. Vuelve a iniciar sesión." }, { status: 401 });

  try {
    const { origin } = getWebAuthnConfig();
    const originError = assertSameOrigin(request, origin);
    if (originError) return originError;

    const payload = await request.json() as Payload;
    const notes = typeof payload.notes === "string" ? payload.notes.trim() : "";

    if (!payload.challengeId || !payload.authenticationResponse?.id) {
      return NextResponse.json({ error: "Faltan datos para procesar el retiro." }, { status: 400 });
    }
    if (notes.length > 300) {
      return NextResponse.json({ error: "La observación no puede superar los 300 caracteres." }, { status: 400 });
    }

    const { items, error: itemsError } = normalizeItems(payload);
    if (itemsError) return NextResponse.json({ error: itemsError }, { status: 400 });

    const verification = await claimChallengeAndVerify({
      userId: user.id,
      purpose: "withdraw",
      challengeId: payload.challengeId,
      authenticationResponse: payload.authenticationResponse,
    });
    if (!verification.ok) {
      return NextResponse.json({ error: verification.error }, { status: verification.status });
    }

    // El RPC vuelve a bloquear la credencial y descuenta todos los insumos en
    // una sola transacción: si uno falla, no se descuenta ninguno.
    const admin = createAdminClient();
    const { data: movementIds, error: movementError } = await admin.rpc("register_withdrawal_batch_biometric", {
      p_user_id: user.id,
      p_credential_id: verification.credentialRowId,
      p_items: items,
      p_notes: notes || null,
    });
    if (movementError) throw movementError;

    const count = Array.isArray(movementIds) ? movementIds.length : 1;
    return NextResponse.json({
      success: true,
      movementIds,
      message: count > 1
        ? `Retiro registrado: ${count} insumos descontados del inventario.`
        : "Retiro registrado y stock actualizado.",
    });
  } catch (error) {
    return NextResponse.json({ error: friendlyError(error, "No se pudo registrar el retiro.") }, { status: 400 });
  }
}
