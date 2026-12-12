import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import basicSsl from "@vitejs/plugin-basic-ssl";

// Tailwind v4 dipasang sebagai plugin Vite (tidak perlu tailwind.config.js).
// "npm run dev:https" menyalakan HTTPS + host jaringan, karena kamera langsung
// (getUserMedia) hanya berjalan di secure context (localhost atau HTTPS) —
// dipakai untuk menguji dari HP lewat jaringan lokal.
const useHttps = process.env.npm_lifecycle_event === "dev:https";

export default defineConfig({
  plugins: [react(), tailwindcss(), ...(useHttps ? [basicSsl()] : [])],
  server: useHttps ? { host: true } : undefined,
});
