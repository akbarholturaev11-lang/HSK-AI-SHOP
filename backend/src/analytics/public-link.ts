import { containsForbiddenAnalyticsPii } from "./events";

/** One source visit and one canonical fact, committed by the existing resolver. */
export async function recordPublicLinkVisit(db: D1Database, input: {
  id: string; linkId: string; kind: "qr_scan" | "short_visit"; bucket: string;
  source: string | null; medium: string | null; campaign: string | null;
  destination: string; observedAt: string;
}) {
  const source = db.prepare(`INSERT OR IGNORE INTO public_link_events
    (id,link_id,event_kind,dedupe_bucket,source,medium,campaign_ref,resolved_destination,observed_at)
    VALUES (?,?,?,?,?,?,?,?,?)`).bind(input.id,input.linkId,input.kind,input.bucket,input.source,input.medium,
      input.campaign,input.destination,input.observedAt);
  if (containsForbiddenAnalyticsPii(input.campaign) || (input.campaign !== null && !/^[A-Za-z][A-Za-z0-9_-]{1,79}$/.test(input.campaign))) return source.run();
  const event = db.prepare(`INSERT OR IGNORE INTO analytics_canonical_events
    (id,event_kind,cohort_domain,surface,direction,dedupe_scope,dedupe_key,campaign_ref,public_link_id,observed_at)
    SELECT ?, ?, 'shop_commerce', ?, 'unknown', 'source', 'public-link:' || e.id,
      e.campaign_ref,e.link_id,e.observed_at FROM public_link_events e
    WHERE e.link_id=? AND e.event_kind=? AND e.dedupe_bucket=?`)
    .bind(`aev_${crypto.randomUUID().replace(/-/g, "").slice(0,20)}`,
      input.kind === "qr_scan" ? "qr_scan" : "visit",input.kind === "qr_scan" ? "qr_print" : "web",
      input.linkId,input.kind,input.bucket);
  const result = await db.batch([source,event]);
  const first=result[0];
  if (!first) throw Error("Public-link event transaction returned no result");
  return first;
}
