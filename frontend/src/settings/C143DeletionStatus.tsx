// Step 8.2: C14.3 Pending / Completed Deletion Status screen (PLAN S04.01m, S15.03a A11).
// Shows restricted service mode while obligations remain (e.g., pending refund),
// confirms new activity is stopped, states automatic completion without a second
// confirmation once obligations clear, and renders the completed deletion state.
import type { Lang } from "../locales";

export type DeletionObligationKind =
  | "pending_refund"
  | "active_order"
  | "open_dispute"
  | "custody_hold";

export interface DeletionObligationItem {
  kind: DeletionObligationKind;
  refId: string;
}

export interface C143DeletionStatusProps {
  locale: Lang;
  status: "pending_obligations" | "completed";
  requestedAt: string;
  completedAt?: string | null;
  obligations?: DeletionObligationItem[];
  onOpenExistingOrders?: () => void;
  onOpenInbox?: () => void;
  onOpenSupport?: () => void;
}

const OBLIGATION_LABELS: Record<Lang, Record<DeletionObligationKind, string>> = {
  tj: {
    pending_refund: "Баргардонидани маблағ дар ҳоли интизорӣ",
    active_order: "Фармоиши фаъол",
    open_dispute: "Баҳси кушода",
    custody_hold: "Нигоҳдории муваққатии мол",
  },
  ru: {
    pending_refund: "Ожидающий возврат средств",
    active_order: "Активный заказ",
    open_dispute: "Открытый спор",
    custody_hold: "Временное хранение товара",
  },
};

const C143_COPY: Record<
  Lang,
  {
    pendingHeading: string;
    pendingBadge: string;
    pendingBody: string;
    autoCompleteNote: string;
    obligationsHeading: string;
    minimalAccessHeading: string;
    actionOrders: string;
    actionInbox: string;
    actionSupport: string;
    completedHeading: string;
    completedBadge: string;
    completedBody: string;
    completedRetentionNote: string;
    parentUntouched: string;
    requestedLabel: string;
    completedLabel: string;
  }
> = {
  tj: {
    pendingHeading: "Ҳазфи ҳисоб дар ҳоли интизорӣ аст",
    pendingBadge: "Реҷаи маҳдуд",
    pendingBody: "Фаъолияти нав (фармоишҳои нав, дархостҳои нарх ва таблиғот) қатъ шудааст. Дастрасии ҳадди ақал танҳо барои анҷоми ӯҳдадориҳои ҷорӣ нигоҳ дошта мешавад.",
    autoCompleteNote: "Пас аз ба охир расидани охирин ӯҳдадорӣ, ҳазфи ҳисоб ба таври худкор бе тасдиқи дубора анҷом меёбад.",
    obligationsHeading: "Ӯҳдадориҳои кушода",
    minimalAccessHeading: "Дастрасии маҳдуди хидматрасонӣ",
    actionOrders: "Фармоишҳо ва баргардониданҳо",
    actionInbox: "Паёмдони сайт (Inbox)",
    actionSupport: "Дастгирӣ",
    completedHeading: "Ҳисоби мағоза ҳазф шуд",
    completedBadge: "Анҷом ёфт",
    completedBody: "Ҳамаи сессияҳо ва пайвастҳои огоҳинома бекор карда шуданд ва маълумоти профили мағоза пок гардид.",
    completedRetentionNote: "Маълумоти қонунан зарурӣ ҷудогона нигоҳ дошта мешавад ва ба сабти номи нав намоён намешавад.",
    parentUntouched: "Ҳисоби асосии HSK AI ва HSK AI PRO-и шумо бетағйир боқӣ монд.",
    requestedLabel: "Санаи дархост",
    completedLabel: "Санаи анҷом",
  },
  ru: {
    pendingHeading: "Удаление аккаунта ожидает завершения обязательств",
    pendingBadge: "Ограниченный режим",
    pendingBody: "Новая активность (новые заказы, запросы цены и рекламные рассылки) остановлена. Минимальный доступ сохранён только для завершения текущих обязательств.",
    autoCompleteNote: "Как только последнее обязательство будет закрыто, удаление завершится автоматически без повторного подтверждения.",
    obligationsHeading: "Открытые обязательства",
    minimalAccessHeading: "Ограниченный сервисный доступ",
    actionOrders: "Заказы и возвраты",
    actionInbox: "Входящие на сайте",
    actionSupport: "Поддержка",
    completedHeading: "Аккаунт магазина удалён",
    completedBadge: "Завершено",
    completedBody: "Все сессии и привязки уведомлений отозваны, а данные профиля магазина очищены.",
    completedRetentionNote: "Данные, требуемые по закону, хранятся изолированно и недоступны при повторной регистрации.",
    parentUntouched: "Ваш основной аккаунт HSK AI и подписка HSK AI PRO не затронуты.",
    requestedLabel: "Дата запроса",
    completedLabel: "Дата завершения",
  },
};

export function C143DeletionStatus({
  locale,
  status,
  requestedAt,
  completedAt,
  obligations = [],
  onOpenExistingOrders,
  onOpenInbox,
  onOpenSupport,
}: C143DeletionStatusProps) {
  const t = C143_COPY[locale];
  const labels = OBLIGATION_LABELS[locale];

  const isPending = status === "pending_obligations";

  return (
    <section
      data-c143-deletion-status={status}
      aria-label={isPending ? t.pendingHeading : t.completedHeading}
      style={{
        background: "var(--color-paper)",
        color: "var(--color-ink)",
        border: "1px solid var(--color-divider)",
        borderRadius: "16px",
        padding: "20px",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "10px" }}>
        <span
          data-c143-badge={status}
          style={{
            background: isPending ? "var(--color-gold-soft)" : "var(--color-jade-soft)",
            color: isPending ? "var(--color-gold-ink)" : "var(--color-jade-ink)",
            borderRadius: "999px",
            padding: "4px 10px",
            fontSize: "12px",
            fontWeight: 600,
          }}
        >
          {isPending ? t.pendingBadge : t.completedBadge}
        </span>
      </div>

      <h1>{isPending ? t.pendingHeading : t.completedHeading}</h1>
      <p style={{ color: "var(--color-ink-secondary)" }}>
        {isPending ? t.pendingBody : t.completedBody}
      </p>

      {isPending ? (
        <>
          <div
            data-c143-obligations="true"
            style={{
              background: "var(--color-paper-raised)",
              border: "1px solid var(--color-divider)",
              borderRadius: "12px",
              padding: "14px",
              marginTop: "12px",
            }}
          >
            <h2>{t.obligationsHeading}</h2>
            <ul>
              {obligations.map((item) => (
                <li key={`${item.kind}:${item.refId}`} data-c143-obligation={item.kind}>
                  <strong>{labels[item.kind]}</strong> — {item.refId}
                </li>
              ))}
            </ul>
            <p style={{ color: "var(--color-ink-secondary)", fontSize: "13px", marginBottom: 0 }}>
              {t.autoCompleteNote}
            </p>
          </div>

          <div
            data-c143-minimal-access="true"
            style={{
              background: "var(--color-card-surface)",
              border: "1px solid var(--color-divider)",
              borderRadius: "12px",
              padding: "14px",
              marginTop: "12px",
            }}
          >
            <h2>{t.minimalAccessHeading}</h2>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginTop: "8px" }}>
              <button
                type="button"
                data-c143-action="orders"
                onClick={onOpenExistingOrders}
                style={{
                  background: "var(--color-paper-raised)",
                  color: "var(--color-ink)",
                  border: "1px solid var(--color-divider)",
                  borderRadius: "10px",
                  padding: "8px 12px",
                }}
              >
                {t.actionOrders}
              </button>
              <button
                type="button"
                data-c143-action="inbox"
                onClick={onOpenInbox}
                style={{
                  background: "var(--color-paper-raised)",
                  color: "var(--color-ink)",
                  border: "1px solid var(--color-divider)",
                  borderRadius: "10px",
                  padding: "8px 12px",
                }}
              >
                {t.actionInbox}
              </button>
              <button
                type="button"
                data-c143-action="support"
                onClick={onOpenSupport}
                style={{
                  background: "var(--color-paper-raised)",
                  color: "var(--color-ink)",
                  border: "1px solid var(--color-divider)",
                  borderRadius: "10px",
                  padding: "8px 12px",
                }}
              >
                {t.actionSupport}
              </button>
            </div>
          </div>
        </>
      ) : (
        <div
          data-c143-completed-retention="true"
          style={{
            background: "var(--color-card-surface)",
            color: "var(--color-ink-secondary)",
            border: "1px solid var(--color-divider)",
            borderRadius: "12px",
            padding: "12px",
            marginTop: "12px",
            fontSize: "13px",
          }}
        >
          {t.completedRetentionNote}
        </div>
      )}

      <div
        data-c143-parent-untouched="true"
        style={{
          background: "var(--color-jade-soft)",
          color: "var(--color-jade-ink)",
          border: "1px solid var(--color-divider)",
          borderRadius: "12px",
          padding: "10px 12px",
          marginTop: "12px",
          fontSize: "13px",
        }}
      >
        {t.parentUntouched}
      </div>

      <dl style={{ color: "var(--color-ink-secondary)", fontSize: "12px", marginTop: "12px" }}>
        <dt>{t.requestedLabel}</dt>
        <dd style={{ margin: "0 0 6px" }}>{requestedAt}</dd>
        {completedAt ? (
          <>
            <dt>{t.completedLabel}</dt>
            <dd style={{ margin: 0 }}>{completedAt}</dd>
          </>
        ) : null}
      </dl>
    </section>
  );
}
