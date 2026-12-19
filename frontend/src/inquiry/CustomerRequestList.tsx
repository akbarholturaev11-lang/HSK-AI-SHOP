import { useEffect, useState } from "react";
import type { Lang } from "../locales";
import { loadCustomerRequests, type CustomerRequestReceipt } from "./requests-api";

export function CustomerRequestList({ lang, onBack, onOpenQuote }: { lang: Lang; onBack: () => void; onOpenQuote?: (ref: string) => void }) {
  const [response, setResponse] = useState<{ requests: CustomerRequestReceipt[]; has_more: boolean }>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    const controller = new AbortController();
    void loadCustomerRequests(controller.signal).then((data) => {
      if (!controller.signal.aborted) setResponse(data);
    }).catch((err: unknown) => {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "request_unavailable");
    });
    return () => controller.abort();
  }, []);
  const ru = lang === "ru";
  return (
    <main className="mx-auto max-w-[560px] px-4 py-6" data-testid="customer-requests">
      <button type="button" onClick={onBack} className="min-h-11">{ru ? "Назад" : "Бозгашт"}</button>
      <h1 className="mb-4 text-xl font-semibold">{ru ? "Мои запросы" : "Дархостҳои ман"}</h1>
      {error === "unauthorized"
        ? <p>{ru ? "Для просмотра войдите в свой аккаунт." : "Барои дидан ба ҳисоби худ ворид шавед."}</p>
        : error
          ? <p role="alert">{ru ? "Не удалось загрузить запросы." : "Дархостҳо бор нашуданд."}</p>
          : response
            ? response.requests.length === 0
              ? <p>{ru ? "У вас пока нет запросов." : "Шумо ҳоло дархост надоред."}</p>
              : <ul className="flex flex-col gap-2">{response.requests.map((request) => (
                <li key={request.public_ref} className="rounded-md border border-divider bg-paper px-4 py-3">
                  <p className="font-semibold">{request.request_text}</p>
                  <p className="text-sm text-ink-secondary">{request.public_ref} · {request.request_quantity}</p>
                  {onOpenQuote && ["quote_ready", "awaiting_payment", "expired"].includes(request.order_status) && (
                    <button type="button" className="min-h-11 text-cinnabar-dark" onClick={() => onOpenQuote(request.public_ref)}>
                      {ru ? "Открыть предложение" : "Пешниҳодро кушоед"}
                    </button>
                  )}
                  {(request.order_status === "inquiry_submitted" || request.order_status === "quote_pending") && (
                    <p className="text-sm">{ru ? "На рассмотрении" : "Дар баррасӣ"}</p>
                  )}
                </li>
              ))}</ul>
            : <p role="status">{ru ? "Загрузка…" : "Боргирӣ…"}</p>}
      {response?.has_more && <p className="mt-3 text-sm">{ru ? "Показаны последние 50 запросов." : "50 дархости охирин нишон дода шудааст."}</p>}
    </main>
  );
}
