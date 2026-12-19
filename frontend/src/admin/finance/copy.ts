// Step 14.2. A06.1 Finance dashboard copy — strictly TJ + RU (zero Uzbek chars).
export type FinanceDashLang = "tj" | "ru";

export interface FinanceDashCopy {
  title: string;
  subtitle: string;
  partialWarning: string;
  revenueLabel: string;
  netProfitLabel: string;
  economicProfitLabel: string;
  cashLabel: string;
  liabilitiesLabel: string;
  receivablesLabel: string;
  cacLabel: string;
  roiLabel: string;
  unavailableLabel: string;
  btnExport: string;
}

export const FINANCE_DASH_COPY: Record<FinanceDashLang, FinanceDashCopy> = {
  tj: {
    title: "Панели молия (A06.1)",
    subtitle: "Далелҳои тасдиқшуда аз рӯи канал, давра ва вақти соҳиб",
    partialWarning: "Баъзе хароҷот номаълум аст — ҳисобот қисман нишон дода мешавад.",
    revenueLabel: "Даромади эътирофшуда",
    netProfitLabel: "Фоидаи соф",
    economicProfitLabel: "Фоидаи иқтисодӣ",
    cashLabel: "Пул дар хазина",
    liabilitiesLabel: "Ӯҳдадориҳо",
    receivablesLabel: "Қарзҳои интизор",
    cacLabel: "CAC",
    roiLabel: "ROI",
    unavailableLabel: "Дастнорас",
    btnExport: "Экспорти бехатар",
  },
  ru: {
    title: "Финансовая панель (A06.1)",
    subtitle: "Подтверждённые факты по каналам, периодам и времени владельца",
    partialWarning: "Часть расходов неизвестна — отчёт отмечен как частичный.",
    revenueLabel: "Признанная выручка",
    netProfitLabel: "Чистая прибыль",
    economicProfitLabel: "Экономическая прибыль",
    cashLabel: "Денежные средства",
    liabilitiesLabel: "Обязательства",
    receivablesLabel: "К получению",
    cacLabel: "CAC",
    roiLabel: "ROI",
    unavailableLabel: "Недоступно",
    btnExport: "Безопасный экспорт",
  },
};
