import { createAdminClient } from "@/lib/supabase/admin";
import type { UserRole } from "@/lib/types";

export type AdminCredentialSummary = {
  id: string;
  user_id: string;
  device_name: string;
  created_at: string;
  last_used_at: string | null;
};

export type ManagedUser = {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  created_at: string;
  email_confirmed: boolean;
  biometric_credential: AdminCredentialSummary | null;
};

/**
 * Arma la lista de cuentas con su perfil y su teléfono vinculado.
 * La comparten la página de usuarios (render en servidor) y la API,
 * para que ambas devuelvan exactamente la misma forma de datos.
 *
 * Quien llama debe haber verificado que la sesión es de administración.
 */
export async function listManagedUsers(): Promise<ManagedUser[]> {
  const admin = createAdminClient();
  const [
    { data: authData, error: authError },
    { data: profiles, error: profilesError },
    { data: credentials, error: credentialsError },
  ] = await Promise.all([
    admin.auth.admin.listUsers({ page: 1, perPage: 1000 }),
    admin.from("profiles").select("id, full_name, role, created_at").order("full_name"),
    admin
      .from("webauthn_credentials")
      .select("id, user_id, device_name, created_at, last_used_at")
      .order("created_at", { ascending: false }),
  ]);

  if (authError) throw authError;
  if (profilesError) throw profilesError;
  if (credentialsError) throw credentialsError;

  const profilesById = new Map((profiles ?? []).map((profile) => [profile.id, profile]));
  const credentialsByUserId = new Map<string, AdminCredentialSummary>();
  // La consulta está ordenada de más reciente a más antigua; conserva la primera.
  for (const credential of (credentials ?? []) as AdminCredentialSummary[]) {
    if (!credentialsByUserId.has(credential.user_id)) {
      credentialsByUserId.set(credential.user_id, credential);
    }
  }

  return (authData?.users ?? [])
    .map((authUser) => {
      const profile = profilesById.get(authUser.id);
      return {
        id: authUser.id,
        email: authUser.email ?? "",
        full_name: profile?.full_name ?? (authUser.user_metadata?.full_name as string | undefined) ?? "Usuario",
        role: (profile?.role ?? "worker") as UserRole,
        created_at: authUser.created_at,
        email_confirmed: Boolean(authUser.email_confirmed_at),
        biometric_credential: credentialsByUserId.get(authUser.id) ?? null,
      };
    })
    .sort((a, b) => a.full_name.localeCompare(b.full_name, "es"));
}

/** Teléfonos vinculados a una cuenta concreta, para mostrarlos sin una llamada extra del navegador. */
export async function listUserCredentials(userId: string) {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("webauthn_credentials")
    .select("id, device_name, created_at, last_used_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data ?? [];
}
