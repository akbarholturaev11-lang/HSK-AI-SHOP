// Step 9.3: A03.2 Admin quote proposal builder (PLAN S01.03, S01.04, S07.02c).
// - Displays bound channel, contract model, SKU/description, quantity, revision.
// - Supports resuming a partial draft after agent runner loss.
// - Blocks issue when cost or supplier evidence is unverified or pending.
// - Material change creates a new quote version without spending.
import { useState, type FormEvent } from "react";
import type { Lang } from "../../locales";

export type A032Channel = "china_catalog" | "custom_inquiry";
export type A032ContractModel = "salam_forward" | "wakalah_agency";
export type A032PendingReason =
  | "unverified_cost"
  | "missing_evidence"
  | "missing_quoted_total"
  | "halal_ineligible"
  | "unsupported_input";

export interface A032QuoteDraftValues {
  sourceEvidenceRef: string;
  sourceUnitCostMinor: number | null;
  sourceCurrency: string;
  costVerified: boolean;
  halalEligible: boolean;
  shippingEstimateTjsMinor: number | null;
  serviceFeeTjsMinor: number | null;
  quotedTotalTjsMinor: number | null;
  expiryHours: number;
  autoRenew: boolean;
  materialChangeReason: string;
}

export interface A032QuoteBuilderProps {
  locale: Lang;
  orderRef: string;
  channel: A032Channel;
  contractModel: A032ContractModel;
  itemLabel: string;
  skuId?: string | null;
  quantity: number;
  activeQuoteRevision: number;
  resumedFromPartialDraft?: boolean;
  pendingReasons?: A032PendingReason[];
  initialValues?: Partial<A032QuoteDraftValues>;
  onSaveDraft?: (values: A032QuoteDraftValues) => void | Promise<void>;
  onIssueQuote?: (values: A032QuoteDraftValues) => void | Promise<void>;
}

const A032_COPY: Record<
  Lang,
  {
    heading: string;
    partialBanner: string;
    channelLabel: string;
    channelCatalog: string;
    channelCustom: string;
    contractLabel: string;
    contractSalam: string;
    contractWakalah: string;
    quantityLabel: string;
    revisionLabel: string;
    pendingTitle: string;
    evidenceLabel: string;
    unitCostLabel: string;
    currencyLabel: string;
    costVerifiedLabel: string;
    halalEligibleLabel: string;
    shippingLabel: string;
    serviceFeeLabel: string;
    quotedTotalLabel: string;
    expiryHoursLabel: string;
    autoRenewLabel: string;
    materialReasonLabel: string;
    saveDraftCta: string;
    issueQuoteCta: string;
    reissueQuoteCta: string;
    reasons: Record<A032PendingReason, string>;
  }
> = {
  tj: {
    heading: "Таҳияи пешниҳоди тасдиқшуда",
    partialBanner: "Лоиҳаи нопурра пас аз қатъ шудани агент идома дода мешавад — далелҳои мавҷуда нигоҳ дошта шудаанд.",
    channelLabel: "Канал",
    channelCatalog: "Каталоги Чин",
    channelCustom: "Дархости махсус",
    contractLabel: "Шартнома",
    contractSalam: "Салам (нархи собит)",
    contractWakalah: "Ваколат (хариди супоришӣ)",
    quantityLabel: "Миқдор",
    revisionLabel: "Нусхаи пешниҳод",
    pendingTitle: "Пеш аз ирсол бояд тасдиқ шаванд",
    evidenceLabel: "Истиноди далели таъминкунанда",
    unitCostLabel: "Арзиши воҳид (бо воҳиди хурд)",
    currencyLabel: "Асъори манбаъ",
    costVerifiedLabel: "Арзиши воқеӣ бе тахфифи муваққатӣ тасдиқ шуд",
    halalEligibleLabel: "Мол ба меъёрҳои иҷозатдодашуда мувофиқ аст",
    shippingLabel: "Интиқоли тахминӣ (дирам, TJS)",
    serviceFeeLabel: "Ҳаққи хидмат (дирам, TJS)",
    quotedTotalLabel: "Ҷамъи пешниҳод (дирам, TJS)",
    expiryHoursLabel: "Мӯҳлати эътибор (соат)",
    autoRenewLabel: "Тамдиди худкор пас аз анҷоми мӯҳлат (ON)",
    materialReasonLabel: "Сабаби нусхаи нав (бе харҷи маблағ)",
    saveDraftCta: "Нигоҳ доштани лоиҳа",
    issueQuoteCta: "Ирсоли пешниҳод",
    reissueQuoteCta: "Ирсоли нусхаи нав",
    reasons: {
      unverified_cost: "Арзиши таъминкунанда тасдиқ нашудааст.",
      missing_evidence: "Далели таъминкунанда илова нашудааст.",
      missing_quoted_total: "Ҷамъи ниҳоӣ бо TJS ворид нашудааст.",
      halal_ineligible: "Мол барои пешниҳод мувофиқ нест.",
      unsupported_input: "Маълумоти воридшуда дастгирӣ намешавад.",
    },
  },
  ru: {
    heading: "Подготовка подтверждённого предложения",
    partialBanner: "Продолжение незавершённого черновика после остановки агента — собранные данные сохранены.",
    channelLabel: "Канал",
    channelCatalog: "Каталог Китая",
    channelCustom: "Индивидуальный запрос",
    contractLabel: "Договор",
    contractSalam: "Салам (фиксированная цена)",
    contractWakalah: "Вакала (агентская закупка)",
    quantityLabel: "Количество",
    revisionLabel: "Версия предложения",
    pendingTitle: "Требуется подтверждение перед выпуском",
    evidenceLabel: "Ссылка на доказательство поставщика",
    unitCostLabel: "Цена за единицу (в минорных ед.)",
    currencyLabel: "Валюта источника",
    costVerifiedLabel: "Обычная цена без временной скидки подтверждена",
    halalEligibleLabel: "Товар соответствует допустимым требованиям",
    shippingLabel: "Оценка доставки (дирамы, TJS)",
    serviceFeeLabel: "Комиссия сервиса (дирамы, TJS)",
    quotedTotalLabel: "Итоговая сумма (дирамы, TJS)",
    expiryHoursLabel: "Срок действия (часов)",
    autoRenewLabel: "Автопродление после истечения (ON)",
    materialReasonLabel: "Причина новой версии (без списаний)",
    saveDraftCta: "Сохранить черновик",
    issueQuoteCta: "Выпустить предложение",
    reissueQuoteCta: "Выпустить новую версию",
    reasons: {
      unverified_cost: "Закупочная цена не подтверждена.",
      missing_evidence: "Не указано доказательство поставщика.",
      missing_quoted_total: "Не указана итоговая сумма в TJS.",
      halal_ineligible: "Товар не допущен к выпуску предложения.",
      unsupported_input: "Часть входных данных не поддерживается.",
    },
  },
};

function parseNullableInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

export function A032QuoteBuilder({
  locale,
  orderRef,
  channel,
  contractModel,
  itemLabel,
  skuId = null,
  quantity,
  activeQuoteRevision,
  resumedFromPartialDraft = false,
  pendingReasons = [],
  initialValues,
  onSaveDraft,
  onIssueQuote,
}: A032QuoteBuilderProps) {
  const t = A032_COPY[locale];

  const [sourceEvidenceRef, setSourceEvidenceRef] = useState(
    initialValues?.sourceEvidenceRef ?? "",
  );
  const [unitCostText, setUnitCostText] = useState(
    initialValues?.sourceUnitCostMinor != null ? String(initialValues.sourceUnitCostMinor) : "",
  );
  const [sourceCurrency, setSourceCurrency] = useState(initialValues?.sourceCurrency ?? "CNY");
  const [costVerified, setCostVerified] = useState(initialValues?.costVerified ?? false);
  const [halalEligible, setHalalEligible] = useState(initialValues?.halalEligible ?? true);
  const [shippingText, setShippingText] = useState(
    initialValues?.shippingEstimateTjsMinor != null
      ? String(initialValues.shippingEstimateTjsMinor)
      : "",
  );
  const [serviceFeeText, setServiceFeeText] = useState(
    initialValues?.serviceFeeTjsMinor != null ? String(initialValues.serviceFeeTjsMinor) : "",
  );
  const [quotedTotalText, setQuotedTotalText] = useState(
    initialValues?.quotedTotalTjsMinor != null ? String(initialValues.quotedTotalTjsMinor) : "",
  );
  const [expiryHours, setExpiryHours] = useState(initialValues?.expiryHours ?? 24);
  const [autoRenew, setAutoRenew] = useState(initialValues?.autoRenew ?? true);
  const [materialChangeReason, setMaterialChangeReason] = useState(
    initialValues?.materialChangeReason ?? "",
  );

  const unitCostMinor = parseNullableInt(unitCostText);
  const shippingMinor = parseNullableInt(shippingText);
  const serviceFeeMinor = parseNullableInt(serviceFeeText);
  const quotedTotalMinor = parseNullableInt(quotedTotalText);

  const derivedReasons: A032PendingReason[] = [...pendingReasons];
  if (!costVerified || unitCostMinor === null) {
    if (!derivedReasons.includes("unverified_cost")) derivedReasons.push("unverified_cost");
  }
  if (sourceEvidenceRef.trim().length === 0) {
    if (!derivedReasons.includes("missing_evidence")) derivedReasons.push("missing_evidence");
  }
  if (quotedTotalMinor === null) {
    if (!derivedReasons.includes("missing_quoted_total")) {
      derivedReasons.push("missing_quoted_total");
    }
  }
  if (!halalEligible) {
    if (!derivedReasons.includes("halal_ineligible")) derivedReasons.push("halal_ineligible");
  }

  const canIssue = derivedReasons.length === 0;

  const buildPayload = (): A032QuoteDraftValues => ({
    sourceEvidenceRef: sourceEvidenceRef.trim(),
    sourceUnitCostMinor: unitCostMinor,
    sourceCurrency: sourceCurrency.trim().toUpperCase(),
    costVerified,
    halalEligible,
    shippingEstimateTjsMinor: shippingMinor,
    serviceFeeTjsMinor: serviceFeeMinor,
    quotedTotalTjsMinor: quotedTotalMinor,
    expiryHours,
    autoRenew,
    materialChangeReason: materialChangeReason.trim(),
  });

  function handleIssue(e: FormEvent) {
    e.preventDefault();
    if (!canIssue) return;
    void onIssueQuote?.(buildPayload());
  }

  return (
    <section
      data-a032-quote-builder="true"
      data-a032-channel={channel}
      data-a032-contract={contractModel}
      aria-label={t.heading}
      style={{
        background: "var(--color-paper)",
        color: "var(--color-ink)",
        border: "1px solid var(--color-divider)",
        borderRadius: "16px",
        padding: "20px",
      }}
    >
      <header style={{ marginBottom: "14px" }}>
        <h1>{t.heading}</h1>
        <div
          data-a032-binding="true"
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "12px",
            fontSize: "13px",
            color: "var(--color-ink-secondary)",
          }}
        >
          <span data-a032-order-ref="true">{orderRef}</span>
          <span>
            {t.channelLabel}: {channel === "china_catalog" ? t.channelCatalog : t.channelCustom}
          </span>
          <span>
            {t.contractLabel}: {contractModel === "salam_forward" ? t.contractSalam : t.contractWakalah}
          </span>
          {skuId ? <span data-a032-sku="true">{skuId}</span> : null}
          <span data-a032-quantity="true">
            {t.quantityLabel}: {quantity}
          </span>
          <span data-a032-revision="true">
            {`${t.revisionLabel}: v${activeQuoteRevision + 1}`}
          </span>
        </div>
        <p style={{ fontWeight: 600, marginTop: "8px" }}>{itemLabel}</p>
      </header>

      {resumedFromPartialDraft ? (
        <p
          data-a032-partial-draft="true"
          style={{
            background: "var(--color-jade-soft)",
            color: "var(--color-jade-ink)",
            borderRadius: "10px",
            padding: "10px 12px",
            fontSize: "13px",
            marginBottom: "14px",
          }}
        >
          {t.partialBanner}
        </p>
      ) : null}

      {derivedReasons.length > 0 ? (
        <div
          data-a032-pending="true"
          style={{
            background: "var(--color-gold-soft)",
            color: "var(--color-gold-ink)",
            borderRadius: "10px",
            padding: "10px 12px",
            fontSize: "13px",
            marginBottom: "14px",
          }}
        >
          <strong>{t.pendingTitle}</strong>
          <ul style={{ margin: "6px 0 0", paddingLeft: "18px" }}>
            {derivedReasons.map((reason) => (
              <li key={reason} data-a032-pending-reason={reason}>
                {t.reasons[reason]}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <form onSubmit={handleIssue} noValidate>
        <div style={{ display: "grid", gap: "12px", marginBottom: "16px" }}>
          <label>
            <span>{t.evidenceLabel}</span>
            <input
              type="text"
              data-a032-field="evidence"
              value={sourceEvidenceRef}
              onChange={(ev) => setSourceEvidenceRef(ev.target.value)}
              style={{
                width: "100%",
                background: "var(--color-paper-raised)",
                color: "var(--color-ink)",
                border: "1px solid var(--color-divider)",
                borderRadius: "10px",
                padding: "8px 10px",
                boxSizing: "border-box",
              }}
            />
          </label>

          <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: "10px" }}>
            <label>
              <span>{t.unitCostLabel}</span>
              <input
                type="number"
                min={0}
                data-a032-field="unit-cost"
                value={unitCostText}
                onChange={(ev) => setUnitCostText(ev.target.value)}
                style={{
                  width: "100%",
                  background: "var(--color-paper-raised)",
                  color: "var(--color-ink)",
                  border: "1px solid var(--color-divider)",
                  borderRadius: "10px",
                  padding: "8px 10px",
                  boxSizing: "border-box",
                }}
              />
            </label>
            <label>
              <span>{t.currencyLabel}</span>
              <input
                type="text"
                maxLength={3}
                data-a032-field="currency"
                value={sourceCurrency}
                onChange={(ev) => setSourceCurrency(ev.target.value)}
                style={{
                  width: "100%",
                  background: "var(--color-paper-raised)",
                  color: "var(--color-ink)",
                  border: "1px solid var(--color-divider)",
                  borderRadius: "10px",
                  padding: "8px 10px",
                  boxSizing: "border-box",
                }}
              />
            </label>
          </div>

          <label style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <input
              type="checkbox"
              data-a032-field="cost-verified"
              checked={costVerified}
              onChange={(ev) => setCostVerified(ev.target.checked)}
            />
            <span>{t.costVerifiedLabel}</span>
          </label>

          <label style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <input
              type="checkbox"
              data-a032-field="halal-eligible"
              checked={halalEligible}
              onChange={(ev) => setHalalEligible(ev.target.checked)}
            />
            <span>{t.halalEligibleLabel}</span>
          </label>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "10px" }}>
            <label>
              <span>{t.shippingLabel}</span>
              <input
                type="number"
                min={0}
                data-a032-field="shipping"
                value={shippingText}
                onChange={(ev) => setShippingText(ev.target.value)}
                style={{
                  width: "100%",
                  background: "var(--color-paper-raised)",
                  color: "var(--color-ink)",
                  border: "1px solid var(--color-divider)",
                  borderRadius: "10px",
                  padding: "8px 10px",
                  boxSizing: "border-box",
                }}
              />
            </label>
            <label>
              <span>{t.serviceFeeLabel}</span>
              <input
                type="number"
                min={0}
                data-a032-field="service-fee"
                value={serviceFeeText}
                onChange={(ev) => setServiceFeeText(ev.target.value)}
                style={{
                  width: "100%",
                  background: "var(--color-paper-raised)",
                  color: "var(--color-ink)",
                  border: "1px solid var(--color-divider)",
                  borderRadius: "10px",
                  padding: "8px 10px",
                  boxSizing: "border-box",
                }}
              />
            </label>
            <label>
              <span>{t.quotedTotalLabel}</span>
              <input
                type="number"
                min={0}
                data-a032-field="quoted-total"
                value={quotedTotalText}
                onChange={(ev) => setQuotedTotalText(ev.target.value)}
                style={{
                  width: "100%",
                  background: "var(--color-paper-raised)",
                  color: "var(--color-ink)",
                  border: "1px solid var(--color-divider)",
                  borderRadius: "10px",
                  padding: "8px 10px",
                  boxSizing: "border-box",
                }}
              />
            </label>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "16px", flexWrap: "wrap" }}>
            <label>
              <span>{t.expiryHoursLabel}</span>
              <input
                type="number"
                min={1}
                max={720}
                data-a032-field="expiry-hours"
                value={expiryHours}
                onChange={(ev) => setExpiryHours(Math.max(1, Number.parseInt(ev.target.value, 10) || 24))}
                style={{
                  width: "90px",
                  marginLeft: "8px",
                  background: "var(--color-paper-raised)",
                  color: "var(--color-ink)",
                  border: "1px solid var(--color-divider)",
                  borderRadius: "10px",
                  padding: "6px 8px",
                }}
              />
            </label>

            <label style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <input
                type="checkbox"
                data-a032-field="auto-renew"
                checked={autoRenew}
                onChange={(ev) => setAutoRenew(ev.target.checked)}
              />
              <span>{t.autoRenewLabel}</span>
            </label>
          </div>

          {activeQuoteRevision > 0 ? (
            <label>
              <span>{t.materialReasonLabel}</span>
              <input
                type="text"
                data-a032-field="material-reason"
                value={materialChangeReason}
                onChange={(ev) => setMaterialChangeReason(ev.target.value)}
                style={{
                  width: "100%",
                  background: "var(--color-paper-raised)",
                  color: "var(--color-ink)",
                  border: "1px solid var(--color-divider)",
                  borderRadius: "10px",
                  padding: "8px 10px",
                  boxSizing: "border-box",
                }}
              />
            </label>
          ) : null}
        </div>

        <div style={{ display: "flex", gap: "10px" }}>
          <button
            type="button"
            data-a032-action="save-draft"
            onClick={() => void onSaveDraft?.(buildPayload())}
            style={{
              background: "var(--color-card-surface)",
              color: "var(--color-ink)",
              border: "1px solid var(--color-divider)",
              borderRadius: "12px",
              padding: "10px 16px",
              fontWeight: 600,
            }}
          >
            {t.saveDraftCta}
          </button>
          <button
            type="submit"
            data-a032-action="issue-quote"
            disabled={!canIssue}
            style={{
              background: "var(--color-cinnabar-dark)",
              color: "var(--color-paper-raised)",
              border: "none",
              borderRadius: "12px",
              padding: "10px 18px",
              fontWeight: 600,
              opacity: canIssue ? 1 : 0.5,
            }}
          >
            {activeQuoteRevision > 0 ? t.reissueQuoteCta : t.issueQuoteCta}
          </button>
        </div>
      </form>
    </section>
  );
}
