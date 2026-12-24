import { expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { AccountChannelDetails, AccountSettingsDetails, readSettingsPreview, settingsChannelLabel, ShopSettingsSnapshot } from "../src/account/shop-customer/settingsPreview";

const noop = () => undefined;
const data = { preferences: { source: "saved" as const, revision: 2, locale: "ru" as const, promotional_notifications_enabled: true, order_notifications_enabled:false },
  destination:{status:"verified_destination" as const,channel:"web" as const,verified_at:"2030-01-01T00:00:00.000Z"} };

it("labels verified browser destination but never claims the current device or guaranteed delivery", () => {
  const state = {kind:"ready" as const,data};
  expect(settingsChannelLabel("ru",state)).toBe("Браузер · Устройство подтверждено");
  const html=renderToString(<AccountChannelDetails lang="ru" state={state} retry={noop} />);
  expect(html).toContain("не подтверждает разрешение на этом устройстве");
  expect(html).toContain("Сохранённые настройки");
  expect(html).toContain("Выключено");
});
it("keeps disabled provider/logout-all claims and separates loading, errors and unavailable from off", () => {
  expect(renderToString(<AccountSettingsDetails lang="tj" enabled busy={false} logout={noop} />)).toMatch(/<button type="button" class[^>]*>Аз ҳамаи дастгоҳҳо баромадан/);
  expect(renderToString(<AccountSettingsDetails lang="tj" enabled={false} busy={false} logout={noop} />)).toMatch(/disabled=""[^>]*>Аз ҳамаи дастгоҳҳо баромадан/);
  expect(settingsChannelLabel("tj",{kind:"unavailable"})).toBe("Номаълум");
  expect(renderToString(<ShopSettingsSnapshot lang="tj" state={{kind:"loading"}} retry={noop} />)).toContain("бор мешавад");
  expect(renderToString(<ShopSettingsSnapshot lang="tj" state={{kind:"error"}} retry={noop} />)).toContain("Боз кӯшиш кунед");
});
it("reads only the own no-store settings API and rejects extra exposed destination fields", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(data))
    .mockResolvedValueOnce(Response.json({...data,destination:{...data.destination,destination_id:"DO-NOT-ACCEPT"}}));
  const abort = new AbortController();
  expect(await readSettingsPreview(abort.signal,request)).toEqual({kind:"ready",data});
  expect(request.mock.calls[0]?.[0]).toBe("/api/v1/customer/settings");
  expect(request.mock.calls[0]?.[1]).toMatchObject({cache:"no-store",credentials:"same-origin"});
  await expect(readSettingsPreview(abort.signal,request)).rejects.toThrow();
});
