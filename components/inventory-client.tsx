"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle, ArrowDownLeft, ArrowUpDown, CalendarClock, CheckCircle2, Download,
  Eye, EyeOff, Package, PackagePlus, Pencil, Plus, Search, SlidersHorizontal, X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { friendlyError } from "@/lib/errors";
import {
  downloadCsv, expiryLabel, expiryState, formatCurrency, formatDate, formatNumber, todayISO,
} from "@/lib/format";
import { useInventoryType } from "@/lib/inventory-context";
import { UNITS, type Product, type UserRole } from "@/lib/types";

type Filter = "todos" | "bajo" | "sin-stock" | "vencimiento" | "inactivos";
type SortKey = "name" | "stock" | "category" | "expiry";
type Panel = { kind: "nuevo" } | { kind: "editar" | "ingreso" | "ajuste"; product: Product } | null;

const FILTER_LABELS: Record<Filter, string> = {
  "todos": "Todos",
  "bajo": "Stock bajo",
  "sin-stock": "Sin stock",
  "vencimiento": "Por vencer",
  "inactivos": "Inactivos",
};

const emptyProductForm = {
  name: "", sku: "", barcode: "", category: "Odontología", unit: "unidad",
  minimum_stock: "0", supplier: "", supplier_contact: "", location: "", unit_cost: "",
};

function defaultProductForm(inventoryType: string) {
  return {
    ...emptyProductForm,
    category: inventoryType === "aseo" ? "Aseo" : "Odontología",
  };
}

export function InventoryClient({
  products,
  categories,
  role,
  initialFilter,
}: {
  products: Product[];
  categories: string[];
  role: UserRole;
  initialFilter: Filter;
}) {
  const router = useRouter();
  const { currentType } = useInventoryType();
  const isAdmin = role === "admin";

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>(initialFilter);
  const [category, setCategory] = useState("todas");
  const [sort, setSort] = useState<SortKey>("name");
  const [panel, setPanel] = useState<Panel>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const [productForm, setProductForm] = useState(emptyProductForm);
  const [entryForm, setEntryForm] = useState({ quantity: "1", notes: "", batch_code: "", expiry_date: "" });
  const [adjustForm, setAdjustForm] = useState({ counted: "0", notes: "" });

  const availableSuppliers = useMemo(() => (
    Array.from(new Set(
      products.map((product) => product.supplier).filter((value): value is string => Boolean(value)),
    )).sort((a, b) => a.localeCompare(b, "es"))
  ), [products]);

  const availableCategories = useMemo(() => {
    const fromProducts = products.map((product) => product.category).filter(Boolean);
    return Array.from(new Set([...categories, ...fromProducts])).sort((a, b) => a.localeCompare(b, "es"));
  }, [categories, products]);

  const visibleProducts = useMemo(() => {
    const query = search.trim().toLowerCase();

    const filtered = products.filter((product) => {
      if (query) {
        const haystack = `${product.name} ${product.category} ${product.sku ?? ""} ${product.barcode ?? ""} ${product.supplier ?? ""}`;
        if (!haystack.toLowerCase().includes(query)) return false;
      }
      if (category !== "todas" && product.category !== category) return false;

      switch (filter) {
        case "bajo":
          return product.is_active && Number(product.stock) <= Number(product.minimum_stock);
        case "sin-stock":
          return product.is_active && Number(product.stock) === 0;
        case "vencimiento":
          return product.is_active && ["soon", "expired"].includes(expiryState(product.expiry_date));
        case "inactivos":
          return !product.is_active;
        default:
          return true;
      }
    });

    return filtered.sort((a, b) => {
      switch (sort) {
        case "stock":
          return Number(a.stock) - Number(b.stock);
        case "category":
          return a.category.localeCompare(b.category, "es") || a.name.localeCompare(b.name, "es");
        case "expiry":
          return (a.expiry_date ?? "9999-12-31").localeCompare(b.expiry_date ?? "9999-12-31");
        default:
          return a.name.localeCompare(b.name, "es");
      }
    });
  }, [products, search, filter, category, sort]);

  const counters = useMemo(() => ({
    bajo: products.filter((p) => p.is_active && Number(p.stock) <= Number(p.minimum_stock)).length,
    "sin-stock": products.filter((p) => p.is_active && Number(p.stock) === 0).length,
    vencimiento: products.filter((p) => p.is_active && ["soon", "expired"].includes(expiryState(p.expiry_date))).length,
    inactivos: products.filter((p) => !p.is_active).length,
    todos: products.length,
  }), [products]);

  function openPanel(next: Panel) {
    setFeedback(null);
    setPanel(next);
    if (!next) return;

    if (next.kind === "nuevo") {
      setProductForm(defaultProductForm(currentType));
    }
    if (next.kind === "editar") {
      setProductForm({
        name: next.product.name,
        sku: next.product.sku ?? "",
        barcode: next.product.barcode ?? "",
        category: next.product.category,
        unit: next.product.unit,
        minimum_stock: String(next.product.minimum_stock),
        supplier: next.product.supplier ?? "",
        supplier_contact: next.product.supplier_contact ?? "",
        location: next.product.location ?? "",
        unit_cost: next.product.unit_cost === null ? "" : String(next.product.unit_cost),
      });
    }
    if (next.kind === "ingreso") {
      setEntryForm({
        quantity: "1",
        notes: "",
        batch_code: next.product.batch_code ?? "",
        expiry_date: next.product.expiry_date ?? "",
      });
    }
    if (next.kind === "ajuste") {
      setAdjustForm({ counted: String(next.product.stock), notes: "" });
    }
  }

  async function run(action: () => Promise<void>, successText: string) {
    setBusy(true);
    setFeedback(null);
    try {
      await action();
      setFeedback({ type: "success", text: successText });
      setPanel(null);
      router.refresh();
    } catch (error) {
      setFeedback({ type: "error", text: friendlyError(error, "No se pudo completar la operación.") });
    } finally {
      setBusy(false);
    }
  }

  function productPayload() {
    return {
      name: productForm.name.trim(),
      sku: productForm.sku.trim() || null,
      barcode: productForm.barcode.trim() || null,
      category: productForm.category.trim() || "General",
      unit: productForm.unit,
      minimum_stock: Number(productForm.minimum_stock) || 0,
      supplier: productForm.supplier.trim() || null,
      supplier_contact: productForm.supplier_contact.trim() || null,
      location: productForm.location.trim() || null,
      unit_cost: productForm.unit_cost.trim() === "" ? null : Number(productForm.unit_cost),
    };
  }

  async function submitNewProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await run(async () => {
      const supabase = createClient();
      const payload = productPayload();
      const { error } = await supabase.from("products").insert({ ...payload, stock: 0, inventory_type: currentType });
      if (error) throw error;
      // Mantiene el catálogo de categorías al día para los próximos insumos.
      await supabase.from("product_categories").insert({ name: payload.category });
    }, "Insumo creado. Ahora puedes registrar su primer ingreso de stock.");
  }

  async function submitEditProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (panel?.kind !== "editar") return;
    const productId = panel.product.id;
    await run(async () => {
      const supabase = createClient();
      const payload = productPayload();
      const { error } = await supabase.from("products").update(payload).eq("id", productId);
      if (error) throw error;
      await supabase.from("product_categories").insert({ name: payload.category });
    }, "Insumo actualizado.");
  }

  async function submitEntry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (panel?.kind !== "ingreso") return;
    const productId = panel.product.id;
    await run(async () => {
      const supabase = createClient();
      const { error } = await supabase.rpc("register_stock_entry", {
        p_product_id: productId,
        p_quantity: Number(entryForm.quantity),
        p_notes: entryForm.notes.trim() || null,
        p_batch_code: entryForm.batch_code.trim() || null,
        p_expiry_date: entryForm.expiry_date || null,
      });
      if (error) throw error;
    }, "Ingreso de stock registrado.");
  }

  async function submitAdjustment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (panel?.kind !== "ajuste") return;
    const productId = panel.product.id;
    await run(async () => {
      const supabase = createClient();
      const { error } = await supabase.rpc("register_stock_adjustment", {
        p_product_id: productId,
        p_counted_stock: Number(adjustForm.counted),
        p_notes: adjustForm.notes.trim(),
      });
      if (error) throw error;
    }, "Inventario ajustado y registrado en el historial.");
  }

  async function toggleActive(product: Product) {
    await run(async () => {
      const supabase = createClient();
      const { error } = await supabase
        .from("products")
        .update({ is_active: !product.is_active })
        .eq("id", product.id);
      if (error) throw error;
    }, product.is_active ? "Insumo desactivado." : "Insumo reactivado.");
  }

  function exportCsv() {
    downloadCsv(
      "inventario-dignidad",
      ["Insumo", "Código", "Código de barras", "Categoría", "Unidad", "Stock", "Stock mínimo",
        "Estado", "Proveedor", "Contacto proveedor", "Ubicación", "Costo unitario", "Lote", "Vencimiento"],
      visibleProducts.map((product) => [
        product.name,
        product.sku ?? "",
        product.barcode ?? "",
        product.category,
        product.unit,
        product.stock,
        product.minimum_stock,
        !product.is_active ? "Inactivo" : Number(product.stock) <= Number(product.minimum_stock) ? "Stock bajo" : "Normal",
        product.supplier ?? "",
        product.supplier_contact ?? "",
        product.location ?? "",
        product.unit_cost ?? "",
        product.batch_code ?? "",
        product.expiry_date ?? "",
      ]),
    );
  }

  /** Lista de compra: solo lo que está en o bajo el mínimo, con la cantidad sugerida. */
  function exportShoppingList() {
    const rows = products
      .filter((product) => product.is_active && Number(product.stock) <= Number(product.minimum_stock))
      .map((product) => {
        // Se sugiere reponer hasta el doble del mínimo, que es el colchón habitual.
        const suggested = Math.max(Number(product.minimum_stock) * 2 - Number(product.stock), 1);
        return [
          product.name,
          product.category,
          product.supplier ?? "",
          product.supplier_contact ?? "",
          product.stock,
          product.minimum_stock,
          Math.round(suggested * 100) / 100,
          product.unit,
        ];
      });

    if (!rows.length) {
      setFeedback({ type: "success", text: "No hay insumos bajo el mínimo: no hace falta comprar nada." });
      return;
    }

    downloadCsv(
      "lista-de-compra",
      ["Insumo", "Categoría", "Proveedor", "Contacto proveedor", "Stock actual", "Stock mínimo", "Sugerido a comprar", "Unidad"],
      rows,
    );
  }

  return (
    <div className="page-stack">
      <section className="page-heading heading-with-action">
        <div>
          <p className="eyebrow">CONTROL DE INSUMOS</p>
          <h1>Inventario</h1>
          <p>Consulta existencias, corrige datos y mantén los niveles mínimos al día.</p>
        </div>
        <div className="heading-actions">
          <button className="button button-secondary" onClick={exportShoppingList}>
            <Download size={17} /> Lista de compra
          </button>
          <button className="button button-secondary" onClick={exportCsv}>
            <Download size={17} /> Exportar
          </button>
          {isAdmin && (
            <button className="button button-primary" onClick={() => openPanel({ kind: "nuevo" })}>
              <Plus size={17} /> Nuevo insumo
            </button>
          )}
        </div>
      </section>

      {feedback && (
        <div className={`inline-message page-feedback ${feedback.type}`}>
          <span>{feedback.type === "success" ? <CheckCircle2 size={17} /> : <AlertTriangle size={17} />}</span>
          {feedback.text}
          <button className="icon-button message-close" onClick={() => setFeedback(null)} aria-label="Cerrar">
            <X size={16} />
          </button>
        </div>
      )}

      {panel?.kind === "nuevo" && (
        <ProductFormPanel
          title="Crear nuevo insumo"
          subtitle="El producto comenzará con stock cero. Luego registra su primer ingreso."
          icon={<PackagePlus size={18} />}
          form={productForm}
          setForm={setProductForm}
          categories={availableCategories}
          suppliers={availableSuppliers}
          busy={busy}
          onSubmit={submitNewProduct}
          onClose={() => setPanel(null)}
          submitLabel="Guardar insumo"
        />
      )}

      {panel?.kind === "editar" && (
        <ProductFormPanel
          title={`Editar ${panel.product.name}`}
          subtitle="El stock no se modifica aquí: usa Ingresar stock o Ajustar inventario."
          icon={<Pencil size={18} />}
          form={productForm}
          setForm={setProductForm}
          categories={availableCategories}
          suppliers={availableSuppliers}
          busy={busy}
          onSubmit={submitEditProduct}
          onClose={() => setPanel(null)}
          submitLabel="Guardar cambios"
        />
      )}

      {panel?.kind === "ingreso" && (
        <section className="panel form-panel">
          <PanelHeading
            icon={<ArrowDownLeft size={18} />}
            title={`Ingresar stock · ${panel.product.name}`}
            subtitle={`Stock actual: ${formatNumber(panel.product.stock)} ${panel.product.unit}. Para compras y reposiciones.`}
            onClose={() => setPanel(null)}
          />
          <form onSubmit={submitEntry} className="form-grid">
            <div className="form-field">
              <label htmlFor="entry-qty">Cantidad ingresada</label>
              <input
                id="entry-qty" type="number" min="0.01" step="0.01" required autoFocus
                value={entryForm.quantity}
                onChange={(event) => setEntryForm({ ...entryForm, quantity: event.target.value })}
              />
            </div>
            <div className="form-field">
              <label htmlFor="entry-batch">Lote <span className="optional-label">(opcional)</span></label>
              <input
                id="entry-batch" maxLength={60} placeholder="Ej. L-240815"
                value={entryForm.batch_code}
                onChange={(event) => setEntryForm({ ...entryForm, batch_code: event.target.value })}
              />
            </div>
            <div className="form-field">
              <label htmlFor="entry-expiry">Vencimiento <span className="optional-label">(opcional)</span></label>
              <input
                id="entry-expiry" type="date" min={todayISO()}
                value={entryForm.expiry_date}
                onChange={(event) => setEntryForm({ ...entryForm, expiry_date: event.target.value })}
              />
            </div>
            <div className="form-field form-field-wide">
              <label htmlFor="entry-note">Observación <span className="optional-label">(opcional)</span></label>
              <input
                id="entry-note" maxLength={300} placeholder="Ej. Compra a proveedor, factura 1234"
                value={entryForm.notes}
                onChange={(event) => setEntryForm({ ...entryForm, notes: event.target.value })}
              />
            </div>
            <div className="form-actions">
              <button type="button" className="button button-secondary" onClick={() => setPanel(null)}>Cancelar</button>
              <button type="submit" className="button button-primary" disabled={busy}>
                {busy ? "Registrando…" : "Confirmar ingreso"}
              </button>
            </div>
          </form>
        </section>
      )}

      {panel?.kind === "ajuste" && (
        <section className="panel form-panel">
          <PanelHeading
            icon={<SlidersHorizontal size={18} />}
            title={`Ajustar inventario · ${panel.product.name}`}
            subtitle="Para cuadrar el sistema con el conteo físico. Queda registrado en el historial."
            onClose={() => setPanel(null)}
          />
          <form onSubmit={submitAdjustment} className="form-grid">
            <div className="form-field">
              <label htmlFor="adjust-current">Stock según el sistema</label>
              <input id="adjust-current" value={`${formatNumber(panel.product.stock)} ${panel.product.unit}`} readOnly disabled />
            </div>
            <div className="form-field">
              <label htmlFor="adjust-counted">Stock contado físicamente</label>
              <input
                id="adjust-counted" type="number" min="0" step="0.01" required autoFocus
                value={adjustForm.counted}
                onChange={(event) => setAdjustForm({ ...adjustForm, counted: event.target.value })}
              />
            </div>
            <div className="form-field form-field-wide">
              <label htmlFor="adjust-note">Motivo del ajuste</label>
              <input
                id="adjust-note" required minLength={3} maxLength={300}
                placeholder="Ej. Conteo mensual, se encontraron 2 cajas rotas"
                value={adjustForm.notes}
                onChange={(event) => setAdjustForm({ ...adjustForm, notes: event.target.value })}
              />
            </div>
            {Number(adjustForm.counted) !== Number(panel.product.stock) && (
              <div className="form-field form-field-wide">
                <div className="adjust-preview">
                  Diferencia:{" "}
                  <strong className={Number(adjustForm.counted) > Number(panel.product.stock) ? "positive" : "negative"}>
                    {Number(adjustForm.counted) > Number(panel.product.stock) ? "+" : "−"}
                    {formatNumber(Math.abs(Number(adjustForm.counted) - Number(panel.product.stock)))} {panel.product.unit}
                  </strong>
                </div>
              </div>
            )}
            <div className="form-actions">
              <button type="button" className="button button-secondary" onClick={() => setPanel(null)}>Cancelar</button>
              <button type="submit" className="button button-primary" disabled={busy}>
                {busy ? "Ajustando…" : "Confirmar ajuste"}
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="panel inventory-panel">
        <div className="list-toolbar">
          <div>
            <h2>Listado de insumos</h2>
            <p>{visibleProducts.length} de {products.length} productos</p>
          </div>
          <div className="history-controls">
            <div className="search-box">
              <Search size={17} />
              <input
                type="search"
                placeholder="Nombre, código, categoría o proveedor"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
            <select aria-label="Filtrar por categoría" value={category} onChange={(event) => setCategory(event.target.value)}>
              <option value="todas">Todas las categorías</option>
              {availableCategories.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
            <select aria-label="Ordenar por" value={sort} onChange={(event) => setSort(event.target.value as SortKey)}>
              <option value="name">Orden alfabético</option>
              <option value="stock">Menor stock primero</option>
              <option value="category">Por categoría</option>
              <option value="expiry">Vencimiento más próximo</option>
            </select>
          </div>
        </div>

        <div className="filter-chips" role="group" aria-label="Filtros rápidos">
          {(Object.keys(FILTER_LABELS) as Filter[]).map((item) => (
            <button
              key={item}
              type="button"
              className={`filter-chip ${filter === item ? "active" : ""}`}
              onClick={() => setFilter(item)}
            >
              {FILTER_LABELS[item]}
              <span>{counters[item]}</span>
            </button>
          ))}
        </div>

        {visibleProducts.length ? (
          <div className="table-wrap">
            <table className="inventory-table">
              <thead>
                <tr>
                  <th>Insumo</th>
                  <th>Categoría</th>
                  <th>Stock</th>
                  <th>Mínimo</th>
                  <th>Vencimiento</th>
                  <th>Estado</th>
                  {isAdmin && <th className="actions-column">Acciones</th>}
                </tr>
              </thead>
              <tbody>
                {visibleProducts.map((product) => {
                  const low = Number(product.stock) <= Number(product.minimum_stock);
                  const expiry = expiryState(product.expiry_date);

                  return (
                    <tr key={product.id} className={product.is_active ? "" : "row-inactive"}>
                      <td data-label="Insumo">
                        <div className="product-cell">
                          <div className="product-symbol"><Package size={17} /></div>
                          <div>
                            <strong>{product.name}</strong>
                            <span>
                              {product.sku || product.barcode || "Sin código"}
                              {product.location ? ` · ${product.location}` : ""}
                              {product.unit_cost !== null ? ` · ${formatCurrency(product.unit_cost)}` : ""}
                            </span>
                            {(product.supplier || product.supplier_contact) && (
                              <span className="supplier-line">
                                {product.supplier}
                                {product.supplier && product.supplier_contact ? " · " : ""}
                                {product.supplier_contact}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td data-label="Categoría">{product.category}</td>
                      <td data-label="Stock">
                        <strong>{formatNumber(product.stock)}</strong>{" "}
                        <span className="unit-muted">{product.unit}</span>
                      </td>
                      <td data-label="Mínimo">
                        {formatNumber(product.minimum_stock)} <span className="unit-muted">{product.unit}</span>
                      </td>
                      <td data-label="Vencimiento">
                        {product.expiry_date ? (
                          <span className={`expiry-cell ${expiry}`}>
                            <CalendarClock size={13} />
                            <span>
                              {formatDate(product.expiry_date)}
                              <small>{expiryLabel(product.expiry_date)}</small>
                            </span>
                          </span>
                        ) : <span className="unit-muted">—</span>}
                      </td>
                      <td data-label="Estado">
                        {!product.is_active
                          ? <span className="status-pill inactive">Inactivo</span>
                          : Number(product.stock) === 0
                            ? <span className="status-pill low"><AlertTriangle size={13} /> Sin stock</span>
                            : low
                              ? <span className="status-pill warning"><AlertTriangle size={13} /> Stock bajo</span>
                              : <span className="status-pill normal"><CheckCircle2 size={13} /> Normal</span>}
                      </td>
                      {isAdmin && (
                        <td data-label="Acciones" className="actions-column">
                          <div className="row-actions">
                            <button
                              className="icon-button" title="Editar insumo" aria-label={`Editar ${product.name}`}
                              onClick={() => openPanel({ kind: "editar", product })}
                            >
                              <Pencil size={16} />
                            </button>
                            <button
                              className="icon-button" title="Ingresar stock" aria-label={`Ingresar stock de ${product.name}`}
                              onClick={() => openPanel({ kind: "ingreso", product })}
                              disabled={!product.is_active}
                            >
                              <ArrowDownLeft size={16} />
                            </button>
                            <button
                              className="icon-button" title="Ajustar inventario" aria-label={`Ajustar inventario de ${product.name}`}
                              onClick={() => openPanel({ kind: "ajuste", product })}
                            >
                              <SlidersHorizontal size={16} />
                            </button>
                            <button
                              className="icon-button"
                              title={product.is_active ? "Desactivar insumo" : "Reactivar insumo"}
                              aria-label={`${product.is_active ? "Desactivar" : "Reactivar"} ${product.name}`}
                              onClick={() => toggleActive(product)}
                              disabled={busy}
                            >
                              {product.is_active ? <EyeOff size={16} /> : <Eye size={16} />}
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state">
            <div className="empty-icon"><Search size={21} /></div>
            <strong>No encontramos insumos</strong>
            <span>Prueba con otro nombre, categoría o quita los filtros.</span>
            {(filter !== "todos" || category !== "todas" || search) && (
              <button
                className="button button-secondary"
                onClick={() => { setFilter("todos"); setCategory("todas"); setSearch(""); }}
              >
                <ArrowUpDown size={16} /> Quitar filtros
              </button>
            )}
          </div>
        )}
      </section>

      {!isAdmin && (
        <p className="permission-note">
          Puedes consultar y exportar el inventario, y registrar retiros desde el panel principal.
          Las reposiciones y correcciones las gestiona administración.
        </p>
      )}
    </div>
  );
}

function PanelHeading({
  icon, title, subtitle, onClose,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  onClose: () => void;
}) {
  return (
    <div className="panel-heading">
      <div>
        <div className="panel-icon">{icon}</div>
        <h2>{title}</h2>
        <p>{subtitle}</p>
      </div>
      <button className="icon-button" onClick={onClose} aria-label="Cerrar">
        <X size={19} />
      </button>
    </div>
  );
}

type ProductForm = typeof emptyProductForm;

function ProductFormPanel({
  title, subtitle, icon, form, setForm, categories, suppliers, busy, onSubmit, onClose, submitLabel,
}: {
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  form: ProductForm;
  setForm: (form: ProductForm) => void;
  categories: string[];
  suppliers: string[];
  busy: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onClose: () => void;
  submitLabel: string;
}) {
  return (
    <section className="panel form-panel">
      <PanelHeading icon={icon} title={title} subtitle={subtitle} onClose={onClose} />
      <form onSubmit={onSubmit} className="form-grid">
        <div className="form-field form-field-wide">
          <label htmlFor="p-name">Nombre del insumo</label>
          <input
            id="p-name" required maxLength={120} autoFocus placeholder="Ej. Guantes de nitrilo M"
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
        </div>
        <div className="form-field">
          <label htmlFor="p-sku">Código interno <span className="optional-label">(opcional)</span></label>
          <input
            id="p-sku" maxLength={60} placeholder="Ej. GNT-M-001"
            value={form.sku}
            onChange={(event) => setForm({ ...form, sku: event.target.value })}
          />
        </div>
        <div className="form-field">
          <label htmlFor="p-barcode">Código de barras <span className="optional-label">(opcional)</span></label>
          <input
            id="p-barcode" maxLength={60} inputMode="numeric" placeholder="Escanea el código del envase"
            value={form.barcode}
            onChange={(event) => setForm({ ...form, barcode: event.target.value })}
          />
        </div>
        <div className="form-field">
          <label htmlFor="p-category">Categoría</label>
          <input
            id="p-category" list="categorias" maxLength={80} required placeholder="Ej. Odontología"
            value={form.category}
            onChange={(event) => setForm({ ...form, category: event.target.value })}
          />
          <datalist id="categorias">
            {categories.map((item) => <option key={item} value={item} />)}
          </datalist>
        </div>
        <div className="form-field">
          <label htmlFor="p-unit">Unidad de control</label>
          <select id="p-unit" value={form.unit} onChange={(event) => setForm({ ...form, unit: event.target.value })}>
            {UNITS.map((unit) => <option key={unit} value={unit}>{unit}</option>)}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="p-min">Stock mínimo</label>
          <input
            id="p-min" type="number" min="0" step="0.01" required
            value={form.minimum_stock}
            onChange={(event) => setForm({ ...form, minimum_stock: event.target.value })}
          />
        </div>
        <div className="form-field">
          <label htmlFor="p-supplier">Proveedor <span className="optional-label">(opcional)</span></label>
          <input
            id="p-supplier" list="proveedores" maxLength={120} placeholder="Ej. Dental Chile"
            value={form.supplier}
            onChange={(event) => setForm({ ...form, supplier: event.target.value })}
          />
          <datalist id="proveedores">
            {suppliers.map((item) => <option key={item} value={item} />)}
          </datalist>
        </div>
        <div className="form-field">
          <label htmlFor="p-contact">Contacto del proveedor <span className="optional-label">(opcional)</span></label>
          <input
            id="p-contact" maxLength={300} placeholder="Ej. Vendedor Pedro +56 9 1234 5678"
            value={form.supplier_contact}
            onChange={(event) => setForm({ ...form, supplier_contact: event.target.value })}
          />
        </div>
        <div className="form-field">
          <label htmlFor="p-location">Ubicación <span className="optional-label">(opcional)</span></label>
          <input
            id="p-location" maxLength={120} placeholder="Ej. Bodega estante 2 / Box 3"
            value={form.location}
            onChange={(event) => setForm({ ...form, location: event.target.value })}
          />
        </div>
        <div className="form-field">
          <label htmlFor="p-cost">Costo unitario <span className="optional-label">(opcional)</span></label>
          <input
            id="p-cost" type="number" min="0" step="1" placeholder="Ej. 4500"
            value={form.unit_cost}
            onChange={(event) => setForm({ ...form, unit_cost: event.target.value })}
          />
        </div>
        <div className="form-actions">
          <button type="button" className="button button-secondary" onClick={onClose}>Cancelar</button>
          <button type="submit" className="button button-primary" disabled={busy}>
            {busy ? "Guardando…" : submitLabel}
          </button>
        </div>
      </form>
    </section>
  );
}
