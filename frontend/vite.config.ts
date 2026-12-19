import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Local development: the page and the API share one origin
  // (SHOP_ORIGIN http://localhost:5173), so the owner cookie and the
  // same-origin write check work as in production. `npm run dev -w backend`
  // serves the Worker on 8787.
  server: {
    port: 5173,
    strictPort: true,
    proxy: { "/api": "http://127.0.0.1:8787" },
  },
});
