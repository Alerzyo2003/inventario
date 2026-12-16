/**
 * Único lugar donde se define la correspondencia entre el modo que ve la
 * persona ("retiro" / "devolución") y el `purpose` que guarda la base de datos.
 *
 * Antes el cliente enviaba "devolucion" y la API esperaba "return": el challenge
 * se guardaba como "withdraw" y la devolución fallaba siempre. Al compartir esta
 * tabla entre navegador y servidor, el desajuste ya no puede repetirse.
 */

export const MOVEMENT_PURPOSE = {
  retiro: "withdraw",
  devolucion: "return",
} as const;

export type MovementMode = keyof typeof MOVEMENT_PURPOSE;
export type AuthenticationPurpose = (typeof MOVEMENT_PURPOSE)[MovementMode];

export const AUTHENTICATION_PURPOSES: AuthenticationPurpose[] = ["withdraw", "return"];

export function isAuthenticationPurpose(value: unknown): value is AuthenticationPurpose {
  return typeof value === "string" && (AUTHENTICATION_PURPOSES as string[]).includes(value);
}
