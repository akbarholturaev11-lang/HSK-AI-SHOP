// Step 7.8: C11.2 shared HSK AI account entry sheet (PLAN §3A, ID-01/02/07).
// Strictly TJ first, RU second copy. Uses only approved G0-07 palette tokens.
import type { MouseEvent } from "react";
import type { Lang } from "../../locales";
import { Button } from "../../ui";
import { EntryLayout, ProviderButton } from "./EntryLayout";
import {
  areRequiredDocsChecked,
  buildSafeInstagramExternalUrl,
  type C11EntryState,
  type C11Provider,
} from "./state";

type DocumentLine = readonly [before: string, link: string, after: string];
const C11_COPY = {
  tj: {
    titleFull: "Ворид шудан",
    titleDocsOnly: "Як қадам монд",
    titleInstagram: "Дар браузер кушоед",
    subtitleFirstUse: "Як ҳисоб барои HSK AI ва SHOP. Агар ҳисоб надошта бошед, онро месозем.",
    subtitleDocsOnly: "Шумо бо HSK AI ворид шудед. Барои идома ҳуҷҷатҳоро тасдиқ кунед.",
    subtitleInstagram: "Воридшавӣ бо Google дар дохили Instagram кор намекунад. Саҳифаро дар Safari ё Chrome кушоед.",
    terms: ["", "Шартҳои истифода", "ро қабул мекунам."] as DocumentLine,
    privacy: ["Бо ", "сиёсати махфият", " шинос шудам."] as DocumentLine,
    googleBtn: "Бо Google идома додан",
    telegramBtn: "Бо Telegram идома додан",
    continueBtn: "Идома додан",
    openInBrowserBtn: "Дар браузер кушодан",
    backBtn: "Бозгашт",
    returnHint: "Моли интихобшуда нигоҳ дошта мешавад.",
    missingDocsHint: "Аввал ҳар ду бандро қайд кунед.",
  },
  ru: {
    titleFull: "Вход",
    titleDocsOnly: "Остался один шаг",
    titleInstagram: "Откройте в браузере",
    subtitleFirstUse: "Один аккаунт для HSK AI и SHOP. Если его нет, мы создадим.",
    subtitleDocsOnly: "Вы вошли через HSK AI. Чтобы продолжить, примите документы.",
    subtitleInstagram: "Вход через Google не работает внутри Instagram. Откройте страницу в Safari или Chrome.",
    terms: ["Принимаю ", "условия использования", "."] as DocumentLine,
    privacy: ["С ", "политикой конфиденциальности", " ознакомлен(а)."] as DocumentLine,
    googleBtn: "Продолжить с Google",
    telegramBtn: "Продолжить с Telegram",
    continueBtn: "Продолжить",
    openInBrowserBtn: "Открыть в браузере",
    backBtn: "Назад",
    returnHint: "Выбранный товар сохранится.",
    missingDocsHint: "Сначала отметьте оба пункта.",
  },
} as const satisfies Record<Lang, unknown>;

export interface C11EntrySheetProps {
  locale: Lang;
  state: C11EntryState;
  shopOrigin: string;
  termsHref?: string;
  privacyHref?: string;
  onToggleTerms?: (checked: boolean) => void;
  onTogglePrivacy?: (checked: boolean) => void;
  onSelectProvider?: (provider: C11Provider) => void;
  onConfirmDocsOnly?: () => void;
  onBack?: () => void;
  /** Reads a document in place, so the choices made here are kept. */
  onOpenDocument?: (document: C11Document) => void;
  /** A request is running: nothing can be changed or sent twice. */
  busy?: boolean;
}

export type C11Document = "terms" | "privacy";

export function C11EntrySheet({
  locale,
  state,
  shopOrigin,
  termsHref = "/legal/terms",
  privacyHref = "/legal/privacy",
  onToggleTerms,
  onTogglePrivacy,
  onSelectProvider,
  onConfirmDocsOnly,
  onBack,
  onOpenDocument,
  busy = false,
}: C11EntrySheetProps) {
  if (state.mode === "resume_ready") {
    return null;
  }

  const t = C11_COPY[locale];

  if (state.mode === "instagram_open_in_browser") {
    return (
      <section data-c11-sheet="instagram_open_in_browser" aria-label={t.titleInstagram}>
        <EntryLayout title={t.titleInstagram} note={t.subtitleInstagram}>
          <a
            className="flex min-h-14 items-center justify-center rounded-[16px] bg-cinnabar-dark px-5 text-center text-[16px] font-medium text-paper-raised"
            href={buildSafeInstagramExternalUrl(shopOrigin, state.publicSelection)}
            target="_blank"
            rel="noopener noreferrer"
            data-c11-action="open_in_browser"
          >
            {t.openInBrowserBtn}
          </a>
          <p className="mt-3 text-center text-[13px] leading-5 text-ink-secondary">{t.returnHint}</p>
          {onBack ? <BackButton label={t.backBtn} onClick={onBack} /> : null}
        </EntryLayout>
      </section>
    );
  }

  const isDocsOnly = state.mode === "docs_only_known_owner";
  const missing = state.blockedReason === "acknowledgements_required";
  const openDocument = (document: C11Document) => onOpenDocument && ((event: MouseEvent) => {
    event.preventDefault();
    onOpenDocument(document);
  });
  const line = (document: C11Document, checked: boolean, toggle: ((checked: boolean) => void) | undefined) => {
    const [before, link, after] = t[document];
    const version = document === "terms" ? state.docs.termsVersion : state.docs.privacyVersion;
    return <label className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-sm px-2 py-1 text-[14px] leading-5 ${missing && !checked ? "bg-cinnabar-soft" : ""}`}>
      <input
        type="checkbox"
        name={`c11_${document}`}
        className="size-5 shrink-0 accent-cinnabar-dark"
        checked={checked}
        disabled={busy}
        aria-invalid={missing && !checked ? true : undefined}
        aria-describedby={missing && !checked ? "c11-missing" : undefined}
        onChange={(e) => toggle?.(e.target.checked)}
      />
      <span>{before}<a
        className="font-medium underline decoration-divider decoration-2 underline-offset-4 hover:decoration-ink"
        href={`${document === "terms" ? termsHref : privacyHref}?v=${encodeURIComponent(version)}`}
        onClick={openDocument(document)}
      >{link}</a>{after}</span>
    </label>;
  };
  const documents = <div className="-mx-2 mt-5 grid gap-1">
    {missing ? <p role="alert" id="c11-missing" className="px-2 pb-1 text-[14px] text-cinnabar-dark">{t.missingDocsHint}</p> : null}
    {state.docs.missingTerms ? line("terms", state.termsChecked, onToggleTerms) : null}
    {state.docs.missingPrivacy ? line("privacy", state.privacyChecked, onTogglePrivacy) : null}
  </div>;

  return (
    <section data-c11-sheet={state.mode} aria-label={isDocsOnly ? t.titleDocsOnly : t.titleFull}>
      <EntryLayout title={isDocsOnly ? t.titleDocsOnly : t.titleFull} note={isDocsOnly ? t.subtitleDocsOnly : t.subtitleFirstUse}>
        {isDocsOnly ? <>
          {documents}
          <Button variant="primary" pending={busy} disabled={!areRequiredDocsChecked(state)} onClick={onConfirmDocsOnly}
            data-c11-action="confirm_docs" className="mt-5 min-h-14 w-full rounded-[16px] text-[16px]">
            {t.continueBtn}
          </Button>
        </> : <>
          {/* Both stay pressable: without the two consents nothing is sent and the page says what is missing. */}
          <div className="grid gap-3">
            <ProviderButton provider="google" label={t.googleBtn} disabled={busy}
              pending={busy && state.selectedProvider === "google"} onClick={() => onSelectProvider?.("google")} />
            <ProviderButton provider="telegram" label={t.telegramBtn} disabled={busy}
              pending={busy && state.selectedProvider === "telegram"} onClick={() => onSelectProvider?.("telegram")} />
          </div>
          {documents}
        </>}
        {onBack ? <BackButton label={t.backBtn} onClick={onBack} disabled={busy} /> : null}
      </EntryLayout>
    </section>
  );
}

function BackButton({ label, onClick, disabled = false }: { label: string; onClick: () => void; disabled?: boolean }) {
  return <button type="button" onClick={onClick} disabled={disabled} data-c11-action="back"
    className="mt-3 min-h-11 w-full text-[15px] font-medium text-ink-secondary">{label}</button>;
}
