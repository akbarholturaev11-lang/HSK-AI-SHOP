// Recognize explicit currency in the existing text only. A single exact
// positive TJS claim can be compared to one bound offer. Do not infer a price
// from a range, different currency, ambiguous formatting or media.
type TextPrice = { kind: "none" } | { kind: "unverified" } | { kind: "fixed"; minor: number };

const CURRENCY = /(?<![\p{L}_])(?:TJS|сомон[иӣ]|USD|RUB|CNY|EUR|UZS)(?![\p{L}_])|[$€₽¥]/giu;
const TJS = /^(?:TJS|сомон[иӣ])$/iu;
const AMOUNT = /^(\d{1,7})(?:[.,](\d{1,2}))?$/u;
const QUALIFIER = /(?:^|[^\p{L}])(?:аз|то|от|до|from|up\s+to)\s*$/iu;
const BAD_PREFIX = /[\p{L}\p{N}.,+\p{Pd}−/]$/u;
const GROUP_OR_RANGE_PREFIX = /\d\s+$|\d\s*[\p{Pd}−+]\s+$|(?:^|\s)[−+-]\s+$/u;
const RANGE_SUFFIX = /^\s*[\p{Pd}−/+]\s*\d/u;

export function advertisedTextPrice(headline: string, body: string): TextPrice {
  let price: number | null = null;
  for (const text of [headline, body]) {
    for (const mark of text.matchAll(CURRENCY)) {
      const at = mark.index;
      if (!TJS.test(mark[0])) return { kind: "unverified" };
      const before = text.slice(0, at);
      const after = text.slice(at + mark[0].length);
      const left = /(\d+(?:[.,]\d+)?)[\p{Zs}\t]*$/u.exec(before);
      const right = /^[\p{Zs}\t]*(\d+(?:[.,]\d+)?)/u.exec(after);
      if (!!left === !!right) return { kind: "unverified" };
      const prefix = left ? before.slice(0, left.index) : before;
      const suffix = right ? after.slice(right[0].length) : after;
      if (
        (left && (BAD_PREFIX.test(prefix) || GROUP_OR_RANGE_PREFIX.test(prefix))) ||
        QUALIFIER.test(prefix) || RANGE_SUFFIX.test(suffix) ||
        (right && /^(?:[\p{L}\p{N}]|[.,]\d|\s+\d)/u.test(suffix))
      ) return { kind: "unverified" };
      const value = AMOUNT.exec(left?.[1] ?? right?.[1] ?? "");
      if (!value) return { kind: "unverified" };
      const minor = Number(value[1]) * 100 + Number((value[2] ?? "").padEnd(2, "0"));
      if (minor <= 0 || (price !== null && price !== minor)) return { kind: "unverified" };
      price = minor;
    }
  }
  return price === null ? { kind: "none" } : { kind: "fixed", minor: price };
}
