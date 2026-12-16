import { redirect } from "next/navigation";
import { UsersClient } from "@/components/users-client";
import { createClient } from "@/lib/supabase/server";
import { listManagedUsers } from "@/lib/admin/users";

export const dynamic = "force-dynamic";

export default async function UsersPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (profile?.role !== "admin") redirect("/");

  // Se renderiza con las cuentas ya cargadas en el servidor.
  const users = await listManagedUsers();
  return <UsersClient initialUsers={users} />;
}
