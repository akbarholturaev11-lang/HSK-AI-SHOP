// Shared HTTP error mappers for catalog, intake, and media domain denials
// used by both /api/v1/owner and /api/v1/agent routes.
import type { ErrorCode } from "@hsk-ai-shop/shared";
import type { CatalogDenial } from "../catalog";
import type { IntakeDenial } from "../intake";
import type { MediaDenial } from "../media";
import { fail, type AppContext } from "../http";

export function catalogErrorCode(outcome: CatalogDenial): ErrorCode {
  switch (outcome) {
    case "unauthorized":
    case "revoked":
      return "unauthorized";
    case "forbidden":
      return "forbidden";
    case "not_found":
      return "not_found";
    case "invalid_request":
      return "invalid_request";
    case "paused":
      return "paused";
    case "key_reused":
      return "operation_key_reused";
    case "conflict":
      return "revision_conflict";
    case "duplicate":
    case "not_publishable":
      return "state_conflict";
  }
}

export function catalogError(c: AppContext, outcome: CatalogDenial) {
  return fail(c, catalogErrorCode(outcome));
}

export function intakeError(c: AppContext, outcome: IntakeDenial) {
  if (outcome === "invalid_state") return fail(c, "state_conflict");
  return catalogError(c, outcome);
}

export function mediaError(c: AppContext, outcome: MediaDenial) {
  return catalogError(c, outcome);
}
