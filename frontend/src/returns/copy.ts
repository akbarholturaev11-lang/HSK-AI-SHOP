// Step 12.1. C10.1–C10.4 Customer returns & cancellation cases UI copy (TJ + RU only).
export type ReturnsLocale = "tj" | "ru";

export interface ReturnsCopy {
  title: string;
  activeTabLabel: string;
  historyTabLabel: string;
  caseLabel: string;
  orderLabel: string;
  quantityLabel: string;
  amountLabel: string;
  statusLabel: string;
  supportFallbackNote: string;
  noForcedPhotoNote: string;
  transferEvidenceRequiredNote: string;
  privateDestinationHiddenNote: string;
  laklakUnavailableNote: string;
  emptyActiveText: string;
  emptyHistoryText: string;
}

export const RETURNS_UI_COPY: Record<ReturnsLocale, ReturnsCopy> = {
  tj: {
    title: "Бекоркунӣ ва баргардонидан (C10)",
    activeTabLabel: "Фаъол",
    historyTabLabel: "Таърих",
    caseLabel: "Муроҷиат",
    orderLabel: "Фармоиш",
    quantityLabel: "Миқдор",
    amountLabel: "Маблағ",
    statusLabel: "Ҳолат",
    supportFallbackNote: "Агар акс ё далел дастрас набошад, муроҷиати қонунӣ тавассути дастгирӣ ба қайд гирифта мешавад.",
    noForcedPhotoNote: "Акс танҳо вақте пурсида мешавад, ки воқеан дастрас бошад; бе акс низ ҳуқуқи муроҷиат нигоҳ дошта мешавад.",
    transferEvidenceRequiredNote: "Баргардонидани маблағ танҳо пас аз далели воқеии интиқол анҷомёфта ҳисоб мешавад.",
    privateDestinationHiddenNote: "Маълумоти шахсии интиқол дар саҳифаи умумӣ ошкор карда намешавад.",
    laklakUnavailableNote: "Фармоишҳои LakLak тавассути Shop баргардонида намешаванд.",
    emptyActiveText: "Муроҷиатҳои фаъол нестанд.",
    emptyHistoryText: "Таърихи муроҷиатҳо холӣ аст.",
  },
  ru: {
    title: "Отмены и возвраты (C10)",
    activeTabLabel: "Активные",
    historyTabLabel: "История",
    caseLabel: "Обращение",
    orderLabel: "Заказ",
    quantityLabel: "Количество",
    amountLabel: "Сумма",
    statusLabel: "Статус",
    supportFallbackNote: "Если фото или доказательство недоступно, законное обращение регистрируется через поддержку.",
    noForcedPhotoNote: "Фото запрашивается только при разумной доступности; отсутствие фото не блокирует законное обращение.",
    transferEvidenceRequiredNote: "Возврат средств считается завершённым только при наличии фактического подтверждения перевода.",
    privateDestinationHiddenNote: "Приватные реквизиты назначения не раскрываются.",
    laklakUnavailableNote: "Заказы LakLak не оформляются на возврат через Shop.",
    emptyActiveText: "Нет активных обращений.",
    emptyHistoryText: "История обращений пуста.",
  },
};
