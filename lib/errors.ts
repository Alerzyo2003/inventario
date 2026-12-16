/**
 * Traduce los errores técnicos de Postgres/Supabase a frases que
 * una persona de la clínica pueda entender y accionar.
 *
 * Los `raise exception` propios de las funciones RPC ya están redactados en
 * español, así que se dejan pasar tal cual; lo que se filtra son los códigos
 * y mensajes internos del motor.
 */

type MaybeSupabaseError = {
  message?: unknown;
  code?: unknown;
  details?: unknown;
  hint?: unknown;
};

const CODE_MESSAGES: Record<string, string> = {
  "23505": "Ya existe un insumo con ese código. Usa uno distinto.",
  "23514": "Algún dato no cumple las reglas del inventario. Revisa cantidades y nombres.",
  "23503": "El insumo tiene movimientos registrados y no se puede eliminar. Desactívalo en su lugar.",
  "23502": "Falta completar un campo obligatorio.",
  "42501": "Tu cuenta no tiene permisos para esta acción.",
  "PGRST301": "Tu sesión expiró. Vuelve a iniciar sesión.",
  "P0001": "", // raise exception propio: se usa el mensaje original.
};

/** Palabras que delatan un mensaje interno del motor y no deben mostrarse. */
const TECHNICAL_HINTS = [
  "duplicate key", "violates", "relation ", "column ", "syntax error",
  "permission denied", "jwt", "function public.", "null value in",
  "invalid input syntax", "constraint",
];

export function friendlyError(error: unknown, fallback: string): string {
  if (!error) return fallback;

  const candidate = error as MaybeSupabaseError;
  const code = typeof candidate.code === "string" ? candidate.code : "";
  const rawMessage = typeof candidate.message === "string"
    ? candidate.message
    : error instanceof Error
      ? error.message
      : "";

  const mapped = CODE_MESSAGES[code];
  if (mapped) return mapped;

  if (!rawMessage) return fallback;

  const looksTechnical = TECHNICAL_HINTS.some((hint) => rawMessage.toLowerCase().includes(hint));
  if (looksTechnical) return fallback;

  // Los mensajes propios en español suelen terminar en punto y no traen inglés.
  return rawMessage;
}

/** Igual que `friendlyError`, pero además interpreta los errores de WebAuthn del navegador. */
export function friendlyBiometricError(error: unknown, fallback: string): string {
  if (error instanceof Error) {
    if (error.name === "NotAllowedError") {
      return "No se completó la verificación en el teléfono. Vuelve a intentarlo.";
    }
    if (error.name === "InvalidStateError") {
      return "Este dispositivo ya está registrado en otra cuenta.";
    }
    if (error.name === "SecurityError") {
      return "El sitio debe abrirse por HTTPS para usar la huella.";
    }
    if (error.name === "AbortError") {
      return "La verificación se canceló.";
    }
  }
  return friendlyError(error, fallback);
}
