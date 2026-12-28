import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./index.css";
import { registerShopServiceWorker } from "./pwa";
import { preloadLaterViewsWhenQuiet } from "./ui/laterView";
import { finishMiniAppLaunch, launchMiniApp, prepareMiniAppLaunch } from "./hosts/miniapp";
import { signOutShopCustomer } from "./account/shop-customer/session";

const root = document.getElementById("root");
if (root === null) throw new Error("missing #root");
const reactRoot = createRoot(root);
const renderApp = () => reactRoot.render(<StrictMode><App /></StrictMode>);
const telegramLaunch = prepareMiniAppLaunch(window);

// The page fetches its stylesheet ahead without waiting for it (vite.config.ts).
// It is turned on here, and the real screen replaces the waiting picture only
// once it is in force: a bare page never shows. Development has no such link.
const styles = document.querySelector<HTMLLinkElement>("link#shop-styles");
if (styles === null) start();
else {
  const drawOnce = () => { styles.onload = styles.onerror = null; start(); };
  styles.onload = styles.onerror = drawOnce;
  styles.rel = "stylesheet";
}

function start() {
  if (telegramLaunch.kind === "browser") renderApp();
  else {
    const russian = /^\/ru(?:\/|$)/.test(window.location.pathname);
    const screen = (reason?: "owner_conflict" | "unavailable", logoutError = false) => reactRoot.render(
      <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-4 p-6 text-center">
        <h1 className="text-xl font-semibold">HSK AI SHOP</h1>
        <p role={reason ? "alert" : "status"}>{reason
          ? reason === "owner_conflict"
            ? russian ? "Открыт другой аккаунт. Для защиты данных сначала выйдите из него." : "Ҳисоби дигар кушода аст. Барои ҳифзи маълумот аввал аз он бароед."
            : russian ? "Не удалось проверить вход Telegram. Закройте и откройте мини-приложение заново." : "Воридшавии Telegram санҷида нашуд. Барномаро пӯшед ва аз нав кушоед."
          : russian ? "Проверяем вход Telegram…" : "Воридшавии Telegram санҷида мешавад…"}</p>
        {reason && <button type="button" className="rounded-md border p-3" onClick={async () => {
          // Explicit user-controlled local sign-out. Never silently switch the
          // old browser owner, and never mount private content before success.
          if (await signOutShopCustomer()) {
            finishMiniAppLaunch(window, russian ? "/ru/auth" : "/auth");
            renderApp();
          } else screen(reason, true);
        }}>{russian ? "Выйти из SHOP" : "Аз SHOP баромадан"}</button>}
        {logoutError && <p role="alert">{russian ? "Не удалось выйти. Попробуйте ещё раз." : "Баромада натавонистем. Боз кӯшиш кунед."}</p>}
      </main>,
    );
    screen();
    // Outside React effects: StrictMode, route changes and rerenders cannot
    // submit the one-use proof twice. No private API is mounted before this.
    void launchMiniApp(telegramLaunch.proof, russian).then((result) => {
      if (!result.ok) { screen(result.reason); return; }
      finishMiniAppLaunch(window, result.destination);
      renderApp();
    });
  }
}

// No install-time prefetch or permission prompt. Defer registration until the
// storefront has painted; operator entry doesn't need an install worker.
const storefront = !/^\/(?:ru\/)?admin(?:\/|$)/.test(window.location.pathname);
if (storefront) preloadLaterViewsWhenQuiet();
if (import.meta.env.PROD && storefront) {
  const register = () => window.setTimeout(() => { void registerShopServiceWorker(); }, 900);
  if (document.readyState === "complete") register();
  else window.addEventListener("load", register, { once: true });
}
