import { useEffect, useMemo, useRef, useState } from "react";
import type { PublicProductDetailResponse } from "@hsk-ai-shop/shared";
import { withCustomerReadDeadline } from "../../account/customerRead";
import type { Lang } from "../../locales";
import type { ProductDetailClient } from "./api";

export type VariantVerification = "idle" | "checking" | "failed" | "ready";

const COPY = {
  tj: { checking: "Мавҷудият ва нарх санҷида мешаванд…", failed: "Мавҷудият ва нарх тасдиқ нашуданд.", retry: "Аз нав санҷидан" },
  ru: { checking: "Проверяем наличие и цену…", failed: "Не удалось подтвердить наличие и цену.", retry: "Проверить снова" },
} as const;

export const variantVerificationCopy = (lang: Lang) => COPY[lang];
export const variantOfferBlocked = (status: VariantVerification) => status === "checking" || status === "failed";

// Explicit variant changes are not served from the storefront's navigation
// cache. Keep its structural data during the check, never its price/actions.
export function useVariantRevalidation(
  scope: string,
  initial: PublicProductDetailResponse | null,
  client: ProductDetailClient,
) {
  const visit = useMemo(() => ({ scope }), [scope]);
  const active = useRef<{ visit: typeof visit; controller: AbortController } | null>(null);
  const [check, setCheck] = useState<{
    visit: typeof visit; status: Exclude<VariantVerification, "idle">; product: PublicProductDetailResponse;
  }>();
  const current = check?.visit === visit ? check : undefined;
  useEffect(() => () => {
    if (active.current?.visit === visit) {
      active.current.controller.abort();
      active.current = null;
    }
  }, [visit]);

  const clear = () => {
    active.current?.controller.abort();
    active.current = null;
    setCheck(undefined);
  };

  const verify = (product: PublicProductDetailResponse) => {
    active.current?.controller.abort();
    const controller = new AbortController();
    const request = { visit, controller };
    active.current = request;
    setCheck({ visit, status: "checking", product });
    void withCustomerReadDeadline(controller.signal, (signal) =>
      client.fetchProduct(product.slug, "shop", { fresh: true, signal }),
    ).then((fresh) => {
      if (fresh.product_id !== product.product_id || fresh.slug !== product.slug) throw new Error("wrong_product");
      if (active.current !== request) return;
      setCheck({ visit, status: "ready", product: fresh });
    }).catch(() => {
      if (active.current !== request) return;
      setCheck({ visit, status: "failed", product });
    }).finally(() => {
      if (active.current === request) active.current = null;
    });
  };

  return { product: current?.product ?? initial, status: current?.status ?? "idle", verify, clear } as const;
}
