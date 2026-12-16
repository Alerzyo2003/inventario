import { createHmac, timingSafeEqual, randomUUID } from "node:crypto";
import { cookies } from "next/headers";

/**
 * Sesión de operador en el notebook compartido.
 *
 * Después de escribir su PIN, la persona queda identificada por un rato
 * corto. El identificador viaja en una cookie httpOnly firmada, así que
 * el navegador no puede alterarla ni leerla desde JavaScript, y no hay
 * nada que un usuario pueda editar para hacerse pasar por otro.
 *
 * La sesión se cierra sola al confirmar un movimiento, y expira sin
 * actividad, para que nadie quede operando bajo el nombre del anterior.
 */

export const OPERATOR_COOKIE = "operador";
/** Minutos de vida de la sesión. Corto a propósito: es un equipo compartido. */
export const SESSION_MINUTES = 15;

function secret() {
  // Secreto propio si existe; si no, el del servidor, que ya es privado.
  const value = process.env.KIOSK_SESSION_SECRET ?? process.env.SUPABASE_SECRET_KEY;
  if (!value) throw new Error("Falta KIOSK_SESSION_SECRET o SUPABASE_SECRET_KEY.");
  return value;
}

function sign(payload: string) {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

export function createSessionToken(operatorId: string, fullName: string) {
  const payload = JSON.stringify({
    id: operatorId,
    name: fullName,
    exp: Date.now() + SESSION_MINUTES * 60_000,
    jti: randomUUID(),
  });
  const encoded = Buffer.from(payload).toString("base64url");
  return `${encoded}.${sign(encoded)}`;
}

export type OperatorSession = { id: string; name: string };

/** Devuelve la sesión solo si la firma es válida y no expiró. */
export function readSessionToken(token: string | undefined): OperatorSession | null {
  if (!token) return null;

  const separator = token.lastIndexOf(".");
  if (separator <= 0) return null;

  const encoded = token.slice(0, separator);
  const signature = token.slice(separator + 1);

  const expected = Buffer.from(sign(encoded));
  const received = Buffer.from(signature);
  // Comparación en tiempo constante: una comparación normal filtra
  // información sobre la firma correcta a través del tiempo que tarda.
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null;

  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString()) as {
      id?: unknown; name?: unknown; exp?: unknown;
    };
    if (typeof payload.id !== "string" || typeof payload.name !== "string") return null;
    if (typeof payload.exp !== "number" || payload.exp < Date.now()) return null;
    return { id: payload.id, name: payload.name };
  } catch {
    return null;
  }
}

/** Lee la sesión del operador desde la cookie de la petición. */
export async function getOperatorSession(): Promise<OperatorSession | null> {
  const store = await cookies();
  return readSessionToken(store.get(OPERATOR_COOKIE)?.value);
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MINUTES * 60,
  };
}
