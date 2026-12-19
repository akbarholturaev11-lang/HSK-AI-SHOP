// Step 8.1: C13.2 Add/Edit Address Form (PLAN S04.01l).
// Structured Tajikistan locality selector, optional street details for
// warehouse pickup, recipient name, phone, delivery note, and single default toggle.
import type { Lang } from "../locales";
import type { LocalityOption } from "./C131Addresses";

export interface AddressFormValues {
  label: string;
  localityId: string;
  recipientName: string;
  contactPhone: string;
  streetDetails: string;
  deliveryNote: string;
  setAsDefault: boolean;
}

export interface C132AddressFormProps {
  locale: Lang;
  mode: "create" | "edit";
  localities: readonly LocalityOption[];
  values: AddressFormValues;
  errorMessage?: string | null;
  onBack?: () => void;
  onChange?: (next: AddressFormValues) => void;
  onSubmit?: (values: AddressFormValues) => void;
}

const C132_COPY: Record<
  Lang,
  {
    back: string;
    createHeading: string;
    editHeading: string;
    labelField: string;
    localityField: string;
    localityPlaceholder: string;
    recipientField: string;
    phoneField: string;
    streetField: string;
    streetOptionalHint: string;
    noteField: string;
    defaultToggle: string;
    saveBtn: string;
  }
> = {
  tj: {
    back: "Бозгашт",
    createHeading: "Суроғаи нав",
    editHeading: "Таҳрири суроға",
    labelField: "Номи суроға (масалан, Хона ё Кор)",
    localityField: "Шаҳр ё ноҳия",
    localityPlaceholder: "Аз рӯйхат интихоб кунед",
    recipientField: "Номи қабулкунанда",
    phoneField: "Рақами телефон",
    streetField: "Кӯча ва хона (ихтиёрӣ барои гирифтан аз анбор)",
    streetOptionalHint: "Агар аз анбор мегиред, ин майдонро холӣ гузоштан мумкин аст.",
    noteField: "Эзоҳ барои расонидан (ихтиёрӣ)",
    defaultToggle: "Ҳамчун суроғаи асосӣ сабт кардан",
    saveBtn: "Сабт кардан",
  },
  ru: {
    back: "Назад",
    createHeading: "Новый адрес",
    editHeading: "Редактирование адреса",
    labelField: "Название адреса (например, Дом или Работа)",
    localityField: "Город или район",
    localityPlaceholder: "Выберите из списка",
    recipientField: "Имя получателя",
    phoneField: "Номер телефона",
    streetField: "Улица и дом (необязательно для самовывоза со склада)",
    streetOptionalHint: "Если выбираете самовывоз со склада, поле можно оставить пустым.",
    noteField: "Комментарий к доставке (необязательно)",
    defaultToggle: "Сделать основным адресом",
    saveBtn: "Сохранить",
  },
};

export function C132AddressForm({
  locale,
  mode,
  localities,
  values,
  errorMessage,
  onBack,
  onChange,
  onSubmit,
}: C132AddressFormProps) {
  const t = C132_COPY[locale];
  const heading = mode === "create" ? t.createHeading : t.editHeading;

  const update = <K extends keyof AddressFormValues>(key: K, val: AddressFormValues[K]) => {
    onChange?.({ ...values, [key]: val });
  };

  return (
    <section
      data-c132-address-form={mode}
      aria-label={heading}
      style={{
        background: "var(--color-paper)",
        color: "var(--color-ink)",
        border: "1px solid var(--color-divider)",
        borderRadius: "16px",
        padding: "20px",
      }}
    >
      <header style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "16px" }}>
        <button type="button" onClick={onBack} data-c132-action="back" aria-label={t.back}>
          {t.back}
        </button>
        <h1>{heading}</h1>
      </header>

      {errorMessage ? (
        <div
          role="alert"
          data-c132-error="true"
          style={{
            background: "var(--color-cinnabar-soft)",
            color: "var(--color-cinnabar-dark)",
            borderRadius: "10px",
            padding: "10px",
            marginBottom: "12px",
          }}
        >
          {errorMessage}
        </div>
      ) : null}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit?.(values);
        }}
        style={{ display: "grid", gap: "12px" }}
      >
        <label>
          <span>{t.labelField}</span>
          <input
            type="text"
            name="label"
            required
            value={values.label}
            onChange={(e) => update("label", e.target.value)}
          />
        </label>

        <label>
          <span>{t.localityField}</span>
          <select
            name="localityId"
            required
            data-c132-select="locality"
            value={values.localityId}
            onChange={(e) => update("localityId", e.target.value)}
          >
            <option value="">{t.localityPlaceholder}</option>
            {localities.map((loc) => (
              <option key={loc.id} value={loc.id}>
                {locale === "tj" ? loc.labelTj : loc.labelRu}
              </option>
            ))}
          </select>
        </label>

        <label>
          <span>{t.recipientField}</span>
          <input
            type="text"
            name="recipientName"
            required
            value={values.recipientName}
            onChange={(e) => update("recipientName", e.target.value)}
          />
        </label>

        <label>
          <span>{t.phoneField}</span>
          <input
            type="tel"
            name="contactPhone"
            required
            value={values.contactPhone}
            onChange={(e) => update("contactPhone", e.target.value)}
          />
        </label>

        <label>
          <span>{t.streetField}</span>
          <input
            type="text"
            name="streetDetails"
            value={values.streetDetails}
            onChange={(e) => update("streetDetails", e.target.value)}
          />
          <small style={{ color: "var(--color-ink-secondary)" }}>{t.streetOptionalHint}</small>
        </label>

        <label>
          <span>{t.noteField}</span>
          <input
            type="text"
            name="deliveryNote"
            value={values.deliveryNote}
            onChange={(e) => update("deliveryNote", e.target.value)}
          />
        </label>

        <label style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <input
            type="checkbox"
            name="setAsDefault"
            checked={values.setAsDefault}
            onChange={(e) => update("setAsDefault", e.target.checked)}
          />
          <span>{t.defaultToggle}</span>
        </label>

        <button
          type="submit"
          data-c132-action="submit"
          style={{
            background: "var(--color-cinnabar-dark)",
            color: "var(--color-paper-raised)",
            border: "none",
            borderRadius: "10px",
            padding: "10px 16px",
            fontWeight: 600,
          }}
        >
          {t.saveBtn}
        </button>
      </form>
    </section>
  );
}
