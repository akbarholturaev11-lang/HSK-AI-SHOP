/** Source-owned milestones. No inference from a visit, receipt or advance to a sale. */
export async function readFunnelSources(db:D1Database,from:string,until:string){
  const start=new Date(from).toISOString(),end=new Date(until).toISOString();
  const counts=await db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM public_link_events WHERE event_kind='short_visit' AND observed_at>=?1 AND observed_at<?2) visits,
      (SELECT COUNT(*) FROM public_link_events WHERE event_kind='qr_scan' AND observed_at>=?1 AND observed_at<?2) qrScans,
      (SELECT COUNT(*) FROM analytics_canonical_events WHERE event_kind='product_view' AND cohort_domain='shop_commerce' AND dedupe_scope='source' AND dedupe_key GLOB 'product-view:*' AND observed_at>=?1 AND observed_at<?2) productViews,
      (SELECT COUNT(*) FROM order_acquisition_bindings WHERE bound_at>=?1 AND bound_at<?2) boundOrders,
      (SELECT COUNT(*) FROM orders WHERE created_at>=?1 AND created_at<?2) requests,
      (SELECT COUNT(DISTINCT order_id) FROM quote_versions WHERE issued_at>=?1 AND issued_at<?2) quotes,
      (SELECT COUNT(DISTINCT order_id) FROM order_material_events WHERE event_type='quote_accepted' AND created_at>=?1 AND created_at<?2) checkouts,
      (SELECT COUNT(*) FROM payment_receipt_commits WHERE committed_at>=?1 AND committed_at<?2) fundsReceipts,
      (SELECT CASE WHEN EXISTS (
          SELECT 1 FROM ledger_entries correction JOIN ledger_entries original ON original.id=correction.correction_of_id
          WHERE original.category IN ('recognized_revenue','agency_fee_revenue') AND original.effective_at>=?1 AND original.effective_at<?2
        ) THEN NULL ELSE COUNT(DISTINCT COALESCE(order_id,source_kind||':'||source_ref)) END FROM ledger_entries
        WHERE source_kind IN ('salam_sale','laklak_sale','agency_fee') AND category IN ('recognized_revenue','agency_fee_revenue')
        AND accounting_effect='increase' AND signed_amount_minor>0 AND entry_kind='original' AND currency='TJS'
        AND effective_at>=?1 AND effective_at<?2) sales,
      (SELECT COUNT(*) FROM (SELECT r.release_id FROM handover_receipts r
        JOIN (SELECT receipt_id,MAX(occurred_at) last_at FROM handover_receipt_events GROUP BY receipt_id) e ON e.receipt_id=r.id
        WHERE r.status='received' AND r.received_units=r.total_units AND r.disputed_units=0 AND e.last_at>=?1 AND e.last_at<?2
        UNION SELECT w.id FROM warehouse_releases w WHERE w.status='handed_over' AND w.handover_evidence_ref IS NOT NULL AND w.handed_over_at>=?1 AND w.handed_over_at<?2
          AND NOT EXISTS (SELECT 1 FROM handover_receipts t WHERE t.release_id=w.id))) fulfilled,
      (SELECT COUNT(*) FROM owner_actual_refund_transfers WHERE occurred_at>=?1 AND occurred_at<?2) refundTransfers
  `).bind(start,end).first<Record<string,number|null>>();
  if(!counts)throw Error("Funnel sources returned no result");
  const hasBoundOrders = Number(counts.boundOrders ?? 0) > 0;
  return {from:start,until:end,counts,
    level:"product",campaignConversion:null,
    missing:hasBoundOrders?[]:["visit-to-order-binding"],
    notes:["Product views count deduplicated daily non-bot storefront product opens and do not imply intent or a sale.","Receipts are protected funds and do not establish sales.","Fulfillment counts fully received, undisputed releases at the latest receipt event, and handovers recorded with proof.","Refund principal and revenue reversal are separate financial facts.","Corrected sale postings require reconciliation before a sale count is stated."]};
}
