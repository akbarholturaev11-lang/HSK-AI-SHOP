import { ownerQueueRecordRefSchema, type AdminQueueItem } from "@hsk-ai-shop/shared";

const paths = { product: "/admin/products", refund: "/admin/refunds" } as const;

export function ownerQueueRecordPath(job: Pick<AdminQueueItem, "target_kind" | "target_ref">): string | undefined {
  const kind = job.target_kind;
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
