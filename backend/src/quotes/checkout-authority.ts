// Trusted non-public basis for the existing Custom quote/checkout lane.
// SQL fragments contain only server-owned aliases and fixed conditions.
import { CURRENT_LEGAL_DOCS } from "../auth/terms";
import { quarantinedSql, WORKERS_LOCKED_SQL } from "../recovery/gates";

export const newShopOrderAllowed = `NOT EXISTS (SELECT 1 FROM shop_pauses WHERE id = 'new_orders' AND active = 1) AND NOT ${WORKERS_LOCKED_SQL}`;
export const customCheckoutCurrentDocs = [CURRENT_LEGAL_DOCS.termsVersion, CURRENT_LEGAL_DOCS.privacyVersion];
export const customCheckoutValidOwner = `EXISTS (SELECT 1 FROM auth_credentials cred JOIN operators op ON op.id = cred.principal_ref
  WHERE cred.id = ? AND op.id = ? AND cred.principal_kind = 'owner' AND cred.via = 'direct' AND op.status = 'active'
    AND cred.revoked_at IS NULL AND julianday(cred.expires_at) > julianday('now') AND NOT ${quarantinedSql("credential", "cred.id")})`;
export const customCheckoutValidCustomer = `EXISTS (SELECT 1 FROM auth_credentials cred
  WHERE cred.id = ? AND cred.principal_ref = c.id AND cred.principal_kind = 'customer' AND cred.via = 'direct'
    AND cred.revoked_at IS NULL AND julianday(cred.expires_at) > julianday('now') AND NOT ${quarantinedSql("credential", "cred.id")})`;
export const customCheckoutCustomerEligible = `c.status = 'active' AND c.terms_version = ? AND c.privacy_version = ?
  AND julianday(c.acknowledged_at) IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM account_deletion_requests d WHERE d.customer_id = c.id)
  AND EXISTS (SELECT 1 FROM customer_notification_guard g JOIN customer_notification_bindings n ON n.id = g.active_binding_id
    AND n.customer_id = g.customer_id AND n.binding_revision = g.binding_revision AND n.status = 'active' AND julianday(n.verified_at) IS NOT NULL
    WHERE g.customer_id = c.id)`;

export const customCheckoutPolicyEligible = `policy.version = (SELECT max(p.version) FROM custom_checkout_policy_versions p
  WHERE julianday(p.effective_at) <= julianday('now'))
  AND policy.revoked_at IS NULL AND julianday(policy.valid_until) > julianday('now')
  AND EXISTS (SELECT 1 FROM evidence_objects e WHERE e.id = policy.terms_evidence_ref AND e.kind = 'supplier_document'
    AND e.owner_kind = 'owner' AND e.owner_ref = policy.approved_by AND NOT ${quarantinedSql("evidence", "e.id")})
  AND EXISTS (SELECT 1 FROM evidence_objects e WHERE e.id = policy.seller_evidence_ref AND e.kind = 'supplier_document'
    AND e.owner_kind = 'owner' AND e.owner_ref = policy.approved_by AND NOT ${quarantinedSql("evidence", "e.id")})`;

// Match a selected covered warehouse and both locality catalogs, never the
// customer's city label or an arbitrary carrier selected by the browser.
export const customCheckoutRouteJoins = `JOIN carrier_locality_coverage cov ON cov.active = 1
  JOIN carrier_services cs ON cs.id = cov.carrier_service_id AND cs.status = 'active' AND cs.evidence_ref IS NOT NULL
  JOIN carrier_service_versions sv ON sv.carrier_service_id = cs.id AND sv.version = cs.version AND sv.status = 'active'
    AND sv.evidence_ref = cs.evidence_ref
  JOIN localities loc ON loc.id = cov.locality_id AND loc.active = 1
  JOIN custom_checkout_locality_links map ON map.carrier_locality_id = loc.id AND map.enabled = 1
  JOIN delivery_localities locality ON locality.id = map.delivery_locality_id AND locality.status = 'ACTIVE'
  JOIN evidence_objects ce ON ce.id = cs.evidence_ref AND ce.kind = 'delivery_proof' AND ce.owner_kind = 'owner'
    AND NOT ${quarantinedSql("evidence", "ce.id")}
  JOIN evidence_objects me ON me.id = map.evidence_ref AND me.kind = 'delivery_proof' AND me.owner_kind = 'owner'
    AND me.owner_ref = map.approved_by AND NOT ${quarantinedSql("evidence", "me.id")}`;
export const customCheckoutMatchPinnedRoute = `cov.id = binding.coverage_id AND cov.revision = binding.coverage_revision
  AND cs.id = binding.carrier_id AND cs.version = binding.carrier_version
  AND loc.id = binding.carrier_locality_id AND loc.revision = binding.carrier_locality_revision
  AND locality.id = binding.delivery_locality_id AND map.revision = binding.locality_link_revision`;

export const customCheckoutNoExistingObligation = `o.payment_state = 'not_started' AND o.consent_revision = 0 AND o.logistics_state = 'not_started'
  AND o.procurement_state IN ('not_started', 'sourcing', 'quote_ready', 'quote_expired')
  AND NOT EXISTS (SELECT 1 FROM quote_versions prev WHERE prev.order_id = o.id AND (prev.status = 'accepted' OR prev.accepted_at IS NOT NULL))
  AND NOT EXISTS (SELECT 1 FROM payment_instructions pay WHERE pay.order_ref = o.order_ref)
  AND NOT EXISTS (SELECT 1 FROM payable_intentions pay WHERE pay.reference_id = o.order_ref)
  AND NOT EXISTS (SELECT 1 FROM procurement_preparation_tasks p WHERE p.order_ref = o.order_ref)
  AND NOT EXISTS (SELECT 1 FROM cargo_parcels p WHERE p.order_ref = o.order_ref)
  AND NOT EXISTS (SELECT 1 FROM return_cases p WHERE p.order_ref = o.order_ref)`;
