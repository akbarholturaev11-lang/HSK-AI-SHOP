// Owner controls for organic Instagram/Telegram destinations (panel plan, task 4.3).
// Uzbek Cyrillic operator UI; strictly separate from the transactional Shop bot.
import { useRef, useState, type FormEvent } from "react";
import { Button } from "../../ui/Button";
import { OWNER_SESSION_INVALID_EVENT } from "../access/api";
import type { Destination } from "./read";

const field = "mt-1 min-h-11 w-full min-w-0 rounded-lg border border-divider bg-paper px-3 text-base";
const platformLabel = { instagram: "Instagram", telegram: "Telegram", future_approved: "Бошқа" } as const;

function destinationStatus(d: Destination): string {
  if (d.capabilityState === "REVOKED") return "Бекор қилинган";
  if (d.capabilityState === "PAUSED") return "Тўхтатилган";
  if (d.capabilityState === "VERIFIED") return d.enabled ? "Тасдиқланган · фаол" : "Тасдиқланган · ўчиқ";
  return "Тасдиқланмаган";
}

function errorText(code: string | null): string {
  switch (code) {
    case "step_up_required":
      return "Бу амал учун дўконнинг ўзида passkey билан тасдиқлаш керак.";
    case "state_conflict":
      return "Бу аккаунт аллақачон қўшилган ёки транзакцион бот номи билан тўқнашди.";
    case "revision_conflict":
      return "Канал ҳолати янгиланган. Рўйхатни янгилаб қайта урининг.";
    case "invalid_request":
      return "Киритилган майдонларни текширинг.";
    default:
      return "Сўров бажарилмади. Қайта урининг.";
  }
}

async function postJson(path: string, body: unknown): Promise<{ ok: true } | { ok: false; code: string }> {
  try {
    const res = await fetch(path, {
      method: "POST",
      cache: "no-store",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
    });
    if (res.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
    if (res.ok) return { ok: true };
    const parsed = (await res.json().catch(() => null)) as { error?: { code?: string } } | null;
    return { ok: false, code: parsed?.error?.code ?? `http_${String(res.status)}` };
  } catch {
    return { ok: false, code: "network" };
  }
}

export interface SocialChannelManagerProps {
  readonly destinations: readonly Destination[];
  readonly postingEnabled?: boolean | undefined;
  readonly onChanged: () => void;
}

export function SocialChannelManager({ destinations, postingEnabled, onChanged }: SocialChannelManagerProps) {
  const [adding, setAdding] = useState(false);
  const [platform, setPlatform] = useState<"instagram" | "telegram">("instagram");
  const [handle, setHandle] = useState("");
  const [accountRef, setAccountRef] = useState("");
  const [verifyNow, setVerifyNow] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);

  async function addDestination(e: FormEvent) {
    e.preventDefault();
    if (lock.current) return;
    lock.current = true;
    setBusyId("new");
    setError(null);
    const res = await postJson("/api/v1/owner/marketing/destinations", {
      platform,
      provider: "zernio",
      handle: handle.trim(),
      external_account_ref: accountRef.trim(),
      capability_state: verifyNow ? "VERIFIED" : "UNVERIFIED",
      enabled: verifyNow,
    });
    lock.current = false;
    setBusyId(null);
    if (!res.ok) {
      setError(res.code);
      return;
    }
    setHandle("");
    setAccountRef("");
    setAdding(false);
    onChanged();
  }

  async function changeState(
    d: Destination,
    next: { enabled?: boolean; capability_state?: "VERIFIED" | "PAUSED" | "REVOKED" },
  ) {
    if (lock.current) return;
    lock.current = true;
    setBusyId(d.id);
    setError(null);
    const res = await postJson(`/api/v1/owner/marketing/destinations/${encodeURIComponent(d.id)}/state`, {
      expected_revision: d.revision,
      ...next,
    });
    lock.current = false;
    setBusyId(null);
    if (!res.ok) {
      setError(res.code);
      return;
    }
    onChanged();
  }

  return (
    <div className="mt-4 space-y-4" data-testid="social-channel-manager">
      <p className="rounded-xl bg-card-surface px-3 py-2 text-sm text-ink-secondary" data-testid="posting-switch-status">
        {postingEnabled
          ? "Автоматик Zernio нашри ёқилган — тасдиқланган ва фаол каналларга постлар юборилади."
          : "Автоматик Zernio нашри ҳозирча ўчиқ. Каналларни аввалдан сақлаб қўйишингиз мумкин."}
      </p>

      {error && (
        <p role="alert" className="text-sm text-cinnabar-dark">
          {errorText(error)}
        </p>
      )}

      {destinations.length === 0 ? (
        <p className="text-sm text-ink-secondary">Ҳали канал ёзуви йўқ.</p>
      ) : (
        <ul className="divide-y divide-divider">
          {destinations.map((d) => {
            const busy = busyId === d.id;
            return (
              <li key={d.id} className="space-y-2 py-3 text-sm" data-testid={`social-channel-${d.id}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="break-all font-semibold">
                    {d.handle} · {platformLabel[d.platform]}
                  </span>
                  <span className="text-ink-secondary">{destinationStatus(d)}</span>
                </div>
                {d.capabilityState !== "REVOKED" && (
                  <div className="flex flex-wrap gap-2">
                    {(!d.enabled || d.capabilityState !== "VERIFIED") && (
                      <Button
                        type="button"
                        disabled={busyId !== null}
                        pending={busy}
                        onClick={() => void changeState(d, { capability_state: "VERIFIED", enabled: true })}
                      >
                        Тасдиқлаш ва ёқиш
                      </Button>
                    )}
                    {d.enabled && (
                      <Button
                        type="button"
                        disabled={busyId !== null}
                        pending={busy}
                        onClick={() => void changeState(d, { capability_state: "PAUSED", enabled: false })}
                      >
                        Тўхтатиш
                      </Button>
                    )}
                    <Button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() => void changeState(d, { capability_state: "REVOKED", enabled: false })}
                    >
                      Бекор қилиш
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {adding ? (
        <form className="space-y-3 rounded-xl border border-divider p-3" onSubmit={(e) => void addDestination(e)}>
          <fieldset disabled={busyId !== null} className="grid gap-3">
            <label className="text-sm font-medium">
              Платформа
              <select
                aria-label="Платформа"
                className={field}
                value={platform}
                onChange={(e) => setPlatform(e.target.value as "instagram" | "telegram")}
              >
                <option value="instagram">Instagram</option>
                <option value="telegram">Telegram</option>
              </select>
            </label>
            <label className="text-sm font-medium">
              Аккаунт номи (handle)
              <input
                required
                minLength={2}
                maxLength={80}
                placeholder={platform === "instagram" ? "@hskai.shop" : "@hskaishop"}
                className={field}
                value={handle}
                onChange={(e) => setHandle(e.target.value)}
              />
            </label>
            <label className="text-sm font-medium">
              Zernio account ID
              <input
                required
                minLength={2}
                maxLength={128}
                placeholder="acc_..."
                className={field}
                value={accountRef}
                onChange={(e) => setAccountRef(e.target.value)}
              />
            </label>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={verifyNow}
                onChange={(e) => setVerifyNow(e.target.checked)}
              />
              Тасдиқланган ва дарҳол фаол қилиш
            </label>
          </fieldset>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" pending={busyId === "new"}>
              Канални сақлаш
            </Button>
            <Button type="button" disabled={busyId !== null} onClick={() => setAdding(false)}>
              Бекор қилиш
            </Button>
          </div>
        </form>
      ) : (
        <Button type="button" variant="primary" onClick={() => setAdding(true)}>
          Янги канал қўшиш
        </Button>
      )}
    </div>
  );
}
