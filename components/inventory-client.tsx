"use client";

import { FormEvent, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowDownLeft, CheckCircle2, PackagePlus, Plus, Search, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { Product, UserRole } from "@/lib/types";

function fmt(value: number) {
  return new Intl.NumberFormat("es-CL", { maximumFractionDigits: 2 }).format(Number(value));
}

export function InventoryClient({ products, role }: { products: Product[]; role: UserRole }) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [showProductForm, setShowProductForm] = useState(false);
  const [showEntryForm, setShowEntryForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [productForm, setProductForm] = useState({ name: "", sku: "", category: "Odontología", unit: "unidad", minimum_stock: "0" });
  const [entryForm, setEntryForm] = useState({ product_id: "", quantity: "1", notes: "" });
  const isAdmin = role === "admin";

  const visibleProducts = useMemo(() => products.filter((item) => {
    const text = `${item.name} ${item.category} ${item.sku ?? ""}`.toLowerCase();
    return text.includes(search.toLowerCase());
  }), [products, search]);

  async function addProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const supabase = createClient();
      const { error } = await supabase.from("products").insert({
        name: productForm.name.trim(),
        sku: productForm.sku.trim() || null,
        category: productForm.category.trim() || "General",
        unit: productForm.unit,
        minimum_stock: Number(productForm.minimum_stock),
        stock: 0,
      });
      if (error) throw error;
      setFeedback({ type: "success", text: "Insumo creado correctamente." });
      setProductForm({ name: "", sku: "", category: "Odontología", unit: "unidad", minimum_stock: "0" });
      setShowProductForm(false);
      router.refresh();
    } catch (error) {
      setFeedback({ type: "error", text: error instanceof Error ? error.message : "No se pudo crear el insumo." });
    } finally {
      setBusy(false);
    }
  }

  async function addStock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("register_stock_entry", {
        p_product_id: entryForm.product_id,
        p_quantity: Number(entryForm.quantity),
        p_notes: entryForm.notes.trim() || null,
      });
      if (error) throw error;
      setFeedback({ type: "success", text: "Ingreso de stock registrado correctamente." });
      setEntryForm({ product_id: "", quantity: "1", notes: "" });
      setShowEntryForm(false);
      router.refresh();
    } catch (error) {
      setFeedback({ type: "error", text: error instanceof Error ? error.message : "No se pudo ingresar el stock." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page-stack">
      <section className="page-heading heading-with-action">
        <div><p className="eyebrow">CONTROL DE INSUMOS</p><h1>Inventario</h1><p>Consulta las existencias y revisa los niveles mínimos de cada producto.</p></div>
        {isAdmin && <div className="heading-actions"><button className="button button-secondary" onClick={() => { setShowEntryForm(true); setShowProductForm(false); }}><ArrowDownLeft size={17} /> Ingresar stock</button><button className="button button-primary" onClick={() => { setShowProductForm(true); setShowEntryForm(false); }}><Plus size={17} /> Nuevo insumo</button></div>}
      </section>

      {feedback && <div className={`inline-message page-feedback ${feedback.type}`}><span>{feedback.type === "success" ? <CheckCircle2 size={17} /> : <AlertTriangle size={17} />}</span>{feedback.text}<button className="icon-button message-close" onClick={() => setFeedback(null)} aria-label="Cerrar"><X size={16} /></button></div>}

      {showProductForm && isAdmin && <section className="panel form-panel"><div className="panel-heading"><div><div className="panel-icon"><PackagePlus size={18} /></div><h2>Crear nuevo insumo</h2><p>El producto comenzará con stock cero.</p></div><button className="icon-button" onClick={() => setShowProductForm(false)} aria-label="Cerrar"><X size={19} /></button></div><form onSubmit={addProduct} className="form-grid"><div className="form-field"><label htmlFor="p-name">Nombre del insumo</label><input id="p-name" required maxLength={120} placeholder="Ej. Guantes de nitrilo M" value={productForm.name} onChange={(e) => setProductForm({ ...productForm, name: e.target.value })} /></div><div className="form-field"><label htmlFor="p-sku">Código interno <span className="optional-label">(opcional)</span></label><input id="p-sku" maxLength={60} placeholder="Ej. GNT-M-001" value={productForm.sku} onChange={(e) => setProductForm({ ...productForm, sku: e.target.value })} /></div><div className="form-field"><label htmlFor="p-category">Categoría</label><input id="p-category" maxLength={80} placeholder="Ej. Odontología" value={productForm.category} onChange={(e) => setProductForm({ ...productForm, category: e.target.value })} /></div><div className="form-field"><label htmlFor="p-unit">Unidad de control</label><select id="p-unit" value={productForm.unit} onChange={(e) => setProductForm({ ...productForm, unit: e.target.value })}><option>unidad</option><option>caja</option><option>paquete</option><option>frasco</option><option>jeringa</option><option>rollo</option><option>bolsa</option><option>litro</option><option>ml</option><option>par</option></select></div><div className="form-field"><label htmlFor="p-min">Stock mínimo</label><input id="p-min" type="number" min="0" step="0.01" required value={productForm.minimum_stock} onChange={(e) => setProductForm({ ...productForm, minimum_stock: e.target.value })} /></div><div className="form-actions"><button type="button" className="button button-secondary" onClick={() => setShowProductForm(false)}>Cancelar</button><button type="submit" className="button button-primary" disabled={busy}>{busy ? "Guardando…" : "Guardar insumo"}</button></div></form></section>}

      {showEntryForm && isAdmin && <section className="panel form-panel"><div className="panel-heading"><div><div className="panel-icon"><ArrowDownLeft size={18} /></div><h2>Registrar ingreso de stock</h2><p>Para compras, reposiciones o ajustes de entrada.</p></div><button className="icon-button" onClick={() => setShowEntryForm(false)} aria-label="Cerrar"><X size={19} /></button></div><form onSubmit={addStock} className="form-grid"><div className="form-field form-field-wide"><label htmlFor="entry-product">Producto</label><select id="entry-product" value={entryForm.product_id} onChange={(e) => setEntryForm({ ...entryForm, product_id: e.target.value })} required><option value="">Selecciona un producto</option>{products.filter((product) => product.is_active).map((product) => <option key={product.id} value={product.id}>{product.name} · Stock actual: {fmt(Number(product.stock))} {product.unit}</option>)}</select></div><div className="form-field"><label htmlFor="entry-qty">Cantidad ingresada</label><input id="entry-qty" type="number" min="0.01" step="0.01" required value={entryForm.quantity} onChange={(e) => setEntryForm({ ...entryForm, quantity: e.target.value })} /></div><div className="form-field"><label htmlFor="entry-note">Observación <span className="optional-label">(opcional)</span></label><input id="entry-note" maxLength={300} placeholder="Ej. Compra a proveedor" value={entryForm.notes} onChange={(e) => setEntryForm({ ...entryForm, notes: e.target.value })} /></div><div className="form-actions"><button type="button" className="button button-secondary" onClick={() => setShowEntryForm(false)}>Cancelar</button><button type="submit" className="button button-primary" disabled={busy || products.length === 0}>{busy ? "Registrando…" : "Confirmar ingreso"}</button></div></form></section>}

      <section className="panel inventory-panel">
        <div className="list-toolbar"><div><h2>Listado de insumos</h2><p>{products.length} productos registrados</p></div><div className="search-box"><Search size={17} /><input type="search" placeholder="Buscar por nombre o categoría" value={search} onChange={(e) => setSearch(e.target.value)} /></div></div>
        {visibleProducts.length ? <div className="table-wrap"><table><thead><tr><th>Insumo</th><th>Categoría</th><th>Stock actual</th><th>Stock mínimo</th><th>Estado</th></tr></thead><tbody>{visibleProducts.map((product) => {
          const low = Number(product.stock) <= Number(product.minimum_stock);
          return <tr key={product.id}><td><div className="product-cell"><div className="product-symbol"><PackagePlus size={17} /></div><div><strong>{product.name}</strong><span>{product.sku || "Sin código"}</span></div></div></td><td>{product.category}</td><td><strong>{fmt(Number(product.stock))}</strong> <span className="unit-muted">{product.unit}</span></td><td>{fmt(Number(product.minimum_stock))} <span className="unit-muted">{product.unit}</span></td><td>{!product.is_active ? <span className="status-pill inactive">Inactivo</span> : low ? <span className="status-pill low"><AlertTriangle size={13} /> Stock bajo</span> : <span className="status-pill normal"><CheckCircle2 size={13} /> Normal</span>}</td></tr>;
        })}</tbody></table></div> : <div className="empty-state"><div className="empty-icon"><Search size={21} /></div><strong>No encontramos productos</strong><span>Prueba con otro nombre o categoría.</span></div>}
      </section>
      {!isAdmin && <p className="permission-note">Puedes consultar el inventario y registrar retiros desde el panel principal. Las reposiciones son gestionadas por administración.</p>}
    </div>
  );
}
