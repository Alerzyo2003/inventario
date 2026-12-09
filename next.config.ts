import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // El acceso LAN se realizará por este nombre local y no por la IP directa.
  allowedDevOrigins: [
  "192.168.100.53",
  "inventario.clinicadignidad.test"
],
};

export default nextConfig;
