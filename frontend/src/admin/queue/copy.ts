// Step 14.3. A03.1 Owner actionable queue copy — strictly TJ + RU (zero Uzbek chars).
export type QueueLang = "tj" | "ru";

export interface QueueCopy {
  title: string;
  subtitle: string;
  empty: string;
  catPayment: string;
  catProcurement: string;
  catException: string;
  urgencyCritical: string;
  urgencyHigh: string;
  urgencyNormal: string;
  retryPrefix: string;
  btnExecute: string;
}

export const QUEUE_COPY: Record<QueueLang, QueueCopy> = {
  tj: {
    title: "Навбати амалҳои соҳиб (A03.1)",
    subtitle: "Рӯйхати ягонаи амалҳои муҳим аз рӯи афзалият ва вақт",
    empty: "Айни ҳол амали фаъол нест.",
    catPayment: "Тасдиқи пардохт",
    catProcurement: "Харид",
    catException: "Баррасӣ / баргардониш",
    urgencyCritical: "Фаврӣ",
    urgencyHigh: "Муҳим",
    urgencyNormal: "Оддӣ",
    retryPrefix: "Хатои қаблӣ (нигоҳ дошта шуд):",
    btnExecute: "Иҷро тавассути модули расмӣ",
  },
  ru: {
    title: "Очередь действий владельца (A03.1)",
    subtitle: "Единый список уникальных задач по срочности и возрасту",
    empty: "Открытых действий сейчас нет.",
    catPayment: "Подтверждение оплаты",
    catProcurement: "Закупка",
    catException: "Исключение / возврат",
    urgencyCritical: "Срочно",
    urgencyHigh: "Важно",
    urgencyNormal: "Обычно",
    retryPrefix: "Предыдущая ошибка (задача сохранена):",
    btnExecute: "Выполнить через доменный обработчик",
  },
};
