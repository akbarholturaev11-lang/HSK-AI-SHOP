// Step 13.3. LakLak manual marketplace evidence admin copy — strictly TJ + RU (zero Uzbek chars).
export type MarketplaceLang = "tj" | "ru";

export interface MarketplaceAdminCopy {
  title: string;
  subtitle: string;
  readOnlyNotice: string;
  salesLabel: string;
  grossLabel: string;
  settlementsLabel: string;
  receivableLabel: string;
  stockLabel: string;
  unknownLabel: string;
  profitReconciled: string;
  profitPendingUnknownFee: string;
  unknownFeeWarning: string;
  externalKeyPlaceholder: string;
  evidencePlaceholder: string;
  btnRecordFact: string;
  errRequired: string;
}

export const MARKETPLACE_COPY: Record<MarketplaceLang, MarketplaceAdminCopy> = {
  tj: {
    title: "Далелҳои дастии LakLak",
    subtitle: "Воридсозии далелҳои фурӯш, баргардониш, комиссия ва пардохт бо калиди устувор",
    readOnlyNotice: "Ин бахш танҳо далелҳои тасдиқшударо сабт мекунад — бе checkout ва бе тағйири LakLak.",
    salesLabel: "Фурӯшҳо",
    grossLabel: "Ҳаҷми фурӯш",
    settlementsLabel: "Пардохтҳои гирифташуда",
    receivableLabel: "Қарзи боқимонда",
    stockLabel: "Бақияи LakLak",
    unknownLabel: "Номаълум",
    profitReconciled: "Фоида мувофиқа шуд",
    profitPendingUnknownFee: "Фоида дар интизор (комиссия номаълум)",
    unknownFeeWarning: "Комиссияи баъзе фурӯшҳо номаълум аст — фоида то ворид шудани далел ҳисоб намешавад.",
    externalKeyPlaceholder: "Калиди берунии устувор (мас. ll-sale-001)",
    evidencePlaceholder: "Рақами ҳуҷҷат / далел",
    btnRecordFact: "Сабти далели дастӣ",
    errRequired: "Калиди берунӣ ва далелро ворид кунед.",
  },
  ru: {
    title: "Ручные факты LakLak",
    subtitle: "Учёт проверенных фактов приёмки, продаж, возвратов, комиссий и выплат по внешнему ключу",
    readOnlyNotice: "Раздел фиксирует только подтверждённые факты — без checkout Shop и без изменений в LakLak.",
    salesLabel: "Продажи",
    grossLabel: "Валовые продажи",
    settlementsLabel: "Полученные выплаты",
    receivableLabel: "К получению",
    stockLabel: "Остаток LakLak",
    unknownLabel: "Неизвестно",
    profitReconciled: "Прибыль сверена",
    profitPendingUnknownFee: "Прибыль в ожидании (комиссия неизвестна)",
    unknownFeeWarning: "Комиссия по части продаж неизвестна — прибыль остаётся в ожидании до получения выписки.",
    externalKeyPlaceholder: "Стабильный внешний ключ (напр. ll-sale-001)",
    evidencePlaceholder: "Референс выписки / документа",
    btnRecordFact: "Зафиксировать факт",
    errRequired: "Укажите внешний ключ и референс доказательства.",
  },
};
