import { customerLocalityDirectorySchema, type CustomerLocalityDirectory } from "@hsk-ai-shop/shared";
import { withCustomerReadDeadline } from "../customerRead";

type Locality = CustomerLocalityDirectory["localities"][number];

export async function readLocalityDirectory(signal: AbortSignal, fetcher: typeof fetch = fetch): Promise<CustomerLocalityDirectory> {
  return withCustomerReadDeadline(signal, async (bounded) => {
    const response = await fetcher("/api/v1/customer/addresses/localities", {
      credentials: "same-origin", cache: "no-store", signal: bounded,
    });
    if (!response.ok) throw new Error("locality_directory_unavailable");
    return customerLocalityDirectorySchema.parse(await response.json());
  });
}

const fold = (value: string) => value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

export function matchesLocality(item: Partial<Locality>, query: string): boolean {
  const needles = fold(query).match(/[\p{L}\p{N}]+/gu) ?? [];
  const alias = item.id?.replace(/^loc_/, "").replace(/_/g, " ");
  const haystack = fold([item.label_tj, item.label_ru, item.region_tj, item.region_ru, alias].filter(Boolean).join(" "));
  return needles.every((word) => haystack.includes(word));
}
