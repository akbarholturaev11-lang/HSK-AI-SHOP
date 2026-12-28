import { afterEach, describe, expect, it, vi } from "vitest";
import { favoriteWriter, removeSavedFavorite } from "../src/account/favorites/favoriteActions";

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

describe("the heart answers at once and the server hears about it afterwards", () => {
  function setup() {
    const calls: { slug: string; saved: boolean; done: (id: string | null) => void; fail: () => void }[] = [];
    const seen: string[] = [];
    const writer = favoriteWriter((slug, saved) => new Promise((resolve, reject) => {
      calls.push({ slug, saved, done: resolve, fail: () => reject(new Error("offline")) });
    }), {
      show: (slug, saved) => seen.push(`show ${slug} ${String(saved)}`),
      confirm: (slug, id) => seen.push(`confirm ${slug} ${String(id)}`),
      fail: (slug) => seen.push(`fail ${slug}`),
    });
    return { writer, calls, seen };
  }
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

  it("shows the choice before the server answers", async () => {
    const { writer, calls, seen } = setup();
    void writer.want("cards", true);
    expect(seen).toEqual(["show cards true"]);
    calls[0]?.done("fav_1"); await tick();
    expect(seen).toEqual(["show cards true", "confirm cards fav_1"]);
    expect(writer.busy("cards")).toBe(false);
  });

  it("sends only the newest choice when the buyer taps again meanwhile", async () => {
    const { writer, calls, seen } = setup();
    void writer.want("cards", true); void writer.want("cards", false); void writer.want("cards", true); void writer.want("cards", false);
    expect(calls.map((c) => c.saved)).toEqual([true]);
    expect(seen.at(-1)).toBe("show cards false");
    calls[0]?.done("fav_1"); await tick();
    expect(calls.map((c) => c.saved)).toEqual([true, false]);
    calls[1]?.done(null); await tick();
    expect(calls).toHaveLength(2);
    expect(writer.busy("cards")).toBe(false);
  });

  it("does not repeat a write that already matches, and keeps products apart", async () => {
    const { writer, calls } = setup();
    void writer.want("cards", true); void writer.want("cards", false); void writer.want("cards", true); void writer.want("pen", true);
    expect(calls.map((c) => c.slug)).toEqual(["cards", "pen"]);
    calls[0]?.done("fav_1"); calls[1]?.done("fav_2"); await tick();
    expect(calls).toHaveLength(2);
  });

  it("says so when the server refuses, once, and never retries by itself", async () => {
    const { writer, calls, seen } = setup();
    void writer.want("cards", true);
    calls[0]?.fail(); await tick();
    expect(seen).toEqual(["show cards true", "fail cards"]);
    expect(calls).toHaveLength(1);
    void writer.want("cards", true);
    expect(calls).toHaveLength(2);
  });
});
