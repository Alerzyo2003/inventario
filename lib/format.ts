import { EXPIRY_WARNING_DAYS } from "@/lib/types";

const numberFormatter = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 2 });
const dateTimeFormatter = new Intl.DateTimeFormat("es-CL", { dateStyle: "medium", timeStyle: "short" });
const dateFormatter = new Intl.DateTimeFormat("es-CL", { dateStyle: "medium" });
const currencyFormatter = new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 });

export function formatNumber(value: number | string | null | undefined) {
  const amount = Number(value);
  return numberFormatter.format(Number.isFinite(amount) ? amount : 0);
}

export function formatDateTime(value: string) {
  return dateTimeFormatter.format(new Date(value));
}

export function formatDate(value: string | null) {
  if (!value) return "—";
  // Las fechas `date` de Postgres llegan sin zona: se fija mediodía UTC para
  // que no se corran un día al convertirlas a horario de Chile.
  return dateFormatter.format(new Date(`${value}T12:00:00`));
}

export function formatCurrency(value: number | null) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "—";
  return currencyFormatter.format(Number(value));
}

export function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

/** Días que faltan para el vencimiento. Negativo si ya venció. */
export function daysUntil(date: string | null) {
  if (!date) return null;
  const target = new Date(`${date}T12:00:00`).getTime();
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  return Math.round((target - today.getTime()) / 86_400_000);
}

export type ExpiryState = "none" | "ok" | "soon" | "expired";

export function expiryState(date: string | null): ExpiryState {
  const days = daysUntil(date);
  if (days === null) return "none";
  if (days < 0) return "expired";
  if (days <= EXPIRY_WARNING_DAYS) return "soon";
  return "ok";
}

export function expiryLabel(date: string | null) {
  const days = daysUntil(date);
  if (days === null) return "Sin vencimiento";
  if (days < 0) return `Vencido hace ${formatNumber(Math.abs(days))} días`;
  if (days === 0) return "Vence hoy";
  if (days === 1) return "Vence mañana";
  return `Vence en ${formatNumber(days)} días`;
}

/**
 * Genera y descarga un CSV compatible con Excel en español:
 * separador `;` y BOM para que respete los acentos.
 */
export function downloadCsv(filename: string, headers: string[], rows: (string | number | null)[][]) {
  const escape = (value: string | number | null) => {
    const text = value === null || value === undefined ? "" : String(value);
    return /[";\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const content = [headers, ...rows].map((row) => row.map(escape).join(";")).join("\r\n");
  const blob = new Blob([`﻿${content}`], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${filename}-${todayISO()}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
