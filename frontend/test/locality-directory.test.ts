import { expect, it, vi } from "vitest";
import { matchesLocality, readLocalityDirectory } from "../src/account/address-book/localityDirectory";

const location = {
  id: "loc_khujand",
  label_tj: "Хуҷанд", label_ru: "Худжанд", region_tj: "Суғд", region_ru: "Согдийская область",
};

it("matches either script or region and distinguishes the same name in a different region", () => {
  expect(matchesLocality(location, "  ХуҶаНд ")).toBe(true);
  expect(matchesLocality(location, "хуДЖанд СОГДИЙСКАЯ")).toBe(true);
  expect(matchesLocality(location, "Хуҷанд Хатлон")).toBe(false);
  expect(matchesLocality(location, "khujand")).toBe(true);
  expect(matchesLocality(location, "Хуҷанд Суғд")).toBe(true);
});

it("reads the authenticated active locality list without importing shipping rates", async () => {
  const result = { localities: [location], has_more: false };
  const fetcher = vi.fn<typeof fetch>(async () => Response.json(result));
  expect(await readLocalityDirectory(new AbortController().signal, fetcher)).toEqual(result);
  expect(fetcher).toHaveBeenCalledWith("/api/v1/customer/addresses/localities",
    expect.objectContaining({ credentials: "same-origin", cache: "no-store" }));
  fetcher.mockResolvedValueOnce(Response.json({ localities: [{ ...location, cost_tjs: 234 }], has_more: false }));
  await expect(readLocalityDirectory(new AbortController().signal, fetcher)).rejects.toThrow();
});
