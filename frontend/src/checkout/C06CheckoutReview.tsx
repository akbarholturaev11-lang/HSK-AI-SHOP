// Step 9.5: C06.1 / C06.2 / C06.3 Checkout review, route, phone, consent,
// deadline, C14.5 channel reuse, and P4 payable-action gate
// (PLAN S01.05, S04.01e, S04.03a).
//
// - Changed terms (new quoteRevision) require fresh approval.
// - Unsupported locality, revoked/missing channel, missing phone, expired
//   deadline, or unconfirmed P4 capacity/lawful prerequisites block new
//   payment instructions.
// - Pickup routes NEVER collect a home address.
// - Strictly TJ first, RU second copy. Zero Uzbek chars. Approved G0-07 tokens.
import { useState, type FormEvent } from "react";
import type { Lang } from "../locales";
import { C145ChannelSelector } from "../account/channel/C145ChannelSelector";
import {
  evaluateSubmissionGate,
  type ChannelSelectorState,
  type NotificationRoute,
} from "../account/channel/state";

export type CheckoutContractModel = "salam_forward" | "wakalah_agency";
export type CheckoutFulfillmentMode = "pickup" | "carrier_delivery";

export type CheckoutBlocker =
  | "terms_changed"
  | "unsupported_locality"
  | "channel_unavailable"
  | "missing_phone"
  | "consent_required"
  | "deadline_expired"
  | "p4_gate_unready";

export interface CheckoutQuoteSummary {
  orderId: string;
  orderRef: string;
  quoteId: string;
  quoteRevision: number;
  contractModel: CheckoutContractModel;
  itemLabel: string;
  skuId?: string | null;
  quantity: number;
  quotedTotalTjsMinor: number;
  expiresAt: string;
  expired?: boolean;
}

export interface CheckoutRouteOption {
  routeId: string;
  localityName: string;
  fulfillmentMode: CheckoutFulfillmentMode;
  pickupPointLabel?: string | null;
  supported: boolean;
}

export interface CheckoutP4Prerequisites {
  capacityConfirmed: boolean;
  lawfulContractReady: boolean;
}

export interface CheckoutGateInput {
  quote: CheckoutQuoteSummary;
  approvedQuoteRevision: number;
  route: CheckoutRouteOption | null;
  phone: string;
  consentChecked: boolean;
  channelState: ChannelSelectorState;
  p4Prerequisites: CheckoutP4Prerequisites;
}

export interface CheckoutGateResult {
  canProceed: boolean;
  blockers: CheckoutBlocker[];
}

export function evaluateCheckoutGate(input: CheckoutGateInput): CheckoutGateResult {
  const blockers: CheckoutBlocker[] = [];

  if (input.approvedQuoteRevision !== input.quote.quoteRevision) {
    blockers.push("terms_changed");
  }
  if (input.route === null || !input.route.supported) {
    blockers.push("unsupported_locality");
  }
  if (!evaluateSubmissionGate(input.channelState).allowed) {
    blockers.push("channel_unavailable");
  }
  if (input.phone.trim().length < 7) {
    blockers.push("missing_phone");
  }
  if (!input.consentChecked) {
    blockers.push("consent_required");
  }
  if (input.quote.expired === true) {
    blockers.push("deadline_expired");
  }
  if (
    !input.p4Prerequisites.capacityConfirmed ||
    !input.p4Prerequisites.lawfulContractReady
  ) {
    blockers.push("p4_gate_unready");
  }

  return { canProceed: blockers.length === 0, blockers };
}

export interface C06CheckoutReviewProps {
  locale: Lang;
  quote: CheckoutQuoteSummary;
  approvedQuoteRevision?: number;
  route: CheckoutRouteOption | null;
  initialPhone?: string;
  initialDeliveryAddress?: string;
  initialConsentChecked?: boolean;
  channelState: ChannelSelectorState;
  p4Prerequisites: CheckoutP4Prerequisites;
  readOnly?: boolean;
  onSelectChannelRoute?: (route: NotificationRoute) => void;
  onRetryChannel?: (route: NotificationRoute) => void;
  onReplaceChannel?: (route: NotificationRoute) => void;
  onRevokeChannel?: () => void;
  onApproveFreshTerms?: (quoteRevision: number) => void;
  onProceedToPayment?: (payload: {
    orderId: string;
    quoteId: string;
    quoteRevision: number;
    phone: string;
    deliveryAddress: string | null;
  }) => void | Promise<void>;
}

const C06_COPY: Record<
  Lang,
  {
    heading: string;
    offerSection: string;
    routeSection: string;
    contactSection: string;
    contractSalam: string;
    contractWakalah: string;
    quantityLabel: string;
    totalLabel: string;
    deadlineLabel: string;
    revisionLabel: string;
    pickupLabel: string;
    deliveryLabel: string;
    pickupNoAddressNote: string;
    phoneLabel: string;
    phonePlaceholder: string;
    addressLabel: string;
    addressPlaceholder: string;
    consentLabel: string;
    termsChangedBanner: string;
    approveTermsBtn: string;
    p4GateNotice: string;
    proceedCta: string;
    blockers: Record<CheckoutBlocker, string>;
  }
> = {
  tj: {
    heading: "Баррасии фармоиш пеш аз пардохт",
    offerSection: "Тафсилоти пешниҳод",
    routeSection: "Масири гирифтани мол",
    contactSection: "Тамос ва тасдиқ",
    contractSalam: "Салам (нархи собит)",
    contractWakalah: "Ваколат (хариди супоришӣ)",
    quantityLabel: "Миқдор",
    totalLabel: "Ҷамъи пардохт",
    deadlineLabel: "Мӯҳлати пардохт то",
    revisionLabel: "Нусхаи пешниҳод",
    pickupLabel: "Гирифтан аз нуқтаи интиқол",
    deliveryLabel: "Интиқоли маҳаллӣ тавассути карго",
    pickupNoAddressNote: "Барои гирифтан аз нуқтаи интиқол суроғаи хона лозим нест.",
    phoneLabel: "Рақами телефон барои тамос",
    phonePlaceholder: "+992 90 000 00 00",
    addressLabel: "Суроғаи интиқол",
    addressPlaceholder: "Кӯча, бино ва хона",
    consentLabel: "Ман шартҳо, нарх ва мӯҳлати ин нусхаи пешниҳодро тасдиқ мекунам.",
    termsChangedBanner: "Шартҳо ё нархи пешниҳод нав шудааст — лутфан нусхаи навро дубора тасдиқ кунед.",
    approveTermsBtn: "Тасдиқи шартҳои нав",
    p4GateNotice: "Дастурҳои пардохт танҳо пас аз тасдиқи иқтидори молиявӣ ва шартҳои қонунии марҳилаи P4 кушода мешаванд.",
    proceedCta: "Гузаштан ба дастурҳои пардохт",
    blockers: {
      terms_changed: "Барои нусхаи нави пешниҳод тасдиқи тоза лозим аст.",
      unsupported_locality: "Ин минтақа ё масир ҳоло дастгирӣ намешавад.",
      channel_unavailable: "Канали тасдиқшудаи огоҳӣ фаъол нест.",
      missing_phone: "Рақами телефони дурустро ворид кунед.",
      consent_required: "Тасдиқи шартҳои фармоиш ҳатмист.",
      deadline_expired: "Мӯҳлати ин пешниҳод ба охир расидааст.",
      p4_gate_unready: "Дастурҳои пардохт то тасдиқи шартҳои P4 маҳдуданд.",
    },
  },
  ru: {
    heading: "Проверка заказа перед оплатой",
    offerSection: "Детали предложения",
    routeSection: "Маршрут получения",
    contactSection: "Контакты и подтверждение",
    contractSalam: "Салам (фиксированная цена)",
    contractWakalah: "Вакала (агентская закупка)",
    quantityLabel: "Количество",
    totalLabel: "Итого к оплате",
    deadlineLabel: "Срок оплаты до",
    revisionLabel: "Версия предложения",
    pickupLabel: "Самовывоз из пункта выдачи",
    deliveryLabel: "Местная доставка через перевозчика",
    pickupNoAddressNote: "Для самовывоза домашний адрес не требуется.",
    phoneLabel: "Контактный телефон",
    phonePlaceholder: "+992 90 000 00 00",
    addressLabel: "Адрес доставки",
    addressPlaceholder: "Улица, дом, квартира",
    consentLabel: "Я подтверждаю условия, итоговую сумму и срок этой версии предложения.",
    termsChangedBanner: "Условия или сумма предложения изменились — требуется свежее подтверждение.",
    approveTermsBtn: "Подтвердить обновлённые условия",
    p4GateNotice: "Платёжные инструкции откроются только после подтверждения лимитов и договорных условий P4.",
    proceedCta: "Перейти к оплате",
    blockers: {
      terms_changed: "Для обновлённой версии предложения нужно свежее подтверждение.",
      unsupported_locality: "Выбранный населённый пункт или маршрут не поддерживается.",
      channel_unavailable: "Нет активного подтверждённого канала уведомлений.",
      missing_phone: "Укажите корректный номер телефона.",
      consent_required: "Необходимо подтвердить согласие с условиями.",
      deadline_expired: "Срок действия этого предложения истёк.",
      p4_gate_unready: "Оплата заблокирована до подтверждения готовности P4.",
    },
  },
};

function formatTjs(minor: number): string {
  return `${(minor / 100).toFixed(2)} TJS`;
}

export function C06CheckoutReview({
  locale,
  quote,
  approvedQuoteRevision = quote.quoteRevision,
  route,
  initialPhone = "",
  initialDeliveryAddress = "",
  initialConsentChecked = false,
  channelState,
  p4Prerequisites,
  readOnly = false,
  onSelectChannelRoute,
  onRetryChannel,
  onReplaceChannel,
  onRevokeChannel,
  onApproveFreshTerms,
  onProceedToPayment,
}: C06CheckoutReviewProps) {
  const t = C06_COPY[locale];
  const [phone, setPhone] = useState(initialPhone);
  const [deliveryAddress, setDeliveryAddress] = useState(initialDeliveryAddress);
  const [consentChecked, setConsentChecked] = useState(initialConsentChecked);
  const [acceptedRevision, setAcceptedRevision] = useState(approvedQuoteRevision);

  const gate = evaluateCheckoutGate({
    quote,
    approvedQuoteRevision: acceptedRevision,
    route,
    phone,
    consentChecked,
    channelState,
    p4Prerequisites,
  });

  const isPickup = route?.fulfillmentMode === "pickup";
  const needsChannel = gate.blockers.includes("channel_unavailable");
  const termsChanged = gate.blockers.includes("terms_changed");
  const p4Blocked = gate.blockers.includes("p4_gate_unready");

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (readOnly || !gate.canProceed) return;
    void onProceedToPayment?.({
      orderId: quote.orderId,
      quoteId: quote.quoteId,
      quoteRevision: quote.quoteRevision,
      phone: phone.trim(),
      deliveryAddress: isPickup ? null : deliveryAddress.trim() || null,
    });
  }

  return (
    <section
      data-c06-checkout="true"
      data-c06-can-proceed={!readOnly && gate.canProceed ? "true" : "false"}
      data-c06-contract={quote.contractModel}
      aria-label={t.heading}
      style={{
        background: "var(--color-paper)",
        color: "var(--color-ink)",
        border: "1px solid var(--color-divider)",
        borderRadius: "16px",
        padding: "20px",
      }}
    >
      <h1>{t.heading}</h1>

      {/* C06.1: Exact offer & deadline review */}
      <div
        data-c06-offer="true"
        style={{
          background: "var(--color-paper-raised)",
          border: "1px solid var(--color-divider)",
          borderRadius: "12px",
          padding: "14px",
          marginBottom: "14px",
        }}
      >
        <h2>{t.offerSection}</h2>
        <div style={{ fontWeight: 600 }}>{quote.itemLabel}</div>
        <div style={{ fontSize: "13px", color: "var(--color-ink-secondary)" }}>
          <span>{quote.orderRef}</span> ·{" "}
          <span>
            {quote.contractModel === "salam_forward" ? t.contractSalam : t.contractWakalah}
          </span>{" "}
          · <span data-c06-revision="true">{`${t.revisionLabel}: v${quote.quoteRevision}`}</span>
        </div>
        <div style={{ marginTop: "8px", fontSize: "14px" }}>
          <div>{`${t.quantityLabel}: ${quote.quantity}`}</div>
          <div data-c06-total="true" style={{ fontWeight: 600 }}>
            {`${t.totalLabel}: ${formatTjs(quote.quotedTotalTjsMinor)}`}
          </div>
          <div data-c06-deadline="true" style={{ color: "var(--color-ink-secondary)" }}>
            {`${t.deadlineLabel}: ${quote.expiresAt}`}
          </div>
        </div>
      </div>

      {readOnly ? <p role="status">
        {locale === "ru" ? "Предложение можно посмотреть. Оплата сейчас недоступна." : "Пешниҳодро дида метавонед. Пардохт ҳоло дастрас нест."}
      </p> : <>
      {termsChanged ? (
        <div
          role="alert"
          data-c06-terms-changed="true"
          style={{
            background: "var(--color-gold-soft)",
            color: "var(--color-gold-ink)",
            borderRadius: "12px",
            padding: "12px",
            marginBottom: "14px",
          }}
        >
          <p style={{ margin: "0 0 8px" }}>{t.termsChangedBanner}</p>
          <button
            type="button"
            data-c06-action="approve-fresh-terms"
            onClick={() => {
              setAcceptedRevision(quote.quoteRevision);
              setConsentChecked(false);
              onApproveFreshTerms?.(quote.quoteRevision);
            }}
            style={{
              background: "var(--color-card-surface)",
              color: "var(--color-ink)",
              border: "1px solid var(--color-divider)",
              borderRadius: "10px",
              padding: "8px 12px",
              fontWeight: 600,
            }}
          >
            {t.approveTermsBtn}
          </button>
        </div>
      ) : null}

      {/* C06.2: Route, phone & consent */}
      <div
        data-c06-route="true"
        data-c06-fulfillment-mode={route?.fulfillmentMode ?? "none"}
        style={{
          background: "var(--color-paper-raised)",
          border: "1px solid var(--color-divider)",
          borderRadius: "12px",
          padding: "14px",
          marginBottom: "14px",
        }}
      >
        <h2>{t.routeSection}</h2>
        {route ? (
          <div>
            <div>
              {isPickup ? t.pickupLabel : t.deliveryLabel} — {route.localityName}
            </div>
            {route.pickupPointLabel ? (
              <div style={{ fontSize: "13px", color: "var(--color-ink-secondary)" }}>
                {route.pickupPointLabel}
              </div>
            ) : null}
            {isPickup ? (
              <p
                data-c06-pickup-no-address="true"
                style={{ fontSize: "13px", color: "var(--color-ink-secondary)", marginTop: "6px" }}
              >
                {t.pickupNoAddressNote}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Reuse C14.5 directly whenever channel is missing/revoked */}
      {needsChannel ? (
        <div data-c06-c145-container="true" style={{ marginBottom: "14px" }}>
          <C145ChannelSelector
            locale={locale}
            state={channelState}
            {...(onSelectChannelRoute ? { onSelectRoute: onSelectChannelRoute } : {})}
            {...(onRetryChannel ? { onRetry: onRetryChannel } : {})}
            {...(onReplaceChannel ? { onReplace: onReplaceChannel } : {})}
            {...(onRevokeChannel ? { onRevoke: onRevokeChannel } : {})}
          />
        </div>
      ) : null}

      <form onSubmit={handleSubmit} noValidate>
        <div style={{ display: "grid", gap: "12px", marginBottom: "14px" }}>
          <label>
            <span style={{ display: "block", fontWeight: 600, marginBottom: "4px" }}>
              {t.phoneLabel}
            </span>
            <input
              type="tel"
              data-c06-field="phone"
              value={phone}
              onChange={(ev) => setPhone(ev.target.value)}
              placeholder={t.phonePlaceholder}
              style={{
                width: "100%",
                background: "var(--color-paper-raised)",
                color: "var(--color-ink)",
                border: "1px solid var(--color-divider)",
                borderRadius: "10px",
                padding: "10px 12px",
                boxSizing: "border-box",
              }}
            />
          </label>

          {/* Strictly NO home address input for pickup routes */}
          {route && route.fulfillmentMode === "carrier_delivery" ? (
            <label>
              <span style={{ display: "block", fontWeight: 600, marginBottom: "4px" }}>
                {t.addressLabel}
              </span>
              <input
                type="text"
                data-c06-field="home-address"
                value={deliveryAddress}
                onChange={(ev) => setDeliveryAddress(ev.target.value)}
                placeholder={t.addressPlaceholder}
                style={{
                  width: "100%",
                  background: "var(--color-paper-raised)",
                  color: "var(--color-ink)",
                  border: "1px solid var(--color-divider)",
                  borderRadius: "10px",
                  padding: "10px 12px",
                  boxSizing: "border-box",
                }}
              />
            </label>
          ) : null}

          <label style={{ display: "flex", alignItems: "flex-start", gap: "8px" }}>
            <input
              type="checkbox"
              data-c06-field="consent"
              checked={consentChecked}
              onChange={(ev) => setConsentChecked(ev.target.checked)}
            />
            <span>{t.consentLabel}</span>
          </label>
        </div>

        {p4Blocked ? (
          <p
            data-c06-p4-gate="blocked"
            style={{
              background: "var(--color-gold-soft)",
              color: "var(--color-gold-ink)",
              borderRadius: "10px",
              padding: "10px 12px",
              fontSize: "13px",
              marginBottom: "12px",
            }}
          >
            {t.p4GateNotice}
          </p>
        ) : null}

        {gate.blockers.length > 0 ? (
          <ul
            data-c06-blockers="true"
            style={{
              margin: "0 0 12px",
              paddingLeft: "18px",
              fontSize: "13px",
              color: "var(--color-ink-secondary)",
            }}
          >
            {gate.blockers.map((b) => (
              <li key={b} data-c06-blocker={b}>
                {t.blockers[b]}
              </li>
            ))}
          </ul>
        ) : null}

        {/* C06.3: Final payable action gate */}
        <button
          type="submit"
          data-c06-action="start-payment"
          disabled={!gate.canProceed}
          style={{
            width: "100%",
            minHeight: "48px",
            background: "var(--color-cinnabar-dark)",
            color: "var(--color-paper-raised)",
            border: "none",
            borderRadius: "12px",
            fontWeight: 600,
            opacity: gate.canProceed ? 1 : 0.5,
          }}
        >
          {t.proceedCta}
        </button>
      </form>
      </>}
    </section>
  );
}
