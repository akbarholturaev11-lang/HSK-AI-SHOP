// Step 8.3: Frontend tests for C14.4 Notification Inbox (All/Orders/Offers,
// mark-all-read, unread bell count, missing-target recovery, TJ + RU, zero Uzbek).
import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { C144Inbox } from "../src/inbox";

const UZBEK_ONLY_CHARS = /[ўЎʻʼ]/;

describe("8.3 C14.4 Notification Inbox UI", () => {
  it("renders All/Orders/Offers tabs, unread bell badge, mark-all-read, items, and recommendations in TJ and RU", () => {
    const items = [
      {
        id: "inb_001",
        category: "orders" as const,
        title: "Нархи фармоиши шумо тайёр аст",
        body: "Пешниҳоди тасдиқшуда омода шуд.",
        targetRoute: "/checkout/qt_1001",
        unread: true,
        createdAt: "2026-12-19T10:00:00Z",
      },
      {
        id: "inb_002",
        category: "offers" as const,
        title: "Пешниҳоди нав дастрас шуд",
        body: "Китоби HSK 2 ҳоло дастрас аст.",
        targetRoute: "/products/prod_hsk2",
        unread: false,
        createdAt: "2026-12-19T09:00:00Z",
      },
    ];

    const htmlTj = renderToString(
      <C144Inbox
        locale="tj"
        activeFilter="all"
        unreadCount={1}
        items={items}
        recoveryNotice="Саҳифаи пешина ёфт нашуд; ба рӯйхати фармоишҳо равона карда шуд."
      />,
    );

    expect(htmlTj).toContain('data-c144-inbox="true"');
    expect(htmlTj).toContain('data-c144-unread-count="1"');
    expect(htmlTj).toContain('data-c144-bell-badge="1"');
    expect(htmlTj).toContain('data-c144-action="mark-all-read"');
    expect(htmlTj).toContain('data-c144-tab="all"');
    expect(htmlTj).toContain('data-c144-tab="orders"');
    expect(htmlTj).toContain('data-c144-tab="offers"');
    expect(htmlTj).toContain('data-c144-item="inb_001"');
    expect(htmlTj).toContain('data-c144-unread="true"');
    expect(htmlTj).toContain('data-c144-recovery="true"');
    expect(htmlTj).toContain('data-c144-recommendations="true"');
    expect(UZBEK_ONLY_CHARS.test(htmlTj)).toBe(false);

    const htmlRu = renderToString(
      <C144Inbox
        locale="ru"
        activeFilter="orders"
        unreadCount={0}
        items={[]}
      />,
    );
    expect(htmlRu).toContain("Входящие");
    expect(htmlRu).toContain("Отметить все прочитанными");
    expect(htmlRu).toContain('data-c144-empty="filtered"');
    expect(UZBEK_ONLY_CHARS.test(htmlRu)).toBe(false);
  });
});
