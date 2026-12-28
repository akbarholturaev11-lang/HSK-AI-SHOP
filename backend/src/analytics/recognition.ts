// Read-only recognition over canonical commerce facts. All amounts are minor TJS.
export interface CommerceFact {
  readonly event_kind: string;
  readonly direction: string;
  readonly order_ref: string | null;
  readonly amount_tjs_minor: number | null;
  readonly agency_fee_tjs_minor: number | null;
}

export function recognizedAmount(row: CommerceFact): number | null {
  const n = row.direction === "china_agency" ? row.agency_fee_tjs_minor
    : ["laklak_local", "educational_books"].includes(row.direction) ? row.amount_tjs_minor : null;
  return n !== null && Number.isSafeInteger(n) && n >= 0 ? n : null;
}

export function settleCommerce(rows: readonly CommerceFact[]) {
  const sales = new Map<string, { direction: string; revenue: number; returned: number }>();
  let gross = 0;
  let returned = 0;
  let missing = false;
  for (const r of rows) {
    if (r.event_kind !== "valid_contract_sale") continue;
    const amount = recognizedAmount(r);
    if (amount === null || !r.order_ref || sales.has(r.order_ref)) {
      missing = true;
      continue;
    }
    sales.set(r.order_ref, { direction: r.direction, revenue: amount, returned: 0 });
    gross += amount;
  }
  for (const r of rows) {
    if (r.event_kind !== "refunded") continue;
    const amount = recognizedAmount(r);
    const sale = r.order_ref ? sales.get(r.order_ref) : undefined;
    if (!sale || sale.direction !== r.direction || amount === null || sale.returned + amount > sale.revenue) {
      missing = true;
      continue;
    }
    sale.returned += amount;
    returned += amount;
  }
  if (!Number.isSafeInteger(gross) || !Number.isSafeInteger(returned)) missing = true;
  const closed = [...sales.values()].filter(s => s.revenue > 0 && s.revenue === s.returned).length;
  return {
    gross: missing ? null : gross,
    returned: missing ? null : returned,
    net: missing ? null : gross - returned,
    netSales: missing ? null : sales.size - closed,
    missing,
  };
}
