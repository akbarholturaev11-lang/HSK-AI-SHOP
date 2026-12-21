// Stable canonical slug from localized catalog input. Never introduce a random
// suffix on retry: the existing product unique constraint must catch duplicates.
const cyrillic: Record<string, string> = {
  а:"a", б:"b", в:"v", г:"g", д:"d", е:"e", ё:"yo", ж:"zh", з:"z", и:"i", й:"y", к:"k", л:"l", м:"m",
  н:"n", о:"o", п:"p", р:"r", с:"s", т:"t", у:"u", ф:"f", х:"kh", ц:"ts", ч:"ch", ш:"sh", щ:"shch",
  ъ:"", ы:"y", ь:"", э:"e", ю:"yu", я:"ya", ҳ:"h", қ:"q", ғ:"gh", ӯ:"u", ҷ:"j", ӣ:"i", ў:"o",
};
export function productDraftSlug(title: string): string {
  return Array.from(title.toLowerCase().normalize("NFKC"), (c) => cyrillic[c] ?? c).join("")
    .normalize("NFKD").replace(/\p{Mark}/gu, "").replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "").slice(0, 80).replace(/-$/, "");
}
