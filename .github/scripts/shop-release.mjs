import { log } from "node:console";
import process from "node:process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";

const WORKER = "hsk-ai-shop-api";
const ACCOUNT = "52007440b2ee923deee1ec11be0d1ab8";
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const digest = (value) => createHash("sha256").update(value).digest("hex");

function migrationManifest() {
  const files = readdirSync("migrations").filter((name) => name.endsWith(".sql")).sort();
  if (files.length === 0 || files.some((name) => !/^\d{4}_[a-z0-9_]+\.sql$/.test(name))) {
    throw Error("Invalid or empty Shop migration list");
  }
  return {
    names: files,
    sha256: digest(JSON.stringify(files.map((name) => [name, digest(readFileSync(`migrations/${name}`))]))),
  };
}

const [mode, output, expectedVersion] = process.argv.slice(2);
switch (mode) {
  case "migration-manifest": {
    log(JSON.stringify(migrationManifest()));
    break;
  }
  case "require-verified-migrations": {
    const { names, sha256 } = migrationManifest();
    const verified = process.env.SHOP_D1_VERIFIED_MIGRATIONS_SHA256;
    if (!/^[0-9a-f]{64}$/.test(verified ?? "") || verified !== sha256) {
      throw Error(`Shop production D1 journal must be reviewed before release. Candidate: ${names.length} files, manifest ${sha256}. No migration was run.`);
    }
    log(`Shop production D1 review matches ${names.length} committed migration files.`);
    break;
  }
  case "require-private-previews": {
    const apiToken = process.env.CLOUDFLARE_API_TOKEN;
    if (!apiToken) throw Error("Missing Shop Worker deployment credential");
    const response = await globalThis.fetch(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/workers/scripts/${WORKER}/subdomain`, {
      headers: { Authorization: `Bearer ${apiToken}` },
      redirect: "error",
      signal: globalThis.AbortSignal.timeout(15000),
    });
    if (!response.ok) throw Error(`Could not verify Shop Worker preview settings (HTTP ${response.status})`);
    const { result, success } = await response.json();
    if (success !== true || result?.enabled !== false || result.previews_enabled !== false) {
      throw Error("Shop workers.dev and preview URLs must both be off before release");
    }
    log("Shop workers.dev and preview URLs are off.");
    break;
  }
  case "uploaded-version": {
    const rows = readFileSync(output, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
    const uploads = rows.filter((event) => event.type === "version-upload");
    const [upload] = uploads;
    if (uploads.length !== 1 || upload.version !== 1 || upload.worker_name !== WORKER ||
        !UUID.test(upload.version_id ?? "") || upload.preview_url || upload.preview_alias_url) {
      throw Error("Expected one uploaded version of the Shop Worker with no preview URL");
    }
    log(upload.version_id);
    break;
  }
  case "confirm-deployment": {
    const { versions } = JSON.parse(readFileSync(output, "utf8"));
    if (!UUID.test(expectedVersion ?? "") || !Array.isArray(versions) || versions.length !== 1 ||
        versions[0].version_id !== expectedVersion || versions[0].percentage !== 100) {
      throw Error("Production is not serving the expected Shop Worker version at 100%");
    }
    log(`Cloudflare confirms Shop Worker version ${expectedVersion} at 100%.`);
    break;
  }
  default:
    throw Error("Unsupported Shop release preflight command");
}
