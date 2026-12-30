import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PublicationCard } from "../src/admin/marketing/MarketingMaterialsPanel";
import { SocialChannelManager } from "../src/admin/marketing/SocialChannelManager";
import { destinationsSchema, publicationSchema } from "../src/admin/marketing/read";

describe("4.3 Admin marketing channel manager and publication actions", () => {
  it("renders posting switch state, channel actions, and add-channel trigger without leaking externalAccountRef", () => {
    const parsed = destinationsSchema.parse({
      posting_enabled: true,
      destinations: [
        { id: "dst_1", platform: "instagram", handle: "@hskai.shop", enabled: true, capabilityState: "VERIFIED", revision: 2, externalAccountRef: "acc_secret_ig" },
        { id: "dst_2", platform: "telegram", handle: "@hskaishop", enabled: false, capabilityState: "PAUSED", revision: 3, externalAccountRef: "acc_secret_tg" },
        { id: "dst_3", platform: "telegram", handle: "@old", enabled: false, capabilityState: "REVOKED", revision: 4 },
      ],
    });
    const html = renderToString(
      <SocialChannelManager
        destinations={parsed.destinations}
        postingEnabled={parsed.posting_enabled}
        onChanged={() => undefined}
      />,
    );
    expect(html).toContain("Автоматик Zernio нашри ёқилган");
    expect(html).toContain("@hskai.shop");
    expect(html).toContain("Тўхтатиш");
    expect(html).toContain("Тасдиқлаш ва ёқиш");
    expect(html).toContain("Янги канал қўшиш");
    expect(html).not.toContain("acc_secret_");
  });

  it("renders out-of-stock blocker and continuation actions for HELD/UNKNOWN/QUEUED and hides them for confirmed posts", () => {
    const base = {
      id: "mpub_1",
      channel: "instagram" as const,
      provider: "zernio" as const,
      scheduledFor: null,
      publishedAt: null,
      reconciledAt: null,
      externalPostId: null,
      externalPostUrl: null,
      zernioReceiptRef: null,
    };

    const held = renderToString(
      <PublicationCard
        publication={publicationSchema.parse({ ...base, state: "HELD", blockerCode: "offer_out_of_stock" })}
        locale="tg"
        uzbek
        onUpdated={() => undefined}
      />,
    );
    expect(held).toContain("Товар қолдиғи тугаган");
    expect(held).toContain("Қайта навбатга қўйиш");
    expect(held).toContain("Бекор қилиш");

    const unknown = renderToString(
      <PublicationCard
        publication={publicationSchema.parse({ ...base, id: "mpub_2", state: "UNKNOWN" })}
        locale="tg"
        uzbek
        onUpdated={() => undefined}
      />,
    );
    expect(unknown).toContain("Ташқи нашрни тасдиқлаш");
    expect(unknown).toContain("Бекор қилиш");

    const confirmed = renderToString(
      <PublicationCard
        publication={publicationSchema.parse({
          ...base,
          id: "mpub_3",
          state: "PUBLISHED",
          publishedAt: "2026-12-30T08:00:00Z",
          externalPostId: "ig_post_1",
          externalPostUrl: "https://instagram.com/p/hsk123",
          zernioReceiptRef: "zernio:zpost_1",
        })}
        locale="tg"
        uzbek
        onUpdated={() => undefined}
      />,
    );
    expect(confirmed).toContain("Нашр тасдиқланган");
    expect(confirmed).toContain("https://instagram.com/p/hsk123");
    expect(confirmed).not.toContain("publication-actions-");
    expect(confirmed).not.toContain("zernio:zpost_1");
  });
});
