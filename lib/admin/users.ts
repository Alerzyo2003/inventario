import { createAdminClient } from "@/lib/supabase/admin";
import type { InventoryType, UserRole } from "@/lib/types";

export type ManagedUser = {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  allowed_inventory_types: InventoryType[];
  created_at: string;
  email_confirmed: boolean;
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
  ] = await Promise.all([
    admin.auth.admin.listUsers({ page: 1, perPage: 1000 }),
    admin.from("profiles").select("id, full_name, role, allowed_inventory_types, created_at").order("full_name"),
  ]);

  if (authError) throw authError;
  if (profilesError) throw profilesError;

  const profilesById = new Map((profiles ?? []).map((profile) => [profile.id, profile]));

  return (authData?.users ?? [])
    .map((authUser) => {
      const profile = profilesById.get(authUser.id);
      return {
        id: authUser.id,
        email: authUser.email ?? "",
        full_name: profile?.full_name ?? (authUser.user_metadata?.full_name as string | undefined) ?? "Usuario",
        role: (profile?.role ?? "worker") as UserRole,
        allowed_inventory_types: (profile?.allowed_inventory_types ?? ["clinico"]) as InventoryType[],
        created_at: authUser.created_at,
        email_confirmed: Boolean(authUser.email_confirmed_at),
      };
    })
    .sort((a, b) => a.full_name.localeCompare(b.full_name, "es"));
}

