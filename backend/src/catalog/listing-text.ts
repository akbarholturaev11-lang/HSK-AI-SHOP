// S01.03, S06.03: what a product's public text must have and must not say.
// Publishing a product and editing a published one use the same rules.
// JavaScript's \b and \w know Latin letters only, so Cyrillic words use \p{L}.
// A bare stem also hides inside ordinary words: "варақ" (a sheet of paper)
// holds "арақ", "салом" (hello) holds "сало" and "новинок" holds "вино".

// Prohibited / non-halal / unlawful categories (S01.03). Screened across
// localized titles, descriptions and tags.
const PROHIBITED_GOODS_PATTERNS: readonly RegExp[] = [
  /\b(alcohol|vodka|whisky|whiskey|wine|beer|liquor)\b/i,
  /(алкогол|спиртн|(?<!\p{L})(водк|виск|вино(?!град)|пиво|шароб|арақ))/iu,
  /\b(pork|bacon|ham|lard)\b/i,
  /(свинин|(?<!\p{L})(бекон|сало(?!м))|гӯшти хук)/iu,
  /\b(tobacco|cigarette|vape|nicotine|hookah)\b/i,
  /(табак|сигарет|вейп|никотин|кальян|тамоку|сигор)/iu,
  /\b(gambling|casino|lottery|betting)\b/i,
  /(казино|азартн|лотере|қимор)/iu,
  /\b(weapon|firearm|ammunition|knife\s+combat)\b/i,
  /(оружи|боеприпас|силоҳ)/iu,
  /\b(counterfeit|replica|fake\s+brand|pirated)\b/i,
  /(подделк|реплик[ау](?!\p{L})|контрафакт|қалбакӣ)/iu,
];

// Unsupported outcome promises, fabricated urgency, fake discounts, or
// unauthorized free-PRO entitlement claims (S01.03, S06.03b).
const UNSUPPORTED_CLAIM_PATTERNS: readonly RegExp[] = [
  /(100%\s*(guarantee|pass|result)|guaranteed\s+hsk)/i,
  /(гарантия\s+(сдачи|100%|результата)|100%\s*гарант)/iu,
  /(кафолати\s*100%|100%\s*кафолат|ҳатман\s+месупоред)/iu,
  /(free\s+pro(?!\p{L})|бесплатн\p{L}*\s+pro(?!\p{L})|(?<!\p{L})pro\s+ройгон|ройгон\s+pro(?!\p{L}))/iu,
  /(only\s+today|last\s+chance|только\s+сегодня|танҳо\s+имрӯз)/iu,
  /(fake\s+discount|фиктивн\p{L}*\s+скидк)/iu,
];

function containsAny(texts: readonly (string | null | undefined)[], patterns: readonly RegExp[]): boolean {
  const joined = texts.filter((t): t is string => typeof t === "string" && t.trim().length > 0).join("\n");
  if (joined.length === 0) return false;
  return patterns.some((re) => re.test(joined));
}

export type ListingTextProblem = "prohibited_or_unlawful_goods" | "missing_localized_copy" | "unsupported_claim";

export function listingTextProblems(text: {
  titleTj: string; titleRu: string; descriptionTj: string | null; descriptionRu: string | null;
  extra?: readonly (string | null | undefined)[];
}): ListingTextProblem[] {
  const required = [text.titleTj, text.titleRu, text.descriptionTj, text.descriptionRu];
  const all = [...required, ...(text.extra ?? [])];
  return [
    ...(containsAny(all, PROHIBITED_GOODS_PATTERNS) ? ["prohibited_or_unlawful_goods" as const] : []),
    ...(required.some((value) => value === null || value.trim() === "") ? ["missing_localized_copy" as const] : []),
    ...(containsAny(all, UNSUPPORTED_CLAIM_PATTERNS) ? ["unsupported_claim" as const] : []),
  ];
}
