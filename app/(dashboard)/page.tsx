import { createClient } from "@/lib/supabase/server";
import { WithdrawalClient } from "@/components/withdrawal-client";
import { listUserCredentials } from "@/lib/admin/users";
import { PRODUCT_COLUMNS, type Product, type ReturnableWithdrawal } from "@/lib/types";

/** Pantalla principal: solo retirar y devolver. Nada más compite por la atención. */
export default async function WithdrawalPage() {
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const userId = typeof claimsData?.claims?.sub === "string" ? claimsData.claims.sub : "";

  const [{ data: productsData }, { data: returnablesData }, credentials] = await Promise.all([
    supabase.from("products").select(PRODUCT_COLUMNS).eq("is_active", true).gt("stock", 0).order("name"),
    supabase.rpc("get_returnable_withdrawals"),
    userId ? listUserCredentials(userId) : Promise.resolve([]),
  ]);

  return (
    <WithdrawalClient
      products={(productsData ?? []) as Product[]}
      returnableWithdrawals={(returnablesData ?? []) as ReturnableWithdrawal[]}
      hasBiometricDevice={credentials.length > 0}
    />
  );
}
