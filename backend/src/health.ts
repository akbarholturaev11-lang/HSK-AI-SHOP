// Step 2.4. Public health read: a local process check only. It never calls
// HSK AI, suppliers, LakLak or storage (PLAN S02.02/S02.03).
import type { HealthResponse } from "@hsk-ai-shop/shared";

export function health(): HealthResponse {
  return { status: "ok" };
}
