import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Inventario | Clínica Dignidad",
  description: "Control interno de insumos y movimientos de inventario de Clínica Dignidad.",
  applicationName: "Inventario Clínica Dignidad",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "Inventario CD" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#202239",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es">
      <body>{children}</body>
    </html>
  );
}
