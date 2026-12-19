// One-time handoff from the pre-provisioned closed Worker to versions upload.
export const WORKER = "hsk-ai-shop-api";
export const ACCOUNT = "52007440b2ee923deee1ec11be0d1ab8";
export const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const WORKER_ID = "a5680683ccf94546995ccbe6f931b7dd";
const DOMAIN_ID = "5ffd562d9df1ec1d2c85d4d8b22ec3b99712bec2";
const HOST = "shop.hskai.app";
const D1 = "6740e001-430a-4734-b965-943fd21ce190";
const R2 = "hsk-ai-shop-media";
// Reviewed non-secret metadata: the original, automatically deployed closed stub.
const BOOTSTRAP_DEPLOYMENT = "beffccab-4275-4af1-9316-c8f9ea9870ef";
const BOOTSTRAP_VERSION = "d46d3b12-fca9-4ee9-90be-39408e2df2c1";
const script = "/scripts/" + WORKER;

const empty = (value) => Array.isArray(value) && value.length === 0;
const exactBinding = ({ name, type, text, database_id: databaseId, id, bucket_name: bucketName }) => {
  switch (name) {
    case "RELEASE_FLAGS": return type === "plain_text" && text === "{}";
    case "SHOP_ENV": return type === "plain_text" && text === "production";
    case "SHOP_ORIGIN": return type === "plain_text" && text === "https://" + HOST;
    case "SHOP_DB": return type === "d1" && databaseId === D1 && (id === undefined || id === D1);
    case "SHOP_MEDIA": return type === "r2_bucket" && bucketName === R2;
    default: return false;
  }
};

export function hasNoPreviews(subdomain) {
  return subdomain?.enabled === false && subdomain.previews_enabled === false;
}

export async function workerRead(path, apiToken, label) {
  if (!apiToken) throw Error("Missing Shop Worker deployment credential");
  const response = await globalThis.fetch("https://api.cloudflare.com/client/v4/accounts/" + ACCOUNT + "/workers" + path, {
    headers: { Authorization: "Bearer " + apiToken },
    redirect: "error",
    signal: globalThis.AbortSignal.timeout(15000),
  });
  if (!response.ok) throw Error("Could not verify Shop Worker " + label + " (HTTP " + response.status + ")");
  const { result, success } = await response.json();
  if (success !== true || result == null) throw Error("Cloudflare did not confirm Shop Worker " + label);
  return result;
}

export async function closedDomain() {
  const response = await globalThis.fetch("https://" + HOST + "/api/v1/health", {
    redirect: "error",
    signal: globalThis.AbortSignal.timeout(15000),
  });
  return response.status === 503 && response.headers.get("cache-control") === "no-store" &&
    response.headers.get("x-robots-tag") === "noindex, nofollow";
}

export async function uploadMode(read, domainClosed, afterUpload = false) {
  const { deployments } = await read(script + "/deployments", "current deployment");
  if (!Array.isArray(deployments) || deployments.length === 0) throw Error("Missing Shop Worker deployment history");
  const current = deployments[0];
  // Never adopt a different deployment, including a later rollback to this version.
  if (deployments.length !== 1 || current?.id !== BOOTSTRAP_DEPLOYMENT) return "strict";
  if (current.source !== "api" || current.strategy !== "percentage" ||
      current.annotations?.["workers/triggered_by"] !== "upload" ||
      !Array.isArray(current.versions) || current.versions.length !== 1 ||
      current.versions[0].version_id !== BOOTSTRAP_VERSION || current.versions[0].percentage !== 100) {
    throw Error("Shop bootstrap does not match the original API deployment at 100%");
  }

  const [worker, version, cron, closed] = await Promise.all([
    read("/workers/" + WORKER_ID, "identity and domain"),
    read("/workers/" + WORKER_ID + "/versions/" + BOOTSTRAP_VERSION, "bootstrap version"),
    read(script + "/schedules", "bootstrap cron triggers"),
    domainClosed(),
  ]);
  const domains = worker.references?.domains;
  if (worker.id !== WORKER_ID || worker.name !== WORKER || !hasNoPreviews(worker.subdomain) ||
      !Array.isArray(domains) || domains.length !== 1 || domains[0].id !== DOMAIN_ID ||
      domains[0].hostname !== HOST || closed !== true) {
    throw Error("Shop bootstrap requires the original Worker, its only custom domain closed, and no previews");
  }
  if (version.id !== BOOTSTRAP_VERSION || version.number !== 1) {
    throw Error("Shop bootstrap does not match the original Worker version");
  }
  if (!empty(cron.schedules)) throw Error("Shop bootstrap must have no Cron triggers");

  // Check legacy settings only before upload, when the API has no new candidate.
  // Before switching traffic, recheck the immutable deployed version and domain.
  if (!afterUpload) {
    const settings = await read(script + "/settings", "bootstrap settings");
    const bindings = settings.bindings;
    if (!Array.isArray(bindings) || bindings.length !== 5 ||
        new Set(bindings.map(({ name }) => name)).size !== 5 || !bindings.every(exactBinding) ||
        settings.compatibility_date !== "2026-12-01" || !empty(settings.compatibility_flags) ||
        settings.logpush !== false || !empty(settings.tail_consumers)) {
      throw Error("Shop bootstrap bindings or settings differ from the reviewed default-off Worker");
    }
  }
  return "bootstrap";
}
