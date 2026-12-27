import test from "node:test";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { validateCustomerSecrets } from "./shop-customer-secrets.mjs";

const good = {
  SHOP_CUSTOMER_ISSUER: "https://hskai.app",
  SHOP_CUSTOMER_CLIENT_ID: "hsk-ai-shop-worker-client",
  SHOP_CUSTOMER_AUDIENCE: "hsk-ai-shop-customer",
  SHOP_CUSTOMER_CLIENT_CREDENTIAL: "fixture-".repeat(6),
  SHOP_CUSTOMER_SIGNING_KID: "synthetic-test-kid",
  SHOP_CUSTOMER_SIGNING_PUBLIC_KEY: Buffer.alloc(32,7).toString("base64url"),
};
test("allows only the exact reviewed customer secret set", () => {
  assert.deepEqual(validateCustomerSecrets(JSON.stringify(good)),good);
  for (const change of [
    { OTHER_WORKER_SECRET: "ignored" }, { RELEASE_FLAGS: "{}" },
    { SHOP_CUSTOMER_ISSUER: "http://hskai.app" }, { SHOP_CUSTOMER_CLIENT_ID: "wrong-client" },
    { SHOP_CUSTOMER_CLIENT_CREDENTIAL: "short" }, { SHOP_CUSTOMER_SIGNING_PUBLIC_KEY: "short" },
    { SHOP_CUSTOMER_SIGNING_KID: null }, { SHOP_CUSTOMER_AUDIENCE: "other" },
  ]) assert.throws(()=>validateCustomerSecrets(JSON.stringify({...good,...change})),/Invalid Shop customer connection bundle/);
  assert.throws(()=>validateCustomerSecrets("bad input"),/Invalid Shop customer connection bundle/);
});
