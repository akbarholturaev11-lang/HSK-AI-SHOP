// Step 10.7. A06.2 Owner-only actual bank evidence reconciliation copy (TJ + RU only).
export type PaymentsLocale = "tj" | "ru";

export interface PaymentsReconcileCopy {
  title: string;
  subtitle: string;
  ownerOnlyNotice: string;
  ownerOnlyBlocked: string;
  orderLabel: string;
  expectedDueLabel: string;
  confirmedLabel: string;
  shortfallLabel: string;
  excessRefundLabel: string;
  receivingSnapshotTitle: string;
  versionPrefix: string;
  screenshotNotProofNote: string;
  shortfallNote: string;
  excessNote: string;
  lateNote: string;
  rejectedNote: string;
  ambiguousNote: string;
  bankRefLabel: string;
  currencyLabel: string;
  actualAmountLabel: string;
  receivedAtLabel: string;
  verifyButton: string;
  rejectButton: string;
  settleExcessButton: string;
  statusExact: string;
  statusPartial: string;
  statusExcess: string;
  statusLate: string;
  statusPendingRefund: string;
  statusRefundedManually: string;
  rejectionReasonLabels: Record<
    | "unreadable_image"
    | "amount_mismatch"
    | "wrong_account"
    | "missing_reference"
    | "duplicate_screenshot"
    | "not_found_in_bank_yet",
    string
  >;
}

export const PAYMENTS_RECONCILE_COPY: Record<PaymentsLocale, PaymentsReconcileCopy> = {
  tj: {
    title: "A06.2 — Санҷиши воқеии интиқоли бонкӣ",
    subtitle: "Танҳо соҳиб воридшавии воқеии маблағро аз рӯи рақами ягонаи бонкӣ, асъор, ният ва маблағ тасдиқ мекунад.",
    ownerOnlyNotice: "Танҳо барои соҳиб: як амалиёти бонкӣ ҳеҷ гоҳ ду фармоишро намепӯшонад.",
    ownerOnlyBlocked: "Дастрасӣ манъ аст: танҳо соҳиб метавонад интиқоли бонкиро тасдиқ ё рад кунад.",
    orderLabel: "Фармоиш",
    expectedDueLabel: "Маблағи интизоршаванда",
    confirmedLabel: "Воқеан тасдиқшуда",
    shortfallLabel: "Фарқи норасо",
    excessRefundLabel: "Зиёдатии баргардониданӣ",
    receivingSnapshotTitle: "Нусхаи таърихии реквизит",
    versionPrefix: "Версия",
    screenshotNotProofNote: "Акси расид танҳо далели пешакӣ аст ва ба худӣ худ пардохт ё харидро иҷозат намедиҳад.",
    shortfallNote: "Маблағи воқеӣ ҳифз мешавад; фарқи норасо қарзи Салам ҳисоб намешавад ва харидро иҷозат намедиҳад.",
    excessNote: "Маблағи зиёдатӣ ӯҳдадории баргардонидан аст — даромад ё ҳамён нест; соҳиб дастӣ бармегардонад.",
    lateNote: "Интиқоли деррасида ҳифз карда мешавад ва ба таври худкор Салам ташкил намекунад.",
    rejectedNote: "Рад кардани расид исботи набудани маблағ, бекоркунии фармоиш ё иҷозати харид нест.",
    ambiguousNote: "Дархости норавшан дар санҷиш ҳифз мешавад; пардохти такрорӣ талаб карда намешавад.",
    bankRefLabel: "Рақами ягонаи бонкӣ",
    currencyLabel: "Асъор",
    actualAmountLabel: "Маблағи воқеӣ",
    receivedAtLabel: "Вақти воридшавӣ",
    verifyButton: "Тасдиқи воридшавии бонкӣ",
    rejectButton: "Рад кардани расид бо сабаб",
    settleExcessButton: "Қайди баргардонидани зиёдатӣ",
    statusExact: "Пурра тасдиқ шуд",
    statusPartial: "Қисман тасдиқ шуд",
    statusExcess: "Бо зиёдатӣ тасдиқ шуд",
    statusLate: "Дер расид — ҳифз шуд",
    statusPendingRefund: "Интизори баргардонидани дастӣ",
    statusRefundedManually: "Дастӣ баргардонида шуд",
    rejectionReasonLabels: {
      unreadable_image: "Акси расид хонда намешавад",
      amount_mismatch: "Маблағ мувофиқ нест",
      wrong_account: "Реквизит нодуруст аст",
      missing_reference: "Рақами бонкӣ дида намешавад",
      duplicate_screenshot: "Акси такрорӣ",
      not_found_in_bank_yet: "Ҳанӯз дар баёнияи бонкӣ нест",
    },
  },
  ru: {
    title: "A06.2 — Сверка фактических банковских поступлений",
    subtitle: "Только владелец подтверждает фактическое поступление по уникальному номеру, валюте, намерению и сумме.",
    ownerOnlyNotice: "Только для владельца: одна банковская транзакция никогда не закрывает два заказа.",
    ownerOnlyBlocked: "Доступ запрещён: только владелец может подтверждать или отклонять поступления.",
    orderLabel: "Заказ",
    expectedDueLabel: "Ожидаемая сумма",
    confirmedLabel: "Фактически подтверждено",
    shortfallLabel: "Недостающая разница",
    excessRefundLabel: "Переплата к возврату",
    receivingSnapshotTitle: "Исторический снимок реквизитов",
    versionPrefix: "Версия",
    screenshotNotProofNote: "Скриншот чека сам по себе не подтверждает оплату и не даёт права на закупку.",
    shortfallNote: "Подтверждённая часть сохраняется; разница не образует долг по Саламу и не разрешает закупку.",
    excessNote: "Переплата — отдельное обязательство по возврату (не выручка и не кошелёк); владелец возвращает вручную.",
    lateNote: "Позднее поступление сохраняется как защищённое обязательство и не формирует Салам автоматически.",
    rejectedNote: "Отклонение чека не является доказательством отсутствия средств, отменой заказа или правом на закупку.",
    ambiguousNote: "Спорное поступление защищено на сверке; повторная оплата не требуется.",
    bankRefLabel: "Уникальный номер операции",
    currencyLabel: "Валюта",
    actualAmountLabel: "Фактическая сумма",
    receivedAtLabel: "Время поступления",
    verifyButton: "Подтвердить по банку",
    rejectButton: "Отклонить чек с причиной",
    settleExcessButton: "Отметить ручной возврат переплаты",
    statusExact: "Подтверждено точно",
    statusPartial: "Частично подтверждено",
    statusExcess: "Подтверждено с переплатой",
    statusLate: "Позднее поступление — сохранено",
    statusPendingRefund: "Ожидает ручного возврата",
    statusRefundedManually: "Возвращено вручную",
    rejectionReasonLabels: {
      unreadable_image: "Фото чека нечитаемо",
      amount_mismatch: "Сумма не совпадает",
      wrong_account: "Неверные реквизиты",
      missing_reference: "Нет номера транзакции",
      duplicate_screenshot: "Повторный скриншот",
      not_found_in_bank_yet: "Пока нет в банковской выписке",
    },
  },
};
