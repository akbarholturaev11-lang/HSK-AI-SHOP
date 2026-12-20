import { afterEach, describe, expect, it, vi } from "vitest";
import { removeSavedFavorite } from "../src/account/favorites/favoriteActions";

describe("remove an owned saved favorite", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("uses the saved reference and one same-origin explicit DELETE (including already removed)", async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ removed: false }));
    vi.stubGlobal("fetch", request);
    await removeSavedFavorite("fav_saved_product", new AbortController().signal);
    expect(request).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledWith("/api/v1/customer/favorites/fav_saved_product",
      expect.objectContaining({ method: "DELETE", credentials: "same-origin", cache: "no-store" }));
  });

  it("keeps an unconfirmed result an error and never retries the write", async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ result: "not an acknowledgement" }));
    vi.stubGlobal("fetch", request);
    await expect(removeSavedFavorite("fav_saved_product", new AbortController().signal)).rejects.toThrow();
    expect(request).toHaveBeenCalledOnce();
  });
});
