export type UserRole = "admin" | "worker";

export type Profile = {
  id: string;
  full_name: string;
  role: UserRole;
};

export type Product = {
  id: string;
  name: string;
  sku: string | null;
  category: string;
  unit: string;
  stock: number;
  minimum_stock: number;
  is_active: boolean;
  created_at: string;
};

export type Movement = {
  id: string;
  movement_type: "ingreso" | "retiro" | "devolucion";
  related_movement_id?: string | null;
  quantity: number;
  stock_before: number;
  stock_after: number;
  notes: string | null;
  created_at: string;
  products: { name: string; unit: string } | null;
  profiles: { full_name: string } | null;
};

export type ReturnableWithdrawal = {
  id: string;
  product_id: string;
  product_name: string;
  unit: string;
  withdrawn_quantity: number;
  returned_quantity: number;
  remaining_quantity: number;
  created_at: string;
};
