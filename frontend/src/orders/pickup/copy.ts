// Step 11.3. C09.1 Customer pickup & carrier-required identification copy (TJ + RU only).
export type PickupLocale = "tj" | "ru";

export interface PickupCopy {
  title: string;
  unauthorizedNotice: string;
  pendingReadinessNotice: string;
  heldMissingCarrierQrNotice: string;
  warehouseLabel: string;
  addressLabel: string;
  contactLabel: string;
  requiredIdHeading: string;
  recipientNameLabel: string;
  recipientPhoneLabel: string;
  carrierQrLabel: string;
  idNotProofNote: string;
  salamFreightSellerPaidNote: string;
  optionalLastMileFeeLabel: string;
  warehouseEmployeeHandoverNote: string;
  handedOverLabel: string;
}

export const PICKUP_RELEASE_COPY: Record<PickupLocale, PickupCopy> = {
  tj: {
    title: "Гирифтани фармоиш аз анбори карго (C09.1)",
    unauthorizedNotice: "Дастрасӣ манъ аст: тафсилоти гирифтан танҳо барои муштарии ваколатдор кушода мешавад.",
    pendingReadinessNotice: "Фармоиш ҳанӯз барои гирифтан дар анбори карго омода нашудааст. Дастур пас аз тасдиқи омодагӣ пайдо мешавад.",
    heldMissingCarrierQrNotice: "QR-коди расмии карго ҳанӯз ворид нашудааст. Коди ивазкунандаи Shop сохта намешавад; лутфан тасдиқи каргоро интизор шавед.",
    warehouseLabel: "Анбори карго",
    addressLabel: "Суроға",
    contactLabel: "Тамос",
    requiredIdHeading: "Мушаххасоти зарурии карго барои гирифтан",
    recipientNameLabel: "Номи гиранда",
    recipientPhoneLabel: "Рақами телефон",
    carrierQrLabel: "QR-коди расмии карго",
    idNotProofNote: "Ин мушаххасот танҳо барои гирифтан дар анбори карго аст ва худ далели супоридан намебошад.",
    salamFreightSellerPaidNote: "Ҳаққи боркашонии Салам аз ҷониби фурӯшанда пардохт шудааст; барои худгирӣ пардохти иловагии ҳатмӣ нест.",
    optionalLastMileFeeLabel: "Расонидани ихтиёрии карго (алоҳида)",
    warehouseEmployeeHandoverNote: "Супоридани мол бевосита тавассути корманди анбори каргои Тоҷикистон анҷом мешавад.",
    handedOverLabel: "Супорида шуд",
  },
  ru: {
    title: "Получение заказа на складе карго (C09.1)",
    unauthorizedNotice: "Доступ ограничен: инструкции по получению доступны только авторизованному получателю.",
    pendingReadinessNotice: "Заказ ещё не готов к выдаче на складе карго. Инструкции появятся после фактического подтверждения готовности.",
    heldMissingCarrierQrNotice: "Официальный QR-код перевозчика ещё не получен. Подставной код Shop не создаётся; ожидается подтверждение перевозчика.",
    warehouseLabel: "Склад карго",
    addressLabel: "Адрес",
    contactLabel: "Контакт",
    requiredIdHeading: "Требуемая перевозчиком идентификация",
    recipientNameLabel: "Имя получателя",
    recipientPhoneLabel: "Телефон получателя",
    carrierQrLabel: "Официальный QR-код карго",
    idNotProofNote: "Идентификатор нужен для выдачи на складе карго и сам по себе не является подтверждением вручения.",
    salamFreightSellerPaidNote: "Доставка по договору Салам оплачена продавцом; обязательной доплаты за самовывоз нет.",
    optionalLastMileFeeLabel: "Дополнительная доставка карго (по выбору)",
    warehouseEmployeeHandoverNote: "Выдача выполняется непосредственно сотрудником склада таджикского карго.",
    handedOverLabel: "Выдано",
  },
};
