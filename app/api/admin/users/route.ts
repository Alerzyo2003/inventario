import { NextResponse } from "next/server";
import { createClient as createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { listManagedUsers } from "@/lib/admin/users";
import type { InventoryType } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type UserPayload = {
  full_name?: unknown;
  email?: unknown;
  password?: unknown;
};

type PatchPayload = {
  user_id?: unknown;
  allowed_inventory_types?: unknown;
};

async function verifyAdmin() {
  const supabase = await createServerSupabaseClient();
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) {
    return { response: NextResponse.json({ error: "Debes iniciar sesión." }, { status: 401 }) };
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError || profile?.role !== "admin") {
    return { response: NextResponse.json({ error: "No tienes permisos para administrar usuarios." }, { status: 403 }) };
  }

  return { user };
}

export async function GET() {
  const authorization = await verifyAdmin();
  if ("response" in authorization) return authorization.response;

  try {
    return NextResponse.json({ users: await listManagedUsers() });
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudieron cargar los usuarios.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const authorization = await verifyAdmin();
  if ("response" in authorization) return authorization.response;

  let payload: UserPayload;
  try {
    payload = await request.json() as UserPayload;
  } catch {
    return NextResponse.json({ error: "El formulario no contiene datos válidos." }, { status: 400 });
  }

  const fullName = typeof payload.full_name === "string" ? payload.full_name.trim() : "";
  const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  const password = typeof payload.password === "string" ? payload.password : "";

  if (fullName.length < 2 || fullName.length > 100) {
    return NextResponse.json({ error: "Ingresa un nombre de entre 2 y 100 caracteres." }, { status: 400 });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 255) {
    return NextResponse.json({ error: "Ingresa un correo electrónico válido." }, { status: 400 });
  }
  if (password.length < 8 || password.length > 72) {
    return NextResponse.json({ error: "La contraseña debe tener al menos 8 caracteres." }, { status: 400 });
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    });

    if (error) throw error;
    if (!data.user) throw new Error("Supabase no devolvió el usuario creado.");

    // El trigger SQL crea el perfil automáticamente. El upsert asegura el nombre
    // y el rol inicial si la configuración del trigger aún no estuviera aplicada.
    const { error: profileError } = await admin.from("profiles").upsert({
      id: data.user.id,
      full_name: fullName,
      role: "worker",
    }, { onConflict: "id" });

    if (profileError) {
      await admin.auth.admin.deleteUser(data.user.id);
      throw profileError;
    }

    return NextResponse.json({
      user: { id: data.user.id, email: data.user.email, full_name: fullName, role: "worker" },
      message: "Cuenta de trabajador creada correctamente.",
    }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo crear la cuenta.";
    const status = /already|registered|exists|already been registered/i.test(message) ? 409 : 500;
    return NextResponse.json({ error: status === 409 ? "Ese correo ya tiene una cuenta." : message }, { status });
  }
}

const VALID_TYPES: InventoryType[] = ["clinico", "aseo"];

export async function PATCH(request: Request) {
  const authorization = await verifyAdmin();
  if ("response" in authorization) return authorization.response;

  let payload: PatchPayload;
  try {
    payload = await request.json() as PatchPayload;
  } catch {
    return NextResponse.json({ error: "Datos inválidos." }, { status: 400 });
  }

  const userId = typeof payload.user_id === "string" ? payload.user_id.trim() : "";
  if (!userId) {
    return NextResponse.json({ error: "Falta el ID del usuario." }, { status: 400 });
  }

  if (!Array.isArray(payload.allowed_inventory_types) || payload.allowed_inventory_types.length === 0) {
    return NextResponse.json({ error: "Debe tener al menos un tipo de inventario." }, { status: 400 });
  }

  const types = payload.allowed_inventory_types.filter(
    (t): t is InventoryType => typeof t === "string" && VALID_TYPES.includes(t as InventoryType),
  );

  if (types.length === 0) {
    return NextResponse.json({ error: "Tipos de inventario no válidos." }, { status: 400 });
  }

  try {
    const admin = createAdminClient();
    const { error } = await admin
      .from("profiles")
      .update({ allowed_inventory_types: types })
      .eq("id", userId);

    if (error) throw error;

    return NextResponse.json({ message: "Acceso actualizado." });
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo actualizar el acceso.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
