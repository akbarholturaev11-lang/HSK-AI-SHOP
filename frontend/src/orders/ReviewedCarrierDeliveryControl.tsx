import { useState } from "react";
import type { ReviewedCarrierDelivery } from "@hsk-ai-shop/shared";
import type { Lang } from "../locales";
import { Button } from "../ui";
import type { useReviewedDeliveryWrite } from "./useReviewedDeliveryWrite";

const message={
  tj:{
    request:"Шартҳои расониданро пурсед", destination:"Суроғаи қабул", choose:"Суроғаро интихоб кунед",
    privacy:"Суроға, ном ва рақами лозим танҳо барои расонидан ба ҳамин карго дода мешаванд.",
    carrier_pending:"Дархост сабт шуд. Ҷавоб ва нархи карго ҳанӯз тасдиқ нашудаанд.",
    awaiting_consent:"Шартҳои тасдиқшудаи карго", delivery_consented:"Шартҳо қабул шуданд. Ирсол ҳанӯз тасдиқ нашудааст.",
    delivery_dispatched:"Карго ирсоли ҳамин борро тасдиқ кард.", dispatch_outcome_unknown:"Натиҷаи ирсол ҳанӯз номаълум аст. Дархостро такрор накунед.",
    pickup_option:"Карго тасдиқ кард, ки бор барои расонидан ирсол нашудааст.", delivery_unavailable:"Расонидан дастрас нест. Барои роҳи гирифтани бор бо дастгирӣ тамос гиред.", pickup:"Худгириро интихоб мекунам",
    review_required:"Шартҳои ҷорӣ бояд дубора санҷида шаванд.", accept:"Ҳақ ва шартҳои расониданро қабул мекунам",
    direct:"Пардохт бевосита ба карго ҳангоми гирифтани бор аст. Shop ин маблағро намегирад.",
    free:"Барои расонидан пардохт нест.",
    mismatch:"Амал тасдиқ нашуд. Ҳолати ҷориро санҷед.",
  },
  ru:{
    request:"Запросить условия доставки", destination:"Адрес получателя", choose:"Выберите адрес",
    privacy:"Нужные для доставки адрес, имя и телефон передаются только этому перевозчику.",
    carrier_pending:"Запрос принят. Ответ перевозчика и стоимость пока не подтверждены.",
    awaiting_consent:"Подтверждённые условия перевозчика", delivery_consented:"Условия приняты. Отправка пока не подтверждена.",
    delivery_dispatched:"Перевозчик подтвердил отправку этой посылки.", dispatch_outcome_unknown:"Результат отправки ещё не подтверждён. Не повторяйте запрос.",
    pickup_option:"Перевозчик подтвердил, что посылка не отправлена на доставку.", delivery_unavailable:"Доставка недоступна. Уточните получение в поддержке.", pickup:"Выбрать самовывоз",
    review_required:"Действующие условия нужно проверить заново.", accept:"Принять стоимость и условия доставки",
    direct:"Оплатите доставку перевозчику при получении. Shop не получает эту сумму.",
    free:"Платы за доставку нет.",
    mismatch:"Действие не подтверждено. Проверьте обновлённый статус.",
  },
} as const;

export function ReviewedCarrierDeliveryControl({ lang,data,write,onPickup }: {
  lang:Lang; data:ReviewedCarrierDelivery; write:ReturnType<typeof useReviewedDeliveryWrite>; onPickup:()=>void;
}){
  const t=message[lang];
  const [selected,setSelected]=useState("");
  const {state,save}=write;
  return <section data-testid="reviewed-carrier-delivery" className="mt-5 space-y-4 rounded-2xl bg-card-surface p-4">
    {data.phase==="request_option" ? <>
      <p className="font-semibold">{data.carrier_name}</p>
      <label className="grid gap-2 text-sm">{t.destination}
        <select className="min-h-12 rounded-xl bg-paper-raised px-3" value={selected}
          disabled={state==="busy"} onChange={e=>setSelected(e.target.value)}>
          <option value="">{t.choose}</option>
          {data.addresses.map((item)=><option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </label>
      <p className="text-sm text-ink-secondary">{t.privacy}</p>
      <Button type="button" data-testid="reviewed-delivery-request" disabled={!selected} pending={state==="busy"} onClick={()=>{
        const address=data.addresses.find(item=>item.id===selected);
        if(address)void save({action:"request",release_revision:data.release_revision,order_revision:data.order_revision,
          parcel_revision:data.parcel_revision,address_id:address.id,address_revision:address.revision});
      }}>{t.request}</Button>
    </> : data.phase==="awaiting_consent"?<>
      <p className="font-semibold">{t.awaiting_consent}</p>
      <p className="text-sm">{data.carrier_name} · {data.address_label}</p>
      <p className="text-lg font-semibold">{(data.quote.fee_minor/100).toFixed(2)} TJS</p>
      <p className="whitespace-pre-wrap break-words text-sm">{lang==="ru"?data.quote.terms_ru:data.quote.terms_tj}</p>
      <p className="text-sm text-ink-secondary">{data.quote.fee_minor>0?t.direct:t.free}</p>
      <Button type="button" data-testid="reviewed-delivery-accept" pending={state==="busy"} onClick={()=>{
        void save({action:"accept",intent_revision:data.intent_revision, quote_revision:data.quote.revision,accept_direct_carrier_fee_and_terms:true});
      }}>{t.accept}</Button>
    </>:data.phase==="pickup_option"?<>
      <p role="status">{t.pickup_option}</p>
      <Button type="button" pending={state==="busy"} onClick={()=>{
        void save({action:"choose_pickup",intent_revision:data.intent_revision,confirmed_warehouse_pickup:true})
          .then(saved=>{if(saved)onPickup();});
      }}>{t.pickup}</Button>
    </>:<>
      <p role="status">{t[data.phase]}</p>
      {(data.phase==="delivery_consented"||data.phase==="delivery_dispatched")&&<>
        <p className="text-lg font-semibold">{((data.phase==="delivery_dispatched"?data.fee_minor:data.quote.fee_minor)/100).toFixed(2)} TJS</p>
        {data.phase==="delivery_consented"&&<p className="whitespace-pre-wrap break-words text-sm">{lang==="ru"?data.quote.terms_ru:data.quote.terms_tj}</p>}
        <p className="text-sm text-ink-secondary">{(data.phase==="delivery_dispatched"?data.fee_minor:data.quote.fee_minor)>0?t.direct:t.free}</p>
      </>}
    </>}
    {state==="unconfirmed"&&<p role="alert" className="text-sm">{t.mismatch}</p>}
  </section>;
}
