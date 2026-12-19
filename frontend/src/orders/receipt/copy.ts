// Step 11.5. C09.3 Common per-unit receipt confirmation, notices & storage responsibility copy (TJ + RU only).
export type ReceiptLocale = "tj" | "ru";

export interface ReceiptCopy {
  title: string;
  unitsProgressLabel: string;
  remainingUnitsLabel: string;
  disputedUnitsLabel: string;
  partialHandoverNote: string;
  commonAuthorityNote: string;
  noTimerForfeitureNote: string;
  confirmReceiptButton: string;
  reportIssueButton: string;
  reminder24hNotice: string;
  attention72hNotice: string;
  paidStorageStartedNotice: string;
  storageDirectCarrierNote: string;
  storageExceptionOpenNotice: string;
  allReceivedLabel: string;
}

export const RECEIPT_CONFIRMATION_COPY: Record<ReceiptLocale, ReceiptCopy> = {
  tj: {
    title: "Тасдиқи гирифтани фармоиш (C09.3)",
    unitsProgressLabel: "Гирифта шуд",
    remainingUnitsLabel: "Боқимонда (кушода)",
    disputedUnitsLabel: "Дар баррасӣ",
    partialHandoverNote: "Ҳангоми супоридани қисмӣ танҳо миқдори тасдиқшуда пӯшида мешавад; боқимонда кушода мемонад.",
    commonAuthorityNote: "Тасдиқи гирифтан танҳо бо далели воқеии супоридани карго ё тасдиқи муштарии ваколатдор анҷом мешавад.",
    noTimerForfeitureNote: "Гузаштани вақт ҳеҷ гоҳ молро супоридашуда ҳисоб намекунад ва ҳуқуқи қонунии гирифтанро бекор намекунад.",
    confirmReceiptButton: "Гирифтанро тасдиқ мекунам",
    reportIssueButton: "Мушкилро хабар додан",
    reminder24hNotice: "Ёдраскунии 24-соата: бори шумо ҳанӯз барои гирифтан кушода аст.",
    attention72hNotice: "Таваҷҷуҳи 72-соата: ҳолати гирифтан ба баррасии маъмур фиристода шуд.",
    paidStorageStartedNotice: "Нигоҳдории пулакии анбори карго оғоз шуд.",
    storageDirectCarrierNote: "Ҳаққи нигоҳдории қонуниро танҳо карго мустақиман ҳисоб ва қабул мекунад (пардохти Shop нест).",
    storageExceptionOpenNotice: "Масъалаи нигоҳдорӣ дар баррасии маъмур аст; ҳуқуқи қонунии гирифтан нигоҳ дошта мешавад.",
    allReceivedLabel: "Ҳамаи воҳидҳо бо далел гирифта шуданд",
  },
  ru: {
    title: "Подтверждение получения заказа (C09.3)",
    unitsProgressLabel: "Получено",
    remainingUnitsLabel: "Осталось (открыто)",
    disputedUnitsLabel: "На рассмотрении",
    partialHandoverNote: "При частичной выдаче закрывается только подтверждённое количество; остальные единицы остаются открытыми.",
    commonAuthorityNote: "Получение подтверждается только по фактическому доказательству выдачи карго или авторизованному подтверждению клиента.",
    noTimerForfeitureNote: "Истечение времени никогда не засчитывает получение и не лишает законного права на получение товара.",
    confirmReceiptButton: "Подтвердить получение",
    reportIssueButton: "Сообщить о проблеме",
    reminder24hNotice: "Напоминание через 24 часа: заказ всё ещё открыт к получению.",
    attention72hNotice: "Внимание 72 часа: статус выдачи передан на проверку администратору.",
    paidStorageStartedNotice: "Началось платное хранение на складе карго.",
    storageDirectCarrierNote: "Законную плату за хранение рассчитывает и принимает напрямую перевозчик (это не сбор Shop).",
    storageExceptionOpenNotice: "Вопрос по хранению передан в разбор администратору; законное право на получение сохраняется.",
    allReceivedLabel: "Все единицы получены с подтверждением",
  },
};
