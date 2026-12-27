// The release workflow reads the protected GitHub production environment
// secret on stdin or from its environment, never through an argument or log.
// Restrict this additive Worker upload to the reviewed six identity bindings.
import { writeFileSync } from "node:fs";
import { Buffer } from "node:buffer";
import process from "node:process";
import { error } from "node:console";
import { pathToFileURL } from "node:url";

const NAMES = [
  "SHOP_CUSTOMER_AUDIENCE", "SHOP_CUSTOMER_CLIENT_CREDENTIAL", "SHOP_CUSTOMER_CLIENT_ID",
  "SHOP_CUSTOMER_ISSUER", "SHOP_CUSTOMER_SIGNING_KID", "SHOP_CUSTOMER_SIGNING_PUBLIC_KEY",
];

export function validateCustomerSecrets(raw) {
  let value;
  try { value = JSON.parse(raw); } catch { throw new Error("Invalid Shop customer connection bundle"); }
  const bad = () => { throw new Error("Invalid Shop customer connection bundle"); };
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      JSON.stringify(Object.keys(value).sort()) !== JSON.stringify(NAMES)) bad();
  if (value.SHOP_CUSTOMER_ISSUER !== "https://hskai.app" ||
      value.SHOP_CUSTOMER_CLIENT_ID !== "hsk-ai-shop-worker-client" ||
      value.SHOP_CUSTOMER_AUDIENCE !== "hsk-ai-shop-customer" ||
      typeof value.SHOP_CUSTOMER_CLIENT_CREDENTIAL !== "string" ||
      !/^[!-~]{32,256}$/.test(value.SHOP_CUSTOMER_CLIENT_CREDENTIAL) ||
      typeof value.SHOP_CUSTOMER_SIGNING_KID !== "string" ||
      !/^[A-Za-z0-9._-]{4,128}$/.test(value.SHOP_CUSTOMER_SIGNING_KID) ||
      typeof value.SHOP_CUSTOMER_SIGNING_PUBLIC_KEY !== "string" ||
      !/^[A-Za-z0-9_-]{43}$/.test(value.SHOP_CUSTOMER_SIGNING_PUBLIC_KEY) ||
      Buffer.from(value.SHOP_CUSTOMER_SIGNING_PUBLIC_KEY, "base64url").toString("base64url") !== value.SHOP_CUSTOMER_SIGNING_PUBLIC_KEY) bad();
  return value;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const output = process.argv[2];
    if (!output || process.argv.length !== 3) throw new Error("Invalid arguments");
    process.umask(0o077);
    writeFileSync(output, JSON.stringify(validateCustomerSecrets(process.env.SHOP_CUSTOMER_CONNECTION_SECRETS ?? "")), { mode: 0o600 });
  } catch {
    // Never print input, values or parser/FS details.
    error("Invalid Shop customer connection bundle");
    process.exitCode = 1;
  }
}
