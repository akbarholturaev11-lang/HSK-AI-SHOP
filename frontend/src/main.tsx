import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./index.css";
import { registerShopServiceWorker } from "./pwa";

const root = document.getElementById("root");
if (root === null) throw new Error("missing #root");
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// No install-time prefetch or permission prompt. Defer registration until the
// storefront has painted; operator entry doesn't need an install worker.
if (import.meta.env.PROD && !/^\/(?:ru\/)?admin(?:\/|$)/.test(window.location.pathname)) {
  const register = () => window.setTimeout(() => { void registerShopServiceWorker(); }, 900);
  if (document.readyState === "complete") register();
  else window.addEventListener("load", register, { once: true });
}
