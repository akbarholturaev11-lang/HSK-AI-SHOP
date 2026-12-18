// Step 5.2. Copy for SKU media provenance, rights and accuracy review.
// Tajik first, Russian second.
import type {
  MediaAccuracyBlocker,
  MediaAccuracyState,
  MediaRightsState,
  MediaStatus,
} from "@hsk-ai-shop/shared";
import type { Lang } from "../access/copy";

export interface MediaCopy {
  title: string;
  subtitle: string;
  empty: string;
  evidenceLabel: string;
  sourceRevisionLabel: string;
  rightsLabel: string;
  accuracyLabel: string;
  blockerLabel: string;
  altTjLabel: string;
  altRuLabel: string;
  colorLabel: string;
  preservedColorLabel: string;
  squareWebpReady: string;
  publicBlockedNote: string;
  evidencePreservedNote: string;
  approveButton: string;
  blockButton: string;
  saving: string;
  saved: string;
  statusLabels: Record<MediaStatus, string>;
  rightsLabels: Record<MediaRightsState, string>;
  accuracyLabels: Record<MediaAccuracyState, string>;
  blockerLabels: Record<MediaAccuracyBlocker, string>;
}

export const MEDIA_COPY: Record<Lang, MediaCopy> = {
  tj: {
    title: "Тасвирҳои SKU, ҳуқуқ ва дақиқӣ",
    subtitle: "Ҳар як тасвир ба далели аслӣ пайваст аст. WebP-и 1:1 танҳо пас аз тасдиқи ҳуқуқ ва дақиқӣ сохта мешавад.",
    empty: "Барои ин SKU ҳанӯз тасвири далелӣ пайваст нашудааст.",
    evidenceLabel: "Далели аслӣ",
    sourceRevisionLabel: "Нусхаи манбаъ",
    rightsLabel: "Ҳуқуқи истифода",
    accuracyLabel: "Дақиқии тасвир",
    blockerLabel: "Сабаби манъ",
    altTjLabel: "Матни алтернативӣ (TJ)",
    altRuLabel: "Матни алтернативӣ (RU)",
    colorLabel: "Ранги дақиқ",
    preservedColorLabel: "Ранги ҳифзшуда дар WebP",
    squareWebpReady: "WebP 1:1 омода барои намоиш",
    publicBlockedNote: "Намоиши оммавӣ манъ шудааст",
    evidencePreservedNote: "Далели аслӣ бетағйир нигоҳ дошта мешавад.",
    approveButton: "Тасдиқ ва сохтани WebP 1:1",
    blockButton: "Манъ кардан (нигоҳ доштани далел)",
    saving: "Сабт шуда истодааст…",
    saved: "Тағйирот сабт шуд.",
    statusLabels: {
      PENDING: "Дар интизори санҷиш",
      APPROVED: "Тасдиқшуда (оммавӣ)",
      BLOCKED: "Манъшуда",
      RETIRED: "Бойгонӣ",
    },
    rightsLabels: {
      UNKNOWN: "Номаълум",
      VERIFIED_OWNED: "Моликияти тасдиқшуда",
      VERIFIED_SUPPLIER_LICENSE: "Иҷозати таъминкунанда",
      DENIED: "Радшуда",
    },
    accuracyLabels: {
      PENDING: "Санҷида нашудааст",
      APPROVED: "Мувофиқ аст",
      MISMATCHED: "Номувофиқ аст",
    },
    blockerLabels: {
      color_mismatch: "Ранг мувофиқ нест",
      accessory_added: "Ашёи иловагӣ дар тасвир",
      qty_mismatch: "Шумораи маҷмӯъ мувофиқ нест",
      spec_mismatch: "Хусусият мувофиқ нест",
      ai_altered_content: "Тағйироти сунъии тасвир",
    },
  },
  ru: {
    title: "Медиа SKU, права и точность",
    subtitle: "Каждый снимок привязан к оригинальному файлу. Квадратный WebP 1:1 создаётся только после проверки прав и точности.",
    empty: "К этому SKU ещё не привязаны исходные изображения.",
    evidenceLabel: "Исходный файл",
    sourceRevisionLabel: "Ревизия источника",
    rightsLabel: "Права использования",
    accuracyLabel: "Точность изображения",
    blockerLabel: "Причина блокировки",
    altTjLabel: "Alt-текст (TJ)",
    altRuLabel: "Alt-текст (RU)",
    colorLabel: "Точный цвет",
    preservedColorLabel: "Сохранённый цвет в WebP",
    squareWebpReady: "Квадратный WebP 1:1 готов к показу",
    publicBlockedNote: "Публичный показ заблокирован",
    evidencePreservedNote: "Оригинальный файл сохранён без потерь.",
    approveButton: "Одобрить и создать WebP 1:1",
    blockButton: "Заблокировать (сохранить оригинал)",
    saving: "Сохранение…",
    saved: "Изменения сохранены.",
    statusLabels: {
      PENDING: "Ожидает проверки",
      APPROVED: "Одобрено (публично)",
      BLOCKED: "Заблокировано",
      RETIRED: "В архиве",
    },
    rightsLabels: {
      UNKNOWN: "Неизвестно",
      VERIFIED_OWNED: "Собственная съёмка",
      VERIFIED_SUPPLIER_LICENSE: "Лицензия поставщика",
      DENIED: "Права отклонены",
    },
    accuracyLabels: {
      PENDING: "Не проверено",
      APPROVED: "Соответствует SKU",
      MISMATCHED: "Несоответствие",
    },
    blockerLabels: {
      color_mismatch: "Несоответствие цвета",
      accessory_added: "Лишние аксессуары на фото",
      qty_mismatch: "Несоответствие количества",
      spec_mismatch: "Несоответствие характеристик",
      ai_altered_content: "Искажено ИИ-обработкой",
    },
  },
};
