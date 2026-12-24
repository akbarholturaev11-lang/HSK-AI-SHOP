// PLAN S12.04g. The product's short video for the HSK AI limit window: upload,
// watch, choose who sees it, approve, retire. One block in the product card.
import { useCallback, useRef, useState, type ReactNode } from "react";
import {
  adminProductVideoSchema,
  CONTENT_DIGEST_HEADER,
  errorEnvelopeSchema,
  MAX_LEARNING_TAGS,
  OPERATION_KEY_HEADER,
  productVideoSchema,
  videoUploadResponseSchema,
  type AdminProductVideo,
  type LearningTag,
  type MediaRightsState,
  type ParentSnapshotOutcome,
  type ProductVideo as Video,
  type ReviewProductVideoRequest,
  type VideoLanguage,
  type VideoRejection,
} from "@hsk-ai-shop/shared";
import { z } from "zod";
import { Button } from "../../ui/Button";
import { newOperationKey, OWNER_SESSION_INVALID_EVENT } from "../access/api";
import { useAdminLeaveGuard } from "../navigation/leave";
import { OwnerReadMessage, useOwnerRead } from "../OwnerReadSections";

const MAX_BYTES = 20 * 1024 * 1024;
const UPLOAD_TIMEOUT_MS = 5 * 60_000;
const WRITE_TIMEOUT_MS = 20_000;

const LANGUAGES: readonly (readonly [VideoLanguage, string])[] = [["tj", "Тожикча"], ["ru", "Русча"], ["uz", "Ўзбекча"]];
const LEVELS: readonly (readonly [LearningTag, string])[] = [
  ["hsk1", "HSK 1"], ["hsk2", "HSK 2"], ["hsk3", "HSK 3"], ["hsk4", "HSK 4"], ["hsk5", "HSK 5"], ["hsk6", "HSK 6"],
];
const SKILLS: readonly (readonly [LearningTag, string])[] = [
  ["vocabulary", "Сўзлар"], ["characters", "Иероглиф"], ["writing", "Ёзув"],
  ["grammar", "Грамматика"], ["pronunciation", "Талаффуз"], ["listening", "Тинглаш"],
];
const RIGHTS: readonly (readonly [MediaRightsState, string])[] = [
  ["VERIFIED_OWNED", "Эгалик тасдиқланган"], ["VERIFIED_SUPPLIER_LICENSE", "Етказиб берувчи рухсати тасдиқланган"],
];
const REJECTED: Record<VideoRejection, string> = {
  not_mp4: "Бу файл MP4 видео эмас ёки бузилган. Уни MP4 қилиб қайта сақланг.",
  not_faststart: "Бу видео тўлиқ юкланмагунча ўйнамайди. Уни «Fast start» белгиси билан қайта сақлаб, яна юкланг.",
  video_codec: "Видео H.264 форматида эмас. Уни H.264 қилиб қайта сақланг.",
  audio_codec: "Овози AAC форматида эмас. Уни AAC қилиб қайта сақланг.",
  too_short: "Ролик 5 сониядан қисқа.",
  too_long: "Ролик 120 сониядан узун.",
};
const TOO_LARGE = "Файл 20 МБдан катта. Кичикроқ қилиб қайта сақланг.";
const SENT: Record<ParentSnapshotOutcome, string> = {
  accepted: "қабул қилинди",
  stale: "HSK AI да янгироғи бор",
  expired: "кечикди, кейинги сафар қайта юборилади",
  unavailable: "жавоб бўлмади, кейинги сафар қайта юборилади",
  rejected: "рад этилди, созламани текширинг",
};

const inDushanbe = (options: Intl.DateTimeFormatOptions, date: Date) =>
  new Intl.DateTimeFormat("uz-Cyrl-UZ", { timeZone: "Asia/Dushanbe", ...options }).format(date);

export function sentLine(sent: AdminProductVideo["last_sent"], now = new Date()): string {
  if (sent === null) return "Ҳали юборилмаган";
  const at = new Date(sent.at);
  const day: Intl.DateTimeFormatOptions = { dateStyle: "medium" };
  const date = inDushanbe(day, at) === inDushanbe(day, now) ? "Бугун" : inDushanbe(day, at);
  return `${date} ${inDushanbe({ hour: "2-digit", minute: "2-digit", hour12: false }, at)} · ${SENT[sent.outcome]}`;
}

export const fileSize = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} МБ`;

class WriteError extends Error {
  // definite: the server answered that nothing was saved.
  constructor(readonly code: string, readonly definite: boolean) { super(code); }
}

async function post<T>(path: string, schema: z.ZodType<T>, body: BodyInit, headers: Record<string, string>, timeoutMs: number): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: "POST", credentials: "same-origin", cache: "no-store", body, headers: { Accept: "application/json", ...headers },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new WriteError("network", false);
  }
  const data: unknown = await response.json().catch(() => null);
  if (response.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
  if (!response.ok) {
    const failure = errorEnvelopeSchema.safeParse(data);
    throw new WriteError(failure.success ? failure.data.error.code : "bad_response", response.status < 500 && response.status !== 408);
  }
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new WriteError("bad_response", false);
  return parsed.data;
}

const savedVideo = z.object({ video: productVideoSchema }).strict();

function failureText(error: unknown): string {
  if (!(error instanceof WriteError) || !error.definite) return "Натижа тасдиқланмади. Шу ернинг ўзида қайта урининг.";
  if (error.code === "revision_conflict" || error.code === "state_conflict") return "Маълумот ўзгариб қолган. Саҳифани янгилаб, қайта текширинг.";
  if (error.code === "payload_too_large") return TOO_LARGE;
  if (error.code === "unsupported_media_type") return REJECTED.not_mp4;
  if (error.code === "forbidden" || error.code === "unauthorized") return "Бу амалга рухсат йўқ.";
  return "Сақланмади. Маълумотни текшириб, қайта урининг.";
}

const panel = "mt-4 min-w-0 rounded-2xl bg-paper-raised p-6";

function Choices<T extends string>({ name, note, options, chosen, full = false, columns, change }: {
  name: string; note?: ReactNode; options: readonly (readonly [T, string])[]; chosen: readonly T[]; full?: boolean; columns: string;
  change: (next: T[]) => void;
}) {
  return <fieldset className="min-w-0">
    <legend className="text-sm font-semibold">{name}</legend>
    {note && <p className="mt-1 text-sm text-ink-secondary">{note}</p>}
    <div className={`mt-2 grid gap-2 ${columns}`}>
      {options.map(([value, label]) => {
        const on = chosen.includes(value);
        return <label key={value} className="flex min-h-11 items-center gap-2.5 rounded-xl bg-paper px-3 text-sm font-semibold">
          <input type="checkbox" className="size-5 shrink-0" checked={on} disabled={!on && full}
            onChange={() => change(on ? chosen.filter((item) => item !== value) : [...chosen, value])} />
          {label}
        </label>;
      })}
    </div>
  </fieldset>;
}

function UploadButton({ productId, label, primary, busy, setBusy, notice, done }: {
  productId: string; label: string; primary: boolean; busy: boolean; setBusy: (busy: boolean) => void;
  notice: (text: string) => void; done: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [sending, setSending] = useState(false);
  // The same file after an unclear answer is the same operation.
  const attempt = useRef<{ digest: string; key: string } | null>(null);
  async function upload(file: File) {
    notice("");
    if (file.size > MAX_BYTES) { notice(TOO_LARGE); return; }
    if (file.size === 0 || file.type !== "video/mp4") { notice(REJECTED.not_mp4); return; }
    setBusy(true); setSending(true);
    try {
      const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()));
      const digest = `sha-256=:${btoa(String.fromCharCode(...hash))}:`;
      if (attempt.current?.digest !== digest) attempt.current = { digest, key: newOperationKey() };
      const answer = await post(`/api/v1/owner/products/${encodeURIComponent(productId)}/video`, videoUploadResponseSchema, file,
        { "Content-Type": "video/mp4", [CONTENT_DIGEST_HEADER]: digest, [OPERATION_KEY_HEADER]: attempt.current.key }, UPLOAD_TIMEOUT_MS);
      attempt.current = null;
      if ("rejected" in answer) notice(REJECTED[answer.rejected]);
      else done();
    } catch (error) {
      if (error instanceof WriteError && error.definite) attempt.current = null;
      notice(error instanceof WriteError && !error.definite ? "Юклаш тасдиқланмади. Шу файлни қайта танланг." : failureText(error));
    } finally {
      setBusy(false); setSending(false);
    }
  }
  return <>
    <input ref={input} type="file" accept="video/mp4" hidden
      onChange={(event) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (file) void upload(file);
      }} />
    <Button variant={primary ? "primary" : "secondary"} pending={sending} disabled={busy} onClick={() => input.current?.click()}>
      {sending ? "Юкланяпти…" : label}
    </Button>
  </>;
}

const limits = "MP4, 5–120 сония, 20 МБ гача. Яхшиси тик видео, 15–30 сония.";

function VideoEditor({ state, video, published, reload, tagsChanged }: {
  state: AdminProductVideo; video: Video; published: boolean; reload: () => void; tagsChanged: () => void;
}) {
  const waiting = video.status !== "APPROVED";
  const start = {
    // A replacement usually speaks the same languages; the owner still confirms.
    languages: video.languages.length > 0 ? video.languages : state.approved?.languages ?? [],
    tags: state.learning_tags,
    rights: RIGHTS.some(([value]) => value === video.rights_state) ? video.rights_state : "",
  };
  const [form, setForm] = useState(start);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const write = useRef<{ body: string; key: string } | null>(null);
  const same = (a: readonly string[], b: readonly string[]) => [...a].sort().join() === [...b].sort().join();
  const newTags = !same(form.tags, start.tags);
  const dirty = newTags || !same(form.languages, start.languages) || form.rights !== start.rights;
  const canLeave = useCallback(() => {
    if (busy) { setMessage("Сақлаш ҳали тугамади. Шу ерда кутинг."); return false; }
    return !dirty || window.confirm("Сақланмаган маълумотни қолдириб чиқасизми?");
  }, [busy, dirty]);
  useAdminLeaveGuard(dirty || busy, canLeave);
  const edit = (next: Partial<typeof start>) => { setForm((old) => ({ ...old, ...next })); setMessage(""); };

  async function send(action: "review" | "retire", body: object, saved: () => void) {
    const text = JSON.stringify(body);
    if (write.current?.body !== action + text) write.current = { body: action + text, key: newOperationKey() };
    setBusy(true); setMessage("");
    try {
      await post(`/api/v1/owner/videos/${encodeURIComponent(video.id)}/${action}`, savedVideo, text,
        { "Content-Type": "application/json", [OPERATION_KEY_HEADER]: write.current.key }, WRITE_TIMEOUT_MS);
      write.current = null;
      saved();
    } catch (error) {
      if (error instanceof WriteError && error.definite) write.current = null;
      setMessage(failureText(error));
      setBusy(false);
    }
  }
  function save() {
    if (form.languages.length === 0) { setMessage("Ролик тилини белгиланг."); return; }
    if (form.rights === "") { setMessage("Фойдаланиш ҳуқуқини танланг."); return; }
    const body: ReviewProductVideoRequest = {
      expected_revision: video.revision, expected_product_revision: state.product_revision,
      rights_state: form.rights as MediaRightsState, languages: [...form.languages], learning_tags: [...form.tags],
    };
    void send("review", body, () => { reload(); if (newTags) tagsChanged(); });
  }
  function retire() {
    if (window.confirm("Роликни олиб ташлайсизми? У ўқувчиларга кўринмайди.")) {
      void send("retire", { expected_revision: video.revision }, reload);
    }
  }
  const full = form.tags.length >= MAX_LEARNING_TAGS;
  const levels = LEVELS.map(([tag]) => tag);
  const pick = (own: readonly LearningTag[], next: LearningTag[]) => edit({ tags: [...form.tags.filter((tag) => !own.includes(tag)), ...next] });
  return <>
    {waiting && state.approved !== null && <p className="mt-3 text-sm text-ink-secondary">Ҳозирги ролик янгиси тасдиқлангунча ишлайди.</p>}
    {!published && <p className="mt-3 text-sm text-ink-secondary">Товар нашр қилинмагунча ролик ўқувчига чиқмайди.</p>}
    <div className="mt-5 grid gap-6 md:grid-cols-[220px_minmax(0,1fr)]" data-admin-no-snapshot data-admin-no-swipe>
      <div>
        <video controls playsInline preload="metadata" src={`/api/v1/owner/videos/${encodeURIComponent(video.id)}/file`} aria-label="Ролик"
          className="mx-auto aspect-[9/16] w-full max-w-[220px] rounded-2xl bg-card-surface object-contain" />
        <p className="mt-3 text-center text-sm text-ink-secondary">{video.duration_seconds} сония · {fileSize(video.byte_size)}</p>
      </div>
      <div className="min-w-0 space-y-5">
        <fieldset disabled={busy} className="min-w-0 space-y-5">
          <Choices name="Ролик тили" note="Сўзсиз роликда учаласини белгиланг." options={LANGUAGES} chosen={form.languages}
            columns="grid-cols-1 sm:grid-cols-3" change={(languages) => edit({ languages })} />
          <Choices name="Даража" options={LEVELS} chosen={form.tags} full={full} columns="grid-cols-2 sm:grid-cols-3"
            note={form.tags.length === 0 ? "Даража ёки кўникма белгиланмаса, ролик чиқмайди." : full ? `Кўпи билан ${MAX_LEARNING_TAGS} та белги.` : undefined}
            change={(next) => pick(levels, next.filter((tag) => levels.includes(tag)))} />
          <Choices name="Кўникма" options={SKILLS} chosen={form.tags} full={full} columns="grid-cols-2 sm:grid-cols-3"
            change={(next) => pick(SKILLS.map(([tag]) => tag), next.filter((tag) => !levels.includes(tag)))} />
          <label className="block text-sm font-semibold">Фойдаланиш ҳуқуқи
            <select value={form.rights} onChange={(event) => edit({ rights: event.target.value as typeof start.rights })}
              className="mt-2 min-h-11 w-full rounded-lg border border-divider bg-paper px-3 py-2 text-base">
              <option value="" disabled>Танланг</option>
              {RIGHTS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        </fieldset>
        {message && <p role="alert" className="text-sm font-semibold text-gold-ink">{message}</p>}
        <div className="flex flex-wrap gap-3">
          <Button variant="primary" pending={busy} disabled={!waiting && !dirty} onClick={save}>{waiting ? "Тасдиқлаш" : "Сақлаш"}</Button>
          {!waiting && <UploadButton productId={video.product_id} label="Роликни алмаштириш" primary={false} busy={busy || dirty}
            setBusy={setBusy} notice={setMessage} done={reload} />}
          <Button disabled={busy} onClick={retire}>Роликни олиб ташлаш</Button>
        </div>
      </div>
    </div>
  </>;
}

function EmptyVideo({ productId, reload }: { productId: string; reload: () => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const canLeave = useCallback(() => { setMessage("Юклаш ҳали тугамади. Шу ерда кутинг."); return false; }, []);
  useAdminLeaveGuard(busy, canLeave);
  return <div className="mt-4">
    <p className="text-sm text-ink-secondary">Бепул дарси тугаган ўқувчи шу роликни кўриб, битта дарс олади.</p>
    {message && <p role="alert" className="mt-4 rounded-xl bg-gold-soft p-3 text-sm font-semibold text-gold-ink">{message}</p>}
    <div className="mt-4"><UploadButton productId={productId} label={message ? "Бошқа видео танлаш" : "Видео юклаш"} primary busy={busy}
      setBusy={setBusy} notice={setMessage} done={reload} /></div>
    <p className="mt-3 text-sm text-ink-secondary">{limits}</p>
  </div>;
}

export function ProductVideoBlock({ productId, published, onTagsChanged }: { productId: string; published: boolean; onTagsChanged: () => void }) {
  const read = useOwnerRead(`/api/v1/owner/products/${encodeURIComponent(productId)}/video`, adminProductVideoSchema, 12_000);
  const state = read.status === "ready" ? read.data : null;
  const video = state?.waiting ?? state?.approved ?? null;
  return <section className={panel} aria-labelledby="product-video" data-testid="admin-product-video">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 id="product-video" className="text-[19px] font-bold leading-[27px]">HSK AI учун ролик</h2>
      {video !== null && <span className={`rounded-full px-3 py-1 text-sm font-semibold ${video.status === "APPROVED" ? "bg-jade-soft text-jade-ink" : "bg-gold-soft text-gold-ink"}`}>
        {video.status === "APPROVED" ? published ? "Фаол" : "Тасдиқланган" : video.status === "BLOCKED" ? "Ҳуқуқ тасдиқланмаган" : "Тасдиқ кутяпти"}
      </span>}
    </div>
    {read.status !== "ready" ? <div className="mt-4"><OwnerReadMessage lang="ru" state={read} rows={2} uzbek /></div>
      : video === null ? <EmptyVideo productId={productId} reload={read.retry} />
        : <VideoEditor key={`${video.id}:${video.revision}`} state={read.data} video={video} published={published} reload={read.retry} tagsChanged={onTagsChanged} />}
    {state !== null && (video !== null || state.last_sent !== null) && <p className="mt-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-divider pt-4 text-sm">
      <span className="text-ink-secondary">HSK AI га охирги юбориш</span>
      <span className={`font-semibold ${state.last_sent?.outcome === "accepted" ? "text-jade-ink" : state.last_sent ? "text-gold-ink" : ""}`}>{sentLine(state.last_sent)}</span>
    </p>}
  </section>;
}
