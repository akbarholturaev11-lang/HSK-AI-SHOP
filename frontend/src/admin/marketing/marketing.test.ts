import { describe, expect, it } from "vitest";
import { getMarketingCopy, MARKETING_COPY } from "./i18n";

describe("16.2 Frontend A07.3 bilingual marketing copy (TJ primary, RU secondary)", () => {
  it("provides complete TJ and RU copy with zero Uzbek leakage", () => {
    const tg = getMarketingCopy("tg");
    const ru = getMarketingCopy("ru");

    expect(Object.keys(tg).sort()).toEqual(Object.keys(ru).sort());
    expect(Object.keys(tg.blockerLabels).sort()).toEqual(Object.keys(ru.blockerLabels).sort());

    const flat = [
      ...Object.values(MARKETING_COPY.tg).filter((v): v is string => typeof v === "string"),
      ...Object.values(MARKETING_COPY.ru).filter((v): v is string => typeof v === "string"),
      ...Object.values(MARKETING_COPY.tg.blockerLabels),
      ...Object.values(MARKETING_COPY.ru.blockerLabels),
    ].join(" ");
    expect(flat).not.toMatch(/Buyurtma|Mahsulot|Sotib oling|Rahmat|Obuna/);
  });
});

import { publicationSchema, materialSchema, materialViewGroup, destinationsSchema } from "./read";

it("requires canonical published state and both receipt anchors; keeps only a verification flag", () => {
  const row = { id: "pub-1", channel: "instagram", provider: "zernio", state: "PUBLISHED", scheduledFor: null, publishedAt: "2026-01-01T00:00:00Z", reconciledAt: null, externalPostId: "private-id", zernioReceiptRef: "private-receipt" };
  const parsed = publicationSchema.parse(row);
  expect(parsed.confirmed).toBe(true);
  expect(parsed).not.toHaveProperty("externalPostId");
  expect(parsed).not.toHaveProperty("zernioReceiptRef");
  expect(publicationSchema.parse({ ...row, state: "QUEUED" }).confirmed).toBe(false);
  expect(publicationSchema.parse({ ...row, state: "UNKNOWN" }).confirmed).toBe(false);
  expect(publicationSchema.parse({ ...row, externalPostId: null }).confirmed).toBe(false);
  expect(publicationSchema.parse({ ...row, zernioReceiptRef: " " }).confirmed).toBe(false);
  expect(publicationSchema.parse({ ...row, publishedAt: null }).confirmed).toBe(false);
});

it("groups material states without claiming channel success, and drops external account IDs", () => {
  const material = {id:"material-1", version:1, locale:"tg", headline:"Title",bodyCopy:"Text",isVoluntaryShare:false,blockerCode:null};
  expect(["DRAFT","READY","PUBLISHED","BLOCKED","ARCHIVED"].map(state => materialViewGroup(materialSchema.parse({...material,state})))).toEqual([0,1,2,3,4]);
  const d = destinationsSchema.parse({destinations:[{id:"one",platform:"telegram",handle:"channel",enabled:true,capabilityState:"VERIFIED",externalAccountRef:"private"}]});
  expect(d.destinations[0]).not.toHaveProperty("externalAccountRef");
});
