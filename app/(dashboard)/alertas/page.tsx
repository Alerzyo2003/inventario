import Link from "next/link";
import { AlertTriangle, Boxes, CalendarClock, CheckCircle2, ChevronRight, Store } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { expiryLabel, expiryState, formatNumber } from "@/lib/format";
import { PRODUCT_COLUMNS, type InventoryType, type Product } from "@/lib/types";

export default async function AlertsPage({
  searchParams,
}: {
  searchParams: Promise<{ tipo?: string }>;
}) {
  const supabase = await createClient();
  const { tipo } = await searchParams;

  const inventoryType: InventoryType = tipo === "aseo" ? "aseo" : "clinico";

  const { data } = await supabase
    .from("products")
    .select(PRODUCT_COLUMNS)
    .eq("is_active", true)
    .eq("inventory_type", inventoryType)
    .order("name");

  const products = (data ?? []) as Product[];

  const lowStock = products
    .filter((product) => Number(product.stock) <= Number(product.minimum_stock))
    .sort((a, b) => Number(a.stock) - Number(b.stock));

  const expiring = products
    .filter((product) => ["soon", "expired"].includes(expiryState(product.expiry_date)))
    .sort((a, b) => (a.expiry_date ?? "").localeCompare(b.expiry_date ?? ""));

  const tipoParam = tipo ? `&tipo=${tipo}` : "";

  return (
    <div className="page-stack">
      <section className="page-heading heading-with-action">
        <div>
          <p className="eyebrow">REQUIEREN ATENCIÓN</p>
          <h1>Alertas</h1>
          <p>Lo que hay que reponer y lo que conviene usar pronto.</p>
        </div>
        <Link href={`/inventario?filtro=bajo${tipoParam}`} className="button button-secondary">
          <Boxes size={18} /> Ir al inventario
        </Link>
      </section>

      {lowStock.length === 0 && expiring.length === 0 ? (
        <section className="panel">
          <div className="empty-state">
            <div className="empty-icon success"><CheckCircle2 size={24} /></div>
            <strong>Todo en orden</strong>
            <span>No hay insumos bajo el mínimo ni lotes por vencer.</span>
          </div>
        </section>
      ) : (
        <>
          {lowStock.length > 0 && (
            <section className="panel">
              <div className="panel-heading">
                <div>
                  <div className="panel-icon amber"><AlertTriangle size={19} /></div>
                  <h2>Hay que reponer</h2>
                  <p>{lowStock.length} {lowStock.length === 1 ? "insumo está" : "insumos están"} en o bajo el mínimo.</p>
                </div>
              </div>
              <div className="alert-grid">
                {lowStock.map((product) => (
                  <article className={`alert-card ${Number(product.stock) === 0 ? "critical" : ""}`} key={product.id}>
                    <strong>{product.name}</strong>
                    <small>
                      {product.category}
                      {product.location ? ` · ${product.location}` : ""}
                    </small>
                    {(product.supplier || product.supplier_contact) && (
                      <p className="alert-supplier">
                        <Store size={13} />
                        <span>
                          {product.supplier ?? "Sin proveedor registrado"}
                          {product.supplier_contact && <small>{product.supplier_contact}</small>}
                        </span>
                      </p>
                    )}
                    <div className="alert-card-foot">
                      <span className="alert-now">
                        {formatNumber(product.stock)} <small>{product.unit}</small>
                      </span>
                      <span className="alert-min">mínimo {formatNumber(product.minimum_stock)}</span>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}

          {expiring.length > 0 && (
            <section className="panel">
              <div className="panel-heading">
                <div>
                  <div className="panel-icon amber"><CalendarClock size={19} /></div>
                  <h2>Por vencer</h2>
                  <p>{expiring.length} {expiring.length === 1 ? "lote vence" : "lotes vencen"} dentro de 60 días o ya vencieron.</p>
                </div>
              </div>
              <div className="alert-grid">
                {expiring.map((product) => (
                  <article className="alert-card" key={product.id}>
                    <strong>{product.name}</strong>
                    <small>
                      {product.batch_code ? `Lote ${product.batch_code}` : "Sin lote registrado"}
                      {" · "}{formatNumber(product.stock)} {product.unit} en stock
                    </small>
                    <div className="alert-card-foot">
                      <span className={`status-pill ${expiryState(product.expiry_date) === "expired" ? "low" : "warning"}`}>
                        {expiryLabel(product.expiry_date)}
                      </span>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}

          <p className="permission-note">
            Para descargar la lista de lo que falta comprar, usa <strong>Lista de compra</strong> en Inventario.
            {" "}
            <Link className="text-link" href={`/inventario?filtro=bajo${tipoParam}`}>
              Ir ahora <ChevronRight size={14} />
            </Link>
          </p>
        </>
      )}
    </div>
  );
}
