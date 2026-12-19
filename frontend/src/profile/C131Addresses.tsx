// Step 8.1: C13.1 Saved Addresses list screen (PLAN S04.01l).
// Accessible Back + heading, structured Tajikistan locality-only preference for
// warehouse pickup, saved address cards with masked phone preview, single default
// indicator, and edit/remove controls.
import type { Lang } from "../locales";

export interface LocalityOption {
  id: string;
  labelTj: string;
  labelRu: string;
}

export interface SavedAddressCard {
  id: string;
  label: string;
  recipientName: string;
  maskedPhone: string;
  localityId: string;
  localityLabelTj: string;
  localityLabelRu: string;
  streetDetails: string | null;
  deliveryNote: string | null;
  isDefault: boolean;
}

export interface C131AddressesProps {
  locale: Lang;
  addresses: readonly SavedAddressCard[];
  localities: readonly LocalityOption[];
  defaultLocalityId: string | null;
  onBack?: () => void;
  onAddAddress?: () => void;
  onSelectDefaultLocality?: (localityId: string) => void;
  onSetDefaultAddress?: (addressId: string) => void;
  onEditAddress?: (addressId: string) => void;
  onDeleteAddress?: (addressId: string) => void;
}

const C131_COPY: Record<
  Lang,
  {
    back: string;
    heading: string;
    addBtn: string;
    defaultLocalityLabel: string;
    defaultLocalityHint: string;
    selectLocalityPlaceholder: string;
    defaultBadge: string;
    makeDefaultBtn: string;
    editBtn: string;
    deleteBtn: string;
    emptyList: string;
    immutableOrderNote: string;
  }
> = {
  tj: {
    back: "Бозгашт",
    heading: "Суроғаҳои сабтшуда",
    addBtn: "Иловаи суроға",
    defaultLocalityLabel: "Шаҳр ё ноҳияи асосӣ (барои гирифтан аз анбор низ кофист)",
    defaultLocalityHint: "Шумо метавонед танҳо шаҳр/ноҳияро сабт кунед бе ворид кардани суроғаи хона.",
    selectLocalityPlaceholder: "Шаҳр ё ноҳияро интихоб кунед",
    defaultBadge: "Асосӣ",
    makeDefaultBtn: "Асосӣ кардан",
    editBtn: "Таҳрир",
    deleteBtn: "Нест кардан",
    emptyList: "Ҳанӯз суроғаи сабтшуда нест.",
    immutableOrderNote: "Тағйир ё нест кардани суроға ба фармоишҳои аллакай қабулшуда таъсир намекунад.",
  },
  ru: {
    back: "Назад",
    heading: "Сохранённые адреса",
    addBtn: "Добавить адрес",
    defaultLocalityLabel: "Основной город или район (подходит и для самовывоза со склада)",
    defaultLocalityHint: "Можно сохранить только населённый пункт без указания улицы и дома.",
    selectLocalityPlaceholder: "Выберите город или район",
    defaultBadge: "Основной",
    makeDefaultBtn: "Сделать основным",
    editBtn: "Изменить",
    deleteBtn: "Удалить",
    emptyList: "Сохранённых адресов пока нет.",
    immutableOrderNote: "Изменение или удаление адреса не затрагивает уже принятые заказы.",
  },
};

export function C131Addresses({
  locale,
  addresses,
  localities,
  defaultLocalityId,
  onBack,
  onAddAddress,
  onSelectDefaultLocality,
  onSetDefaultAddress,
  onEditAddress,
  onDeleteAddress,
}: C131AddressesProps) {
  const t = C131_COPY[locale];

  return (
    <section
      data-c131-addresses="true"
      data-c131-count={String(addresses.length)}
      data-c131-default-locality={defaultLocalityId ?? "none"}
      aria-label={t.heading}
      style={{
        background: "var(--color-paper)",
        color: "var(--color-ink)",
        border: "1px solid var(--color-divider)",
        borderRadius: "16px",
        padding: "20px",
      }}
    >
      <header
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: "16px",
        }}
      >
        <button type="button" onClick={onBack} data-c131-action="back" aria-label={t.back}>
          {t.back}
        </button>
        <h1>{t.heading}</h1>
        <button
          type="button"
          onClick={onAddAddress}
          data-c131-action="add"
          style={{
            background: "var(--color-cinnabar-dark)",
            color: "var(--color-paper-raised)",
            border: "none",
            borderRadius: "10px",
            padding: "8px 12px",
          }}
        >
          {t.addBtn}
        </button>
      </header>

      <div
        data-c131-locality-preference="true"
        style={{
          background: "var(--color-card-surface)",
          border: "1px solid var(--color-divider)",
          borderRadius: "12px",
          padding: "12px",
          marginBottom: "16px",
        }}
      >
        <label htmlFor="c131-default-locality" style={{ display: "block", fontWeight: 600 }}>
          {t.defaultLocalityLabel}
        </label>
        <select
          id="c131-default-locality"
          data-c131-select="default_locality"
          value={defaultLocalityId ?? ""}
          onChange={(e) => {
            if (e.target.value) {
              onSelectDefaultLocality?.(e.target.value);
            }
          }}
          style={{ marginTop: "8px", width: "100%", padding: "8px" }}
        >
          <option value="">{t.selectLocalityPlaceholder}</option>
          {localities.map((loc) => (
            <option key={loc.id} value={loc.id}>
              {locale === "tj" ? loc.labelTj : loc.labelRu}
            </option>
          ))}
        </select>
        <p style={{ color: "var(--color-ink-secondary)", fontSize: "13px", marginTop: "6px" }}>
          {t.defaultLocalityHint}
        </p>
      </div>

      {addresses.length === 0 ? (
        <p data-c131-empty="true" style={{ color: "var(--color-ink-secondary)" }}>
          {t.emptyList}
        </p>
      ) : (
        <ul
          data-c131-list="true"
          style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: "10px" }}
        >
          {addresses.map((addr) => {
            const localityLabel = locale === "tj" ? addr.localityLabelTj : addr.localityLabelRu;
            return (
              <li
                key={addr.id}
                data-c131-address={addr.id}
                data-c131-default={addr.isDefault ? "true" : "false"}
                style={{
                  background: "var(--color-paper-raised)",
                  border: "1px solid var(--color-divider)",
                  borderRadius: "12px",
                  padding: "14px",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <strong>{addr.label}</strong>
                  {addr.isDefault ? (
                    <span
                      data-c131-default-badge="true"
                      style={{
                        background: "var(--color-jade-soft)",
                        color: "var(--color-jade-ink)",
                        borderRadius: "999px",
                        padding: "2px 8px",
                        fontSize: "12px",
                      }}
                    >
                      {t.defaultBadge}
                    </span>
                  ) : null}
                </div>
                <p style={{ margin: "6px 0 2px" }}>
                  {localityLabel}
                  {addr.streetDetails ? `, ${addr.streetDetails}` : ""}
                </p>
                <p style={{ color: "var(--color-ink-secondary)", fontSize: "13px", margin: 0 }}>
                  {addr.recipientName} · <span data-c131-masked-phone>{addr.maskedPhone}</span>
                </p>
                <div style={{ display: "flex", gap: "8px", marginTop: "10px" }}>
                  {!addr.isDefault ? (
                    <button
                      type="button"
                      data-c131-action="set_default"
                      onClick={() => onSetDefaultAddress?.(addr.id)}
                    >
                      {t.makeDefaultBtn}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    data-c131-action="edit"
                    onClick={() => onEditAddress?.(addr.id)}
                  >
                    {t.editBtn}
                  </button>
                  <button
                    type="button"
                    data-c131-action="delete"
                    onClick={() => onDeleteAddress?.(addr.id)}
                  >
                    {t.deleteBtn}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <p
        data-c131-immutable-note="true"
        style={{ color: "var(--color-ink-secondary)", fontSize: "13px", marginTop: "14px" }}
      >
        {t.immutableOrderNote}
      </p>
    </section>
  );
}
