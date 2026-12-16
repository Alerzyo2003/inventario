export type UserRole = "admin" | "worker";

export type MovementType = "ingreso" | "retiro" | "devolucion" | "ajuste";

export type Profile = {
  id: string;
  full_name: string;
  role: UserRole;
};

export type Product = {
  id: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  category: string;
  unit: string;
  stock: number;
  minimum_stock: number;
  supplier: string | null;
  location: string | null;
  unit_cost: number | null;
  batch_code: string | null;
  expiry_date: string | null;
  is_active: boolean;
  created_at: string;
};

/** Columnas que la app pide a `products`. Centralizado para que las páginas no se desincronicen. */
export const PRODUCT_COLUMNS =
  "id, name, sku, barcode, category, unit, stock, minimum_stock, supplier, location, unit_cost, batch_code, expiry_date, is_active, created_at";

export type Movement = {
  id: string;
  movement_type: MovementType;
  related_movement_id?: string | null;
  quantity: number;
  stock_before: number;
  stock_after: number;
  notes: string | null;
  batch_code: string | null;
  expiry_date: string | null;
  created_at: string;
  products: { name: string; unit: string; category: string | null } | null;
  profiles: { full_name: string } | null;
};

export const MOVEMENT_COLUMNS =
  "id, movement_type, related_movement_id, quantity, stock_before, stock_after, notes, batch_code, expiry_date, created_at, products(name, unit, category), profiles(full_name)";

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

export type InventorySummary = {
  total_products: number;
  with_stock: number;
  low_stock: number;
  out_of_stock: number;
  expiring_soon: number;
  withdrawals_last_30_days: number;
};

/** Una línea del carro de retiro: un insumo y cuánto se lleva. */
export type CartItem = {
  product_id: string;
  name: string;
  unit: string;
  quantity: number;
  available: number;
};

export const UNITS = [
  "unidad", "caja", "paquete", "frasco", "jeringa",
  "rollo", "bolsa", "litro", "ml", "par", "kit", "ampolla",
] as const;

/** Días de anticipación con que se avisa un vencimiento. */
export const EXPIRY_WARNING_DAYS = 60;
