import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// `vite build --mode pages` makes the copy for GitHub Pages: relative paths, and bookings kept in the browser
export default defineConfig(({ mode }) => ({
  base: mode === "pages" ? "./" : "/",
  plugins: [react()],
  server: { proxy: { "/api": { target: "http://127.0.0.1:4181", changeOrigin: false } } },
  build: { outDir: mode === "pages" ? "dist-pages" : "dist", target: "es2022", chunkSizeWarningLimit: 1400, assetsInlineLimit: 2048 },
}));
