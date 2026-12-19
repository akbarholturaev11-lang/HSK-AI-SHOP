// Shared HTTP error mappers for catalog, intake, and media domain denials
// used by both /api/v1/owner and /api/v1/agent routes.
import type { CatalogDenial } from "../catalog";
import type { IntakeDenial } from "../intake";
import type { MediaDenial } from "../media";
import { fail, type AppContext } from "../http";

export function catalogError(c: AppContext, outcome: CatalogDenial) {
  switch (outcome) {
    case "unauthorized":
    case "revoked":
      return fail(c, "unauthorized");
    case "forbidden":
      return fail(c, "forbidden");
    case "not_found":
      return fail(c, "not_found");
    case "invalid_request":
      return fail(c, "invalid_request");
    case "paused":
      return fail(c, "paused");
    case "key_reused":
      return fail(c, "operation_key_reused");
    case "conflict":
      return fail(c, "revision_conflict");
    case "duplicate":
    case "not_publishable":
      return fail(c, "state_conflict");
  }
}

export function intakeError(c: AppContext, outcome: IntakeDenial) {
  if (outcome === "invalid_state") return fail(c, "state_conflict");
  return catalogError(c, outcome);
}

export function mediaError(c: AppContext, outcome: MediaDenial) {
  return catalogError(c, outcome);
}
