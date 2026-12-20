import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import type { Lang } from "../../locales";
import { withCustomerReadDeadline } from "../customerRead";
import { BotPairPanel } from "./BotPairPanel";
import { createInitialBotPairState, markBotPairConfirmed, markBotPairError, startBotPairFlow, updatePairReturnCodeInput } from "./state";

const startResponse = z.object({
  challenge_id: z.string().regex(/^bpr_[a-f0-9]{32}$/),
  bot_username: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{1,28}bot$/i),
  mode: z.enum(["same_telegram_owner", "google_only_return_code"]),
  start_payload: z.string().regex(/^pair_[a-f0-9]{36}$/),
  expires_at: z.iso.datetime(),
});
const statusResponse = z.discriminatedUnion("status", [
  z.object({ status: z.literal("confirmed"), binding_revision: z.number().int().positive() }),
  z.object({ status: z.enum(["pending", "awaiting_return_code", "unavailable"]) }),
]);
const revisionResponse = z.object({ binding_revision: z.number().int().positive().nullable() });

const COPY = {
  tj: { pending: "Аввал дар боти SHOP розигиро тасдиқ кунед.", revoke: "Қатъ кардани Telegram", changed: "Танзимот нав шуд. Аз нав кӯшиш кунед." },
  ru: { pending: "Сначала подтвердите уведомления в боте SHOP.", revoke: "Отключить Telegram", changed: "Настройки изменились. Повторите попытку." },
} as const;

export function ShopTelegramBinding({ lang, active, onChanged }: { lang: Lang; active: boolean; onChanged: () => void }) {
  const [pair, setPair] = useState(() => createInitialBotPairState({ botHandle: "" }));
  const [challengeId, setChallengeId] = useState<string>();
  const [note, setNote] = useState<"pending" | "changed">();
  const [busy, setBusy] = useState(false);
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);

  const run = (operation: (request: (path: string, body?: object) => Promise<unknown>) => Promise<void>) => {
    if (current.current) return;
    setNote(undefined);
    const controller = new AbortController();
    current.current = controller;
    setBusy(true);
    const request = (path: string, body?: object) => withCustomerReadDeadline(controller.signal, async (signal) => {
      const response = await fetch(`/api/v1/customer/bot${path}`, {
        cache: "no-store", credentials: "same-origin", signal,
        ...(body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
      });
      if (!response.ok) throw new Error("telegram_pairing_unavailable");
      const result: unknown = await response.json();
      if (controller.signal.aborted) throw controller.signal.reason;
      return result;
    });
    void operation(request).catch(() => {
      if (!controller.signal.aborted) {
        if (active) setNote("changed");
        else setPair((before) => markBotPairError(before, "unknown_error"));
      }
    }).finally(() => {
      current.current = null;
      if (!controller.signal.aborted) setBusy(false);
    });
  };

  const start = () => run(async (request) => {
    const result = startResponse.parse(await request("/pair/start", {}));
    setChallengeId(result.challenge_id);
    setPair(startBotPairFlow(createInitialBotPairState({ botHandle: result.bot_username }), {
      mode: result.mode, startPayload: result.start_payload, expiresAt: result.expires_at,
    }));
  });
  const report = (value: unknown) => {
    const result = statusResponse.parse(value);
    if (result.status === "confirmed") {
      setPair((before) => markBotPairConfirmed(before, result.binding_revision));
      onChanged();
    } else if (result.status === "unavailable") setPair((before) => markBotPairError(before, "invalid_or_expired_challenge"));
    else setNote("pending");
  };

  return <div className="mt-4" aria-busy={busy}>
    {active ? <button type="button" disabled={busy} className="min-h-11 text-cinnabar-dark" onClick={() => run(async (request) => {
      const { binding_revision } = revisionResponse.parse(await request("/binding"));
      if (binding_revision === null) { setNote("changed"); return; }
      await request("/binding/revoke", { binding_revision });
      setPair(createInitialBotPairState({ botHandle: "" }));
      onChanged();
    })}>{COPY[lang].revoke}</button> :
      <BotPairPanel locale={lang} state={pair} busy={busy} onStartPair={start} onRetry={start}
        onCheckPair={() => { if (challengeId) run(async (request) => report(await request(`/pair/status?challenge_id=${challengeId}`))); }}
        onChangeReturnCode={(value) => setPair((before) => updatePairReturnCodeInput(before, value))}
        onSubmitReturnCode={() => run(async (request) => report(await request("/pair/confirm", { return_code: pair.returnCodeInput })))} />}
    {note && <p role="status" className="mt-2 text-sm text-ink-secondary">{COPY[lang][note]}</p>}
  </div>;
}
