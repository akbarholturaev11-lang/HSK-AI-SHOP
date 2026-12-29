import { useEffect, useState } from "react";
import type { CatalogAgentCredential, CatalogAgentGrant } from "@hsk-ai-shop/shared";
import { Button } from "../../ui/Button";
import type { AccessClient } from "./api";
import type { Lang } from "./copy";

const TERMS = [1, 30, 90] as const;
const COPY = {
  tj: {
    empty: "Агенти фаъол нест", load: "Бор шуда истодааст…",
    error: "Дастрасӣ тасдиқ нашуд. Аз нав кӯшиш кунед.",
    fingerprint: "Из", request: "Дархости дастрасӣ ба феҳрист", approve: "Иҷозат додан", retry: "Аз нав бор кунед",
    scope: "Гирифтан ва иҷрои вазифаҳои феҳрист, навиштани матн, нархи LakLak ва боқимонда, нархи тахминии моли Чин, тасдиқи акси шумо ва нашр дар сомона, агар қоидаҳо иҷозат диҳанд (то 20 маҳсулот дар як рӯз), инчунин бо дархости шумо аз фурӯш гирифтан, омода кардани нархи фармоиш аз Чин ва қайди бори он. Бе пул ва маълумоти мизоҷон.",
    term: "Мӯҳлат", days: (n: number) => `${n} рӯз`,
    revoke: "Қатъ кардан", until: "То", done: "Дастрасӣ дода шуд",
  },
  ru: {
    empty: "Нет активных агентов", load: "Загрузка…",
    error: "Доступ не подтверждён. Попробуйте снова.",
    fingerprint: "Отпечаток", request: "Запрос доступа к каталогу", approve: "Разрешить", retry: "Обновить",
    scope: "Задачи каталога, тексты, цена и остаток LakLak, подтверждение вашего фото и публикация на сайте, если это разрешено правилами (до 20 товаров в день), а также снятие с продажи по вашей просьбе, подготовка цены заказа из Китая и отметки о его пути. Без денег и данных клиентов.",
    term: "Срок", days: (n: number) => (n === 1 ? "1 день" : `${n} дней`),
    revoke: "Отключить", until: "До", done: "Доступ выдан",
  },
} as const;

const UZ = {
  empty: "Фаол агент йўқ", load: "Юкланяпти…",
  error: "Рухсат тасдиқланмади. Қайта урининг.",
  fingerprint: "Белги", request: "Каталогга рухсат сўрови", approve: "Рухсат бериш", retry: "Янгилаш",
  scope: "Каталог вазифалари, товар матни, LakLak нархи ва қолдиғи, Хитой товарининг тахминий нархи, сиз берган расмни тасдиқлаш ва қоидалар рухсат берганда сайтга чиқариш (кунига 20 тагача), сиз айтсангиз сотувдан олиш, Хитой буюртмасининг нархини тайёрлаш ва юкини белгилаш. Пул ва мижоз маълумотисиз.",
  term: "Муддат", days: (n: number) => `${n} кун`,
  revoke: "Узиш", until: "Муддати", done: "Рухсат берилди",
} as const;

export function AgentAccessRow({ client, lang, pendingGrant, uzbek = false }: {
  client: AccessClient; lang: Lang; pendingGrant: CatalogAgentGrant | null; uzbek?: boolean;
}) {
  const t = uzbek ? UZ : COPY[lang];
  const [agents, setAgents] = useState<CatalogAgentCredential[] | null>(null);
  const [readAttempt, setReadAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [approved, setApproved] = useState<string | null>(null);
  const [days, setDays] = useState<(typeof TERMS)[number]>(30);
  useEffect(() => {
    // Old/mock hosts may supply only the historical owner access methods.
    if (typeof client.catalogAgents !== "function") return;
    const controller = new AbortController();
    void client.catalogAgents(controller.signal).then((rows) => {
      if (!controller.signal.aborted) setAgents(rows);
    }, () => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [client, readAttempt]);
  if (typeof client.catalogAgents !== "function") return null;

  async function grant(pair: CatalogAgentGrant) {
    setBusy(true);
    setFailed(false);
    try {
      const row = await client.grantCatalogAgent({ ...pair, ttl_days: days });
      setAgents((prev) => [row, ...(prev ?? []).filter((a) => a.id !== row.id)]);
      setApproved(pair.digest);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    setBusy(true);
    setFailed(false);
    try {
      await client.revokeCatalogAgent(id);
      setAgents((prev) => (prev ?? []).filter((a) => a.id !== id));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-2" data-testid="shop-agent-access">
      {agents === null && !failed && <span role="status">{t.load}</span>}
      {agents?.length === 0 && <span>{t.empty}</span>}
      {agents?.map((row) => <div key={row.id} className="flex flex-wrap items-center gap-2">
        <span>{row.name} · #{row.id.slice(-6)} · {t.until} <time dateTime={row.expires_at}>
          {new Date(row.expires_at).toLocaleString(uzbek ? "uz-Cyrl" : lang === "tj" ? "tg" : "ru")}
        </time></span>
        <Button disabled={busy} onClick={() => void revoke(row.id)}>{t.revoke}</Button>
      </div>)}
      {pendingGrant !== null && pendingGrant.digest !== approved && <div className="grid gap-2">
        <p>{t.request}: <strong>{pendingGrant.name}</strong> · {t.fingerprint} {pendingGrant.digest.slice(-8)}</p>
        <p>{t.scope}</p>
        <div role="group" aria-label={t.term} className="flex flex-wrap items-center gap-2">
          <span>{t.term}</span>
          {TERMS.map((n) => <button key={n} type="button" disabled={busy} aria-pressed={days === n} onClick={() => setDays(n)}
            className={`min-h-11 rounded-xl px-4 text-sm font-semibold ${days === n ? "bg-cinnabar-soft text-cinnabar-dark" : "bg-card-surface text-ink"}`}>{t.days(n)}</button>)}
        </div>
        <Button disabled={busy || agents === null} onClick={() => void grant(pendingGrant)}>{t.approve}</Button>
      </div>}
      {approved !== null && <p role="status">{t.done}</p>}
      {failed && <p role="alert">{t.error}</p>}
      {failed && agents === null && <Button onClick={() => {
        setFailed(false);
        setReadAttempt((value) => value + 1);
      }}>{t.retry}</Button>}
    </div>
  );
}
