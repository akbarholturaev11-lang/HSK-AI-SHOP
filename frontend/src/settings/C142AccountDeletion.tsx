// Step 8.2: C14.2 Account Deletion Confirmation screen (PLAN S04.01m, S15.03a A11).
// Distinct sensitive action explaining consequences clearly, confirming Shop-only
// scope (parent HSK AI account & PRO untouched), and explaining lawful minimal
// record retention and unresolved obligations without promising immediate erasure.
import type { Lang } from "../locales";

export interface C142AccountDeletionProps {
  locale: Lang;
  hasActiveObligations?: boolean;
  submitting?: boolean;
  onCancel?: () => void;
  onConfirmDelete?: () => void;
}

const C142_COPY: Record<
  Lang,
  {
    heading: string;
    lead: string;
    consequencesHeading: string;
    consequenceStopActivity: string;
    consequenceRevokeChannels: string;
    consequenceClearProfile: string;
    parentScopeNotice: string;
    retentionNotice: string;
    obligationsNotice: string;
    cancel: string;
    confirm: string;
    confirming: string;
  }
> = {
  tj: {
    heading: "Ҳазфи ҳисоби мағоза",
    lead: "Ин амал танҳо ба профили шумо дар мағоза дахл дорад ва фаъолияти навро фавран қатъ мекунад.",
    consequencesHeading: "Пас аз тасдиқ чӣ мешавад:",
    consequenceStopActivity: "Фармоишҳои нав, дархостҳои нарх, дӯстдоштаҳо ва паёмҳои таблиғотӣ фавран қатъ мешаванд.",
    consequenceRevokeChannels: "Ҳамаи пайвастҳои огоҳинома (Telegram ва Web Push) ва сессияҳо бекор мешаванд.",
    consequenceClearProfile: "Рӯйхати дӯстдоштаҳо ва суроғаҳои захирашуда пас аз анҷоми ҳазф пок карда мешаванд.",
    parentScopeNotice: "Ҳисоби асосии HSK AI ва обунаи HSK AI PRO-и шумо ҳазф намешаванд ва бетағйир мемонанд.",
    retentionNotice: "Маълумоти ҳадди ақали қонунан зарурӣ оид ба фармоишҳо ва пардохтҳо ба таври ҷудогона нигоҳ дошта мешавад; сабти номи нав ба таърихи пешина дастрасӣ надорад.",
    obligationsNotice: "Агар баргардонидани маблағ, фармоиши фаъол ё баҳси кушода вуҷуд дошта бошад, дастрасии маҳдуд то анҷоми онҳо нигоҳ дошта шуда, сипас ҳазф ба таври худкор ба охир мерасад.",
    cancel: "Бекор кардан",
    confirm: "Тасдиқи ҳазфи ҳисоби мағоза",
    confirming: "Дар ҳоли коркард...",
  },
  ru: {
    heading: "Удаление аккаунта магазина",
    lead: "Это действие относится только к профилю магазина и немедленно останавливает новую активность.",
    consequencesHeading: "Что произойдёт после подтверждения:",
    consequenceStopActivity: "Новые заказы, запросы цены, избранное и рекламные рассылки будут немедленно остановлены.",
    consequenceRevokeChannels: "Все привязки уведомлений (Telegram и Web Push) и активные сессии будут отозваны.",
    consequenceClearProfile: "Сохранённые адреса и избранные товары будут удалены при завершении процесса.",
    parentScopeNotice: "Ваш основной аккаунт HSK AI и подписка HSK AI PRO не будут удалены и останутся без изменений.",
    retentionNotice: "Минимальные данные о заказах и расчётах, требуемые по закону, сохраняются изолированно; новая регистрация не получит доступ к прошлой истории.",
    obligationsNotice: "Если есть незавершённый возврат, активный заказ или открытый спор, минимальный доступ сохранится до их закрытия, после чего удаление завершится автоматически.",
    cancel: "Отмена",
    confirm: "Подтвердить удаление аккаунта магазина",
    confirming: "Обработка...",
  },
};

export function C142AccountDeletion({
  locale,
  hasActiveObligations = false,
  submitting = false,
  onCancel,
  onConfirmDelete,
}: C142AccountDeletionProps) {
  const t = C142_COPY[locale];

  return (
    <section
      data-c142-deletion-confirm="true"
      data-has-obligations={hasActiveObligations ? "true" : "false"}
      aria-label={t.heading}
      style={{
        background: "var(--color-paper)",
        color: "var(--color-ink)",
        border: "1px solid var(--color-cinnabar-dark)",
        borderRadius: "16px",
        padding: "20px",
      }}
    >
      <h1 style={{ color: "var(--color-cinnabar-dark)" }}>{t.heading}</h1>
      <p style={{ color: "var(--color-ink-secondary)" }}>{t.lead}</p>

      <div
        style={{
          background: "var(--color-paper-raised)",
          border: "1px solid var(--color-divider)",
          borderRadius: "12px",
          padding: "14px",
          marginTop: "12px",
        }}
      >
        <h2>{t.consequencesHeading}</h2>
        <ul>
          <li>{t.consequenceStopActivity}</li>
          <li>{t.consequenceRevokeChannels}</li>
          <li>{t.consequenceClearProfile}</li>
        </ul>
      </div>

      <div
        data-c142-parent-untouched="true"
        style={{
          background: "var(--color-jade-soft)",
          color: "var(--color-jade-ink)",
          border: "1px solid var(--color-divider)",
          borderRadius: "12px",
          padding: "12px",
          marginTop: "12px",
        }}
      >
        {t.parentScopeNotice}
      </div>

      <div
        data-c142-retention-notice="true"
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
        <p style={{ margin: "0 0 8px" }}>{t.retentionNotice}</p>
        <p style={{ margin: 0 }}>{t.obligationsNotice}</p>
      </div>

      <div style={{ display: "flex", gap: "10px", marginTop: "16px" }}>
        <button
          type="button"
          data-c142-action="cancel"
          disabled={submitting}
          onClick={onCancel}
          style={{
            background: "var(--color-card-surface)",
            color: "var(--color-ink)",
            border: "1px solid var(--color-divider)",
            borderRadius: "10px",
            padding: "10px 16px",
          }}
        >
          {t.cancel}
        </button>
        <button
          type="button"
          data-c142-action="confirm-delete"
          disabled={submitting}
          onClick={onConfirmDelete}
          style={{
            background: "var(--color-cinnabar-dark)",
            color: "var(--color-paper-raised)",
            border: "none",
            borderRadius: "10px",
            padding: "10px 16px",
            fontWeight: 600,
          }}
        >
          {submitting ? t.confirming : t.confirm}
        </button>
      </div>
    </section>
  );
}
