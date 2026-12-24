export type UserRole = "admin" | "worker";

export type InventoryType = "clinico" | "aseo";

export const INVENTORY_TYPES: { value: InventoryType; label: string }[] = [
  { value: "clinico", label: "Clínico" },
  { value: "aseo", label: "Aseo" },
];

export type MovementType = "ingreso" | "retiro" | "devolucion" | "ajuste";

export type Profile = {
  id: string;
  full_name: string;
  role: UserRole;
  allowed_inventory_types: InventoryType[];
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
  supplier_contact: string | null;
  location: string | null;
  unit_cost: number | null;
  batch_code: string | null;
  expiry_date: string | null;
  is_active: boolean;
  created_at: string;
  inventory_type: InventoryType;
};

/** Columnas que la app pide a `products`. Centralizado para que las páginas no se desincronicen. */
export const PRODUCT_COLUMNS =
  "id, name, sku, barcode, category, unit, stock, minimum_stock, supplier, supplier_contact, location, unit_cost, batch_code, expiry_date, is_active, created_at, inventory_type";

export type OperatorOption = {
  id: string;
  full_name: string;
  role_label: string;
};

/** Operador tal como lo ve administración, con el estado de su PIN. */
export type OperatorAdmin = OperatorOption & {
  is_active: boolean;
  failed_attempts: number;
  locked_until: string | null;
  last_used_at: string | null;
  created_at: string;
};

export type Movement = {
  id: string;
  product_id: string;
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
  operators: { full_name: string } | null;
};

export const MOVEMENT_COLUMNS =
  "id, product_id, movement_type, related_movement_id, quantity, stock_before, stock_after, notes, batch_code, expiry_date, created_at, products(name, unit, category), profiles(full_name), operators(full_name)";

/** Quién hizo el movimiento: el operador identificado con PIN, o la cuenta que lo registró. */
export function movementAuthor(movement: Pick<Movement, "operators" | "profiles">) {
  return movement.operators?.full_name ?? movement.profiles?.full_name ?? "Sin identificar";
}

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
