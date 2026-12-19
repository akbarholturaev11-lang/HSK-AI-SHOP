// Step 10.2. A06.5 Finance settings copy (TJ + RU only; zero Uzbek characters).
export type FinanceLang = "tj" | "ru";

export interface FinanceSettingsCopy {
  title: string;
  subtitle: string;
  versionLabel: string;
  unsetLabel: string;
  budgetLabel: string;
  reserveLabel: string;
  minMarginLabel: string;
  targetMarginLabel: string;
  noteLabel: string;
  saveLabel: string;
  savingLabel: string;
  savedNotice: string;
  capacityHeading: string;
  liquidityLabel: string;
  reserveRowLabel: string;
  commitmentsLabel: string;
  availableLabel: string;
  owedRefundsLabel: string;
  holdNotice: string;
  shortageNotice: string;
  invalidMarginError: string;
  invalidAmountError: string;
  saveError: string;
}

export const FINANCE_SETTINGS_COPY: Record<FinanceLang, FinanceSettingsCopy> = {
  tj: {
    title: "Танзимоти молия (A06.5)",
    subtitle: "Буҷет, захираи ҳифзшуда ва ҳадди фоидаро танҳо соҳиб тағйир медиҳад.",
    versionLabel: "Нусха",
    unsetLabel: "Танзим нашудааст",
    budgetLabel: "Буҷети ихтиёрӣ (TJS)",
    reserveLabel: "Захираи ҳифзшуда R (TJS)",
    minMarginLabel: "Ҳадди ақали маржа (%)",
    targetMarginLabel: "Маржаи мақсаднок (%)",
    noteLabel: "Тавзеҳ (ихтиёрӣ)",
    saveLabel: "Сабти нусхаи нав",
    savingLabel: "Сабт шуда истодааст...",
    savedNotice: "Танзимоти молия бо нусхаи нав сабт шуд.",
    capacityHeading: "Иқтидори дастраси маблағ",
    liquidityLabel: "Маблағи озоди тасдиқшуда (B)",
    reserveRowLabel: "Захираи ҳифзшуда (R)",
    commitmentsLabel: "Уҳдадориҳои фаъол (C)",
    availableLabel: "Барои ӯҳдадории нав дастрас (A)",
    owedRefundsLabel: "Баргардонидани қарздорӣ",
    holdNotice: "Буҷет ё захира танзим нашудааст: ӯҳдадориҳои нави соҳиб боздошта мешаванд.",
    shortageNotice: "Диққат: захираи ҳифзшуда аз маблағи дастрас баланд аст. Ӯҳдадориҳои нав боздошта шуданд.",
    invalidMarginError: "Маржа бояд 0 <= ҳадди ақал <= мақсаднок < 100% бошад.",
    invalidAmountError: "Буҷет ва захира бояд рақами ғайриманфӣ бошанд.",
    saveError: "Сабт иҷро нашуд. Лутфан аз нав санҷед.",
  },
  ru: {
    title: "Финансовые настройки (A06.5)",
    subtitle: "Бюджет, защищённый резерв и пороги маржи изменяет только владелец.",
    versionLabel: "Версия",
    unsetLabel: "Не задано",
    budgetLabel: "Бюджет (TJS)",
    reserveLabel: "Защищённый резерв R (TJS)",
    minMarginLabel: "Минимальная маржа (%)",
    targetMarginLabel: "Целевая маржа (%)",
    noteLabel: "Комментарий (необязательно)",
    saveLabel: "Сохранить новую версию",
    savingLabel: "Сохранение...",
    savedNotice: "Новая версия финансовых настроек сохранена.",
    capacityHeading: "Доступная ёмкость средств",
    liquidityLabel: "Подтверждённая свободная ликвидность (B)",
    reserveRowLabel: "Защищённый резерв (R)",
    commitmentsLabel: "Активные обязательства (C)",
    availableLabel: "Доступно для новых обязательств (A)",
    owedRefundsLabel: "Возвраты к выплате",
    holdNotice: "Бюджет или резерв не заданы: новые обязательства за счёт владельца приостановлены.",
    shortageNotice: "Внимание: защищённый резерв превышает свободную ликвидность. Новые обязательства приостановлены.",
    invalidMarginError: "Маржа должна удовлетворять условию 0 <= минимум <= цель < 100%.",
    invalidAmountError: "Бюджет и резерв должны быть неотрицательными числами.",
    saveError: "Не удалось сохранить настройки. Повторите попытку.",
  },
};
