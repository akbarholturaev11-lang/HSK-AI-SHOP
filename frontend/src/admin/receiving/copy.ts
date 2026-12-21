// Step 10.6. TJ/RU copy for A06.5 Receiving methods under Finance settings (S08.01b).
// Zero Uzbek characters; never mentions or requests PIN/CVV/password.

export type ReceivingLang = "tj" | "ru" | "uz";

export interface ReceivingCopy {
  title: string;
  subtitle: string;
  securityNote: string;
  noActiveWarning: string;
  bankNameLabel: string;
  recipientNameLabel: string;
  accountOrCardLabel: string;
  qrRefLabel: string;
  activeLabel: string;
  saveButton: string;
  deactivateButton: string;
  activateButton: string;
  versionPrefix: string;
  statusActive: string;
  statusInactive: string;
  errRequired: string;
  errForbiddenSecret: string;
}

export const RECEIVING_COPY: Record<ReceivingLang, ReceivingCopy> = {
  uz: {
    title: "Банк реквизитлари",
    subtitle: "Реквизитни қораламага сақлаш тўловни очмайди.",
    securityNote: "ПИН, махфий код ёки парол киритманг.",
    noActiveWarning: "Тасдиқланган фаол ҳисоб йўқ. Янги тўлов очилмаган.",
    bankNameLabel: "Банк номи", recipientNameLabel: "Олувчининг исми", accountOrCardLabel: "Ҳисоб ёки карта рақами",
    qrRefLabel: "QR далили", activeLabel: "Фаол", saveButton: "Қораламани сақлаш", deactivateButton: "Ўчириш",
    activateButton: "Ёқиш", versionPrefix: "Версия", statusActive: "Фаол", statusInactive: "Фаол эмас",
    errRequired: "Банк, олувчи ва ҳисоб рақамини текширинг.", errForbiddenSecret: "Махфий код ёки парол киритманг.",
  },
  tj: {
    title: "Реквизитҳои қонунии қабули пардохт (A06.5)",
    subtitle: "Ҳисоб ё корти фаъол барои дастурҳои пардохти C06/C07. Ҳар тағйирот версияи нав месозад.",
    securityNote: "Танҳо реквизитҳои оммавии қабул ворид карда мешаванд. Ҳеҷ гоҳ рамз ё маълумоти махфӣ талаб намешавад.",
    noActiveWarning: "Ягон реквизити фаъоли тасдиқшуда нест — додани дастурҳои нави пардохт боздошта шудааст.",
    bankNameLabel: "Номи бонк",
    recipientNameLabel: "Номи қабулкунанда",
    accountOrCardLabel: "Рақами ҳисоб ё корт",
    qrRefLabel: "Истиноди QR (ихтиёрӣ)",
    activeLabel: "Фаъол барои фармоишҳои нав",
    saveButton: "Сабти реквизит",
    deactivateButton: "Ғайрифаъол кардан",
    activateButton: "Фаъол кардан",
    versionPrefix: "Версия",
    statusActive: "Фаъол",
    statusInactive: "Ғайрифаъол",
    errRequired: "Номи бонк, қабулкунанда ва рақами ҳисоб/корт ҳатмист.",
    errForbiddenSecret: "Маълумоти махфии корт ё парол ворид кардан манъ аст.",
  },
  ru: {
    title: "Законные реквизиты приёма платежей (A06.5)",
    subtitle: "Активный счёт или карта для платёжных инструкций C06/C07. Каждое изменение создаёт новую версию.",
    securityNote: "Хранятся только публичные реквизиты получателя. Секретные данные карты или пароли никогда не собираются.",
    noActiveWarning: "Нет активных подтверждённых реквизитов — выпуск новых платёжных инструкций заблокирован.",
    bankNameLabel: "Название банка",
    recipientNameLabel: "Получатель",
    accountOrCardLabel: "Номер счёта или карты",
    qrRefLabel: "Ссылка на QR (необязательно)",
    activeLabel: "Активен для новых заказов",
    saveButton: "Сохранить реквизиты",
    deactivateButton: "Деактивировать",
    activateButton: "Активировать",
    versionPrefix: "Версия",
    statusActive: "Активен",
    statusInactive: "Неактивен",
    errRequired: "Укажите банк, получателя и номер счёта или карты.",
    errForbiddenSecret: "Запрещено указывать секретные коды или пароли.",
  },
};
