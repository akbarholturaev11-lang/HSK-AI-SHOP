// Step 7.14: Client-side user-gesture Web Push subscription tests.
import { describe, expect, it, vi } from "vitest";
import { requestPushSubscriptionOnGesture } from "../src/pwa";

const VAPID_KEY = "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U";

describe("7.14 client Web Push subscription", () => {
  it("blocks push permission request outside an explicit user gesture", async () => {
    const requestPermission = vi.fn().mockResolvedValue("granted");
    const subscribe = vi.fn();

    const res = await requestPushSubscriptionOnGesture({
      userGesture: false,
      vapidPublicKey: VAPID_KEY,
      adapter: { requestPermission, subscribe },
    });

    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe("user_gesture_required");
    expect(res.channelReady).toBe(false);
    expect(requestPermission).not.toHaveBeenCalled();
    expect(subscribe).not.toHaveBeenCalled();
  });

  it("keeps channelReady false (pending_device_receipt) even after permission granted and subscribe succeed", async () => {
    const requestPermission = vi.fn().mockResolvedValue("granted");
    const subscribe = vi.fn().mockResolvedValue({
      endpoint: "https://device.push.example.test/send/test-sub-1",
      keys: { p256dh: VAPID_KEY, auth: "tBHItJI5svbpez7KI4CCXg" },
    });

    const res = await requestPushSubscriptionOnGesture({
      userGesture: true,
      vapidPublicKey: VAPID_KEY,
      adapter: { requestPermission, subscribe },
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.status).toBe("pending_device_receipt");
    expect(res.channelReady).toBe(false);
  });

  it("surfaces permission_denied cleanly without calling subscribe", async () => {
    const requestPermission = vi.fn().mockResolvedValue("denied");
    const subscribe = vi.fn();

    const res = await requestPushSubscriptionOnGesture({
      userGesture: true,
      vapidPublicKey: VAPID_KEY,
      adapter: { requestPermission, subscribe },
    });

    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe("permission_denied");
    expect(subscribe).not.toHaveBeenCalled();
  });
});
