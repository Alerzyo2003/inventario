import { NextResponse, type NextRequest } from "next/server";
import { assertSameOrigin } from "@/lib/api/guards";
import { OPERATOR_COOKIE, sessionCookieOptions } from "@/lib/kiosk/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Cierra la sesión del operador y deja el equipo listo para el siguiente. */
export async function POST(request: NextRequest) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;

  const response = NextResponse.json({ success: true });
  response.cookies.set(OPERATOR_COOKIE, "", { ...sessionCookieOptions(), maxAge: 0 });
  return response;
}
