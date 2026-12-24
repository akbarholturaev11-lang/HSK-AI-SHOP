// C11 on the /auth page: accept the two documents, pick Google or Telegram,
// continue on HSK AI and come back. Nothing is sent before the person chooses.
import { useEffect, useState } from "react";
import type { Lang } from "../../locales";
import {
  C11EntrySheet, chooseC11Provider, createC11EntryState, setC11PrivacyChecked, setC11TermsChecked,
  type C11Document, type C11Provider,
} from "../entry";
import { LegalDocument } from "./LegalDocument";
import type { SignInNotice } from "./notice";
import { acceptShopDocuments, startShopSignIn, type ShopSignInDocuments } from "./session";

const copy = {
  tj: {
    failed: "Воридшавӣ анҷом нашуд. Боз кӯшиш кунед.",
    documents: "Барои ворид шудан аввал ҳар ду ҳуҷҷатро қабул кунед.",
    switch: "Дар ин браузер ҳисоби дигар кушода аст. Аввал аз он бароед.",
    documents_changed: "Ҳуҷҷатҳо нав шуданд. Онҳоро аз нав бинед ва қабул кунед.",
    unavailable: "Пайваст нашуд. Интернетро санҷед ва боз кӯшиш кунед.",
  },
  ru: {
    failed: "Вход не завершён. Попробуйте ещё раз.",
    documents: "Чтобы войти, сначала примите оба документа.",
    switch: "В этом браузере открыт другой аккаунт. Сначала выйдите из него.",
    documents_changed: "Документы обновились. Просмотрите и примите их снова.",
    unavailable: "Не удалось подключиться. Проверьте интернет и попробуйте снова.",
  },
} as const;

const inAppBrowser = () => typeof navigator !== "undefined" && /Instagram|FBAN|FBAV|FB_IAB/i.test(navigator.userAgent);

export function ShopSignIn({ lang, documents, knownOwner, returnPath, notice, refreshSession, leave }: {
  lang: Lang;
  documents: ShopSignInDocuments;
  /** Already signed in, only the documents are missing. */
  knownOwner: boolean;
  returnPath: string;
  notice?: SignInNotice | undefined;
  refreshSession: () => void;
  leave?: (url: string) => void;
}) {
  const fresh = () => createC11EntryState({
    knownOwner, isInstagramWebView: inAppBrowser(), returnPath,
    docs: { ...documents, missingTerms: true, missingPrivacy: true },
  });
  const [state, setState] = useState(fresh);
  const [busy, setBusy] = useState(false);
  const [reading, read] = useState<C11Document>();
  const [message, say] = useState<keyof typeof copy.tj | undefined>(notice);

  // Back from HSK AI can restore this page exactly as it was left.
  useEffect(() => {
    const restored = (event: PageTransitionEvent) => { if (event.persisted) setBusy(false); };
    window.addEventListener("pageshow", restored);
    return () => window.removeEventListener("pageshow", restored);
  }, []);

  const choose = async (method: C11Provider) => {
    const next = chooseC11Provider(state, method);
    setState(next);
    if (busy || next.mode !== "full_provider_and_docs" || next.blockedReason) return;
    setBusy(true);
    say(undefined);
    const started = await startShopSignIn({ method, returnPath: next.returnPath, documents });
    if (started.ok) { (leave ?? ((url) => window.location.assign(url)))(started.url); return; }
    setBusy(false);
    say(started.reason);
    if (started.reason === "documents_changed") { setState(fresh()); refreshSession(); }
  };
  const accept = async () => {
    if (busy) return;
    setBusy(true);
    say(undefined);
    const accepted = await acceptShopDocuments(documents);
    setBusy(false);
    if (!accepted) say("unavailable");
    refreshSession();
  };

  if (reading) return <LegalDocument lang={lang} document={reading} onBack={() => read(undefined)}
    requiredVersion={reading === "terms" ? documents.termsVersion : documents.privacyVersion} />;
  const prefix = lang === "ru" ? "/ru" : "";
  return <div data-shop-sign-in>
    {message && <p role="alert" className="mx-auto max-w-[360px] rounded-md bg-cinnabar-soft px-4 py-3 text-center text-[14px] leading-5 text-cinnabar-dark">{copy[lang][message]}</p>}
    <C11EntrySheet locale={lang} state={state} busy={busy}
      shopOrigin={typeof window === "undefined" ? "https://shop.hskai.app" : window.location.origin}
      termsHref={`${prefix}/legal/terms`} privacyHref={`${prefix}/legal/privacy`} onOpenDocument={read}
      onToggleTerms={(checked) => setState((s) => setC11TermsChecked(s, checked))}
      onTogglePrivacy={(checked) => setState((s) => setC11PrivacyChecked(s, checked))}
      onSelectProvider={(method) => void choose(method)} onConfirmDocsOnly={() => void accept()}
      {...(state.mode === "instagram_open_in_browser" ? { onBack: () => setState(fresh()) } : {})} />
  </div>;
}
