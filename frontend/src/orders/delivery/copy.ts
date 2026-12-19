// Step 11.4. C09.2 Customer handover choice (pickup vs optional same-carrier local delivery) copy (TJ + RU only).
export type DeliveryLocale = "tj" | "ru";

export interface DeliveryChoiceCopy {
  title: string;
  singleIntentNote: string;
  pickupOptionLabel: string;
  deliveryOptionLabel: string;
  unavailableUsePickupNotice: string;
  unknownFeeBlocksDeliveryNotice: string;
  directToCarrierFeeNote: string;
  notShopRevenueNote: string;
  quotedFeeLabel: string;
  consentedFeeLabel: string;
  consentRequiredNotice: string;
  feeChangedRenewConsentNotice: string;
  acceptFeeButton: string;
  dispatchPendingLabel: string;
  dispatchOutcomeUnknownNotice: string;
  duplicateDispatchBlockedLabel: string;
  pickupSwitchBlockedLabel: string;
  carrierWithdrawnNotice: string;
  switchToPickupButton: string;
  completedLabel: string;
}

export const DELIVERY_CHOICE_COPY: Record<DeliveryLocale, DeliveryChoiceCopy> = {
  tj: {
    title: "Интихоби тарзи гирифтани фармоиш (C09.2)",
    singleIntentNote: "Барои ҳар як бор танҳо як тарзи фаъол амал мекунад: худгирӣ аз анбор ё расонидани маҳаллии ҳамон карго.",
    pickupOptionLabel: "Худгирӣ аз анбори карго",
    deliveryOptionLabel: "Расонидани маҳаллии ҳамон карго (ихтиёрӣ)",
    unavailableUsePickupNotice: "Ин карго ба ин суроға расонидани маҳаллӣ надорад; гирифтан аз анбори карго анҷом мешавад.",
    unknownFeeBlocksDeliveryNotice: "Нархи дақиқи расонидан тасдиқ нашудааст; бе нархи маълуми TJS расонидан тасдиқ намешавад.",
    directToCarrierFeeNote: "Ҳаққи расонидани маҳаллӣ бевосита ба ронанда ё таксии карго ҳангоми гирифтан пардохт мешавад.",
    notShopRevenueNote: "Ин маблағ танҳо барои маълумот аст ва даромад ё пардохти Shop намебошад.",
    quotedFeeLabel: "Нархи тасдиқшудаи карго",
    consentedFeeLabel: "Нархи бо ризоияти муштарӣ",
    consentRequiredNotice: "Пеш аз фиристодан ризоияти возеҳи муштарӣ ба ҳаққи расонидан зарур аст.",
    feeChangedRenewConsentNotice: "Нархи расонидани карго тағйир ёфт. То тасдиқи нави ризоият фиристодан боздошта мешавад.",
    acceptFeeButton: "Нархи расониданро тасдиқ мекунам",
    dispatchPendingLabel: "Ба расонидани карго супорида шуд",
    dispatchOutcomeUnknownNotice: "Натиҷаи фиристодан номаълум аст. То тасдиқи бекоркунии карго фиристодани такрорӣ ва гузаштан ба худгирӣ манъ аст.",
    duplicateDispatchBlockedLabel: "Фиристодани такрорӣ масдуд аст",
    pickupSwitchBlockedLabel: "Гузаштан ба худгирӣ то тасдиқи карго масдуд аст",
    carrierWithdrawnNotice: "Карго хизматрасонии расониданро бекор кард. Лутфан роҳи ҳалро интихоб кунед (худгирӣ аз анбор); тағйироти пинҳонӣ анҷом намешавад.",
    switchToPickupButton: "Ба худгирӣ аз анбор гузаштан",
    completedLabel: "Супорида шуд",
  },
  ru: {
    title: "Выбор способа получения заказа (C09.2)",
    singleIntentNote: "Для каждой посылки действует только один способ: самовывоз со склада карго или местная доставка тем же перевозчиком.",
    pickupOptionLabel: "Самовывоз со склада карго",
    deliveryOptionLabel: "Местная доставка тем же карго (по выбору)",
    unavailableUsePickupNotice: "Перевозчик не доставляет по этому адресу; получение доступно на складе карго.",
    unknownFeeBlocksDeliveryNotice: "Точная стоимость доставки не подтверждена; без подтверждённой цены в TJS доставка недоступна.",
    directToCarrierFeeNote: "Стоимость местной доставки оплачивается напрямую водителю или такси перевозчика при получении.",
    notShopRevenueNote: "Сумма носит информационный характер и не является доходом или платежом Shop.",
    quotedFeeLabel: "Подтверждённая цена карго",
    consentedFeeLabel: "Цена с согласием клиента",
    consentRequiredNotice: "Перед отправкой требуется явное согласие клиента со стоимостью доставки.",
    feeChangedRenewConsentNotice: "Стоимость доставки карго изменилась. Отправка заблокирована до повторного явного согласия.",
    acceptFeeButton: "Подтвердить стоимость доставки",
    dispatchPendingLabel: "Передано в доставку карго",
    dispatchOutcomeUnknownNotice: "Результат отправки неизвестен. Повторная отправка и переход на самовывоз заблокированы до подтверждения отмены перевозчиком.",
    duplicateDispatchBlockedLabel: "Повторная отправка заблокирована",
    pickupSwitchBlockedLabel: "Переход на самовывоз заблокирован до подтверждения перевозчика",
    carrierWithdrawnNotice: "Перевозчик отозвал услугу доставки. Выберите явное решение (например, самовывоз со склада); скрытые изменения не применяются.",
    switchToPickupButton: "Перейти на самовывоз со склада",
    completedLabel: "Вручено",
  },
};
