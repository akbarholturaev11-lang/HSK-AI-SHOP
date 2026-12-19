import { useEffect, useState } from "react";
import { customerCustomCheckoutSchema, type CustomerCustomCheckout } from "@hsk-ai-shop/shared";
import { createChannelSelectorState } from "../account/channel/state";
import { C06CheckoutReview } from "../checkout";
import type { Lang } from "../locales";
import { C054QuoteUnavailable } from "../quotes";

export function CustomerCheckout({ ref, lang, back, support }: {
  ref: string; lang: Lang; back: () => void; support: () => void;
}) {
  const [checkout, setCheckout] = useState<CustomerCustomCheckout>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void fetch(`/api/v1/customer/orders/custom-requests/${encodeURIComponent(ref)}/checkout`, {
      cache: "no-store", signal: controller.signal,
    }).then(async (r) => {
      if (!r.ok) throw new Error("unavailable");
      const data = customerCustomCheckoutSchema.parse(await r.json());
      if (!controller.signal.aborted) setCheckout(data);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [ref]);
  const ru = lang === "ru";
  return <main className="mx-auto max-w-[560px] px-4 py-6">
    {checkout?.status !== "expired" && <button type="button" onClick={back} className="min-h-11">{ru ? "Мои запросы" : "Дархостҳои ман"}</button>}
    {failed ? <p role="alert">{ru ? "Предложение недоступно." : "Пешниҳод дастрас нест."}</p>
      : !checkout ? <p role="status">{ru ? "Загрузка…" : "Боргирӣ…"}</p>
      : checkout.status === "pending" ? <p role="status">{ru ? "Предложение ещё не выдано." : "Пешниҳод ҳоло омода нест."}</p>
      : checkout.status === "expired" ? <C054QuoteUnavailable locale={lang} reason="expired" orderRef={ref}
        itemLabel={checkout.item_label} onOpenRequests={back} onSupport={support} />
      : <C06CheckoutReview locale={lang} readOnly route={null} channelState={createChannelSelectorState({})}
        p4Prerequisites={{ capacityConfirmed: false, lawfulContractReady: false }} quote={{
          orderId: ref, orderRef: ref, quoteId: ref, quoteRevision: checkout.quote_revision,
          contractModel: "wakalah_agency", itemLabel: checkout.item_label, quantity: checkout.quantity,
          quotedTotalTjsMinor: checkout.exact_total_minor, expiresAt: checkout.deadline,
        }} />}
  </main>;
}
