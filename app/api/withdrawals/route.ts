import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { assertSameOrigin, getSignedInUser } from "@/lib/api/guards";
import { getOperatorSession, OPERATOR_COOKIE, sessionCookieOptions } from "@/lib/kiosk/session";
import { friendlyError } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_ITEMS = 40;

type RequestItem = { productId?: string; quantity?: number };
type Payload = { items?: RequestItem[]; notes?: string | null };

function normalizeItems(items: RequestItem[] | undefined) {
  if (!Array.isArray(items) || items.length === 0) {
    return { items: [], error: "No seleccionaste ningún insumo." };
  }
  if (items.length > MAX_ITEMS) {
    return { items: [], error: `Puedes retirar hasta ${MAX_ITEMS} insumos distintos por vez.` };
  }

  const normalized: { product_id: string; quantity: number }[] = [];
  const seen = new Set<string>();

  for (const entry of items) {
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
    normalized.push({ product_id: productId, quantity });
  }

  return { items: normalized };
}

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
    const notes = typeof payload.notes === "string" ? payload.notes.trim() : "";

    if (notes.length > 300) {
      return NextResponse.json({ error: "La observación no puede superar los 300 caracteres." }, { status: 400 });
    }

    const { items, error: itemsError } = normalizeItems(payload.items);
    if (itemsError) return NextResponse.json({ error: itemsError }, { status: 400 });

    const admin = createAdminClient();
    const { data: movementIds, error: movementError } = await admin.rpc("register_withdrawal_batch_operator", {
      p_account_id: account.id,
      p_operator_id: operator.id,
      p_items: items,
      p_notes: notes || null,
    });
    if (movementError) throw movementError;

    const count = Array.isArray(movementIds) ? movementIds.length : 1;
    const response = NextResponse.json({
      success: true,
      movementIds,
      message: count > 1
        ? `Listo, ${operator.name}. Se descontaron ${count} insumos del inventario.`
        : `Listo, ${operator.name}. Retiro registrado.`,
    });

    // El equipo queda libre para la siguiente persona.
    response.cookies.set(OPERATOR_COOKIE, "", { ...sessionCookieOptions(), maxAge: 0 });
    return response;
  } catch (error) {
    return NextResponse.json({ error: friendlyError(error, "No se pudo registrar el retiro.") }, { status: 400 });
  }
}
