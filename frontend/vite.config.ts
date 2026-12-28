import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// A stylesheet holds back everything the page shows, in WebKit even from the
// end of <body>. The waiting picture (backend/src/seo/first-paint.ts) carries
// its own few rules, so the Shop's stylesheet is only fetched ahead here;
// src/main.tsx turns it on and draws the real screen after it.
const stylesheetNeverBlocks: Plugin = {
  name: "stylesheet-never-blocks",
  apply: "build",
  transformIndexHtml: {
    order: "post",
    handler(html) {
      if (html.match(/<link rel="stylesheet"/g)?.length !== 1 || !html.includes('<div id="root"></div>')) throw new Error("index.html changed: check the first paint");
      return html.replace('<link rel="stylesheet"', '<link rel="preload" as="style" id="shop-styles"');
    },
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss(), stylesheetNeverBlocks],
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
