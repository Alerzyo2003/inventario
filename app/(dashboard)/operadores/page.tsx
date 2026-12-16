import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { OperatorsClient } from "@/components/operators-client";
import type { OperatorAdmin } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function OperatorsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "admin") redirect("/");

  // El hash del PIN nunca se selecciona: no tiene por qué salir de la base.
  const { data } = await supabase
    .from("operators")
    .select("id, full_name, role_label, is_active, failed_attempts, locked_until, last_used_at, created_at")
    .order("full_name");

  return <OperatorsClient operators={(data ?? []) as OperatorAdmin[]} />;
}
