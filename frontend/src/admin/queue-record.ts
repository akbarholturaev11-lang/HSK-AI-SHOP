import { ownerQueueRecordRefSchema, type AdminQueueItem } from "@hsk-ai-shop/shared";

const paths = { product: "/admin/products", refund: "/admin/refunds" } as const;

export function ownerQueueRecordPath(job: Pick<AdminQueueItem, "target_kind" | "target_ref"> &
  Partial<Pick<AdminQueueItem, "job_id" | "kind" | "order_ref">>): string | undefined {
  const kind = job.target_kind;
  if (kind === "payment" && job.job_id === null && job.kind === "payment_receipt_review") {
    return ownerCommerceRecordPath("payments", job.target_ref);
  }
  if (kind === "order" && typeof job.job_id === "string" && job.order_ref) {
    return ownerCommerceRecordPath("quotes", job.order_ref);
  }
  if (kind !== "product" && kind !== "refund") return undefined;
  const ref = ownerQueueRecordRefSchema.safeParse(job.target_ref);
  return ref.success ? `${paths[kind]}?record=${encodeURIComponent(ref.data)}` : undefined;
}

export function ownerQueueRecordRef(path: string): string | undefined {
  const query = path.split("#", 1)[0]?.split("?")[1];
  if (!query) return undefined;
  const refs = new URLSearchParams(query).getAll("record");
  if (refs.length !== 1) return undefined;
  const ref = ownerQueueRecordRefSchema.safeParse(refs[0]);
  return ref.success ? ref.data : undefined;
}

/** View an existing server-returned order ref without creating or changing it. */
export function ownerCommerceRecordPath(area: "quotes" | "purchase" | "payments", orderRef: string): string | undefined {
  const ref = ownerQueueRecordRefSchema.safeParse(orderRef);
  return ref.success ? `/admin/${area}?record=${encodeURIComponent(ref.data)}` : undefined;
}

export function ownerSkuId(value: string | undefined): string | undefined {
  return value !== undefined && /^sku_[A-Za-z0-9_-]{22}$/.test(value) ? value : undefined;
}

export function ownerSkuMediaPath(value: string | undefined): string | undefined {
  const sku = ownerSkuId(value);
  return sku ? `/admin/media?record=${encodeURIComponent(sku)}` : undefined;
}

export function ownerQrProductId(value: string | undefined): string | undefined {
  return value !== undefined && /^prd_[A-Za-z0-9_-]{22}$/.test(value) ? value : undefined;
}

export function ownerProductCodesPath(value: string | undefined): string | undefined {
  const product = ownerQrProductId(value);
  return product ? `/admin/product-codes?record=${encodeURIComponent(product)}` : undefined;
}
