import { NextResponse } from "next/server";
import { createClient as createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { listManagedUsers } from "@/lib/admin/users";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type UserPayload = {
  full_name?: unknown;
  email?: unknown;
  password?: unknown;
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
