// Step 12.4. A06.3 Refund payout admin copy — strictly TJ + RU (zero Uzbek chars).
export type RefundAdminLang = "tj" | "ru";

export interface RefundAdminCopy {
  title: string;
  subtitle: string;
  empty: string;
  sourceSalam: string;
  sourceAgency: string;
  undisputedLabel: string;
  disputedHeldLabel: string;
  destinationLabel: string;
  versionPrefix: string;
  statusPendingReview: string;
  statusApprovedDest: string;
  statusRejectedDest: string;
  changedDestWarning: string;
  intentApprovedPending: string;
  intentInProgress: string;
  intentUnknown: string;
  intentVerified: string;
  intentFailed: string;
  approvalNotPayoutNote: string;
  evidencePlaceholder: string;
  obligationsEndedLabel: string;
  btnApproveDest: string;
  btnInitiate: string;
  btnConfirm: string;
  errEvidenceRequired: string;
  errForbiddenSecret: string;
}

export const REFUND_ADMIN_COPY: Record<RefundAdminLang, RefundAdminCopy> = {
  tj: {
    title: "Пардохти баргардониш (A06.3)",
    subtitle: "Тасдиқи реквизит, интиқоли дастӣ ва сабти далели бонкӣ",
    empty: "Пардохти фаъоли баргардониш нест.",
    sourceSalam: "Салам (12.2)",
    sourceAgency: "Ваколат (12.3)",
    undisputedLabel: "Маблағи бебаҳс",
    disputedHeldLabel: "Дар баррасӣ",
    destinationLabel: "Реквизити муштарӣ",
    versionPrefix: "v",
    statusPendingReview: "Дар интизори санҷиш",
    statusApprovedDest: "Реквизит тасдиқ шуд",
    statusRejectedDest: "Реквизит рад шуд",
    changedDestWarning: "Реквизит иваз шуд — пеш аз пардохт санҷиши соҳиб ҳатмист.",
    intentApprovedPending: "Тасдиқ шуд (ҳанӯз пардохт нашудааст)",
    intentInProgress: "Интиқол дар раванд",
    intentUnknown: "Натиҷа номаълум — аввал аниқ кунед",
    intentVerified: "Пардохт бо далел тасдиқ шуд",
    intentFailed: "Интиқол ноком шуд — ӯҳдадорӣ боқӣ аст",
    approvalNotPayoutNote: "Тасдиқ маънои пардохтро надорад; далели воқеии интиқол лозим аст.",
    evidencePlaceholder: "Рақами квитансия / далели бонкӣ",
    obligationsEndedLabel: "Ӯҳдадориҳои пардохт анҷом ёфтанд (хабар ба ҳазфи ҳисоб)",
    btnApproveDest: "Тасдиқи реквизит",
    btnInitiate: "Оғози интиқоли дастӣ",
    btnConfirm: "Тасдиқи пардохт бо далел",
    errEvidenceRequired: "Рақами далели интиқолро ворид кунед (ҳадди ақал 3 аломат).",
    errForbiddenSecret: "PIN, CVV, OTP ё паролро ворид накунед.",
  },
  ru: {
    title: "Выплаты возвратов (A06.3)",
    subtitle: "Проверка реквизитов, ручной перевод и фиксация банковского доказательства",
    empty: "Активных выплат возврата нет.",
    sourceSalam: "Салам (12.2)",
    sourceAgency: "Агентский расчёт (12.3)",
    undisputedLabel: "Бесспорная сумма",
    disputedHeldLabel: "На сверке",
    destinationLabel: "Реквизиты клиента",
    versionPrefix: "v",
    statusPendingReview: "Ожидает проверки",
    statusApprovedDest: "Реквизиты проверены",
    statusRejectedDest: "Реквизиты отклонены",
    changedDestWarning: "Реквизиты изменены — требуется проверка владельца перед выплатой.",
    intentApprovedPending: "Одобрено (ещё не выплачено)",
    intentInProgress: "Перевод выполняется",
    intentUnknown: "Статус неизвестен — сначала сверьте перевод",
    intentVerified: "Выплата подтверждена доказательством",
    intentFailed: "Перевод не прошёл — обязательство сохранено",
    approvalNotPayoutNote: "Одобрение не равно выплате; требуется фактическое подтверждение перевода.",
    evidencePlaceholder: "Номер квитанции / банковского перевода",
    obligationsEndedLabel: "Обязательства завершены (уведомить удаление аккаунта)",
    btnApproveDest: "Одобрить реквизиты",
    btnInitiate: "Начать ручной перевод",
    btnConfirm: "Подтвердить выплату",
    errEvidenceRequired: "Укажите референс перевода (минимум 3 символа).",
    errForbiddenSecret: "Не указывайте PIN, CVV, OTP или пароль.",
  },
};
