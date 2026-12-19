// Step 7.14: Client-side Web Push subscription strictly on explicit user
// gesture, leaving readiness PENDING until a bound one-use device receipt or
// verified tap confirms delivery (PLAN §3A, S05.03a, ID-07).

export interface PushKeysPayload {
  p256dh: string;
  auth: string;
}

export interface SerializedPushSubscription {
  endpoint: string;
  keys: PushKeysPayload;
}

export interface PushBrowserAdapter {
  requestPermission: () => Promise<"granted" | "denied" | "default">;
  subscribe: (vapidPublicKey: string) => Promise<SerializedPushSubscription>;
}

export type RequestPushSubscriptionResult =
  | {
      ok: true;
      /** Permission + browser subscribe alone ALWAYS stays pending_device_receipt. */
      status: "pending_device_receipt";
      channelReady: false;
      subscription: SerializedPushSubscription;
      errorCode: null;
    }
  | {
      ok: false;
      status: "blocked";
      channelReady: false;
      subscription: null;
      errorCode:
        | "user_gesture_required"
        | "missing_vapid_key"
        | "permission_denied"
        | "permission_dismissed"
        | "subscribe_failed";
    };

/**
 * Requests browser Notification permission and creates a PushSubscription ONLY
 * inside an explicit user gesture. Never marks the channel ready — the server
 * must still confirm a bound one-use device receipt or verified tap.
 */
export async function requestPushSubscriptionOnGesture(input: {
  userGesture: boolean;
  vapidPublicKey: string;
  adapter: PushBrowserAdapter;
}): Promise<RequestPushSubscriptionResult> {
  if (!input.userGesture) {
    return {
      ok: false,
      status: "blocked",
      channelReady: false,
      subscription: null,
      errorCode: "user_gesture_required",
    };
  }

  const key = input.vapidPublicKey.trim();
  if (key.length < 32) {
    return {
      ok: false,
      status: "blocked",
      channelReady: false,
      subscription: null,
      errorCode: "missing_vapid_key",
    };
  }

  const permission = await input.adapter.requestPermission();
  if (permission === "denied") {
    return {
      ok: false,
      status: "blocked",
      channelReady: false,
      subscription: null,
      errorCode: "permission_denied",
    };
  }
  if (permission !== "granted") {
    return {
      ok: false,
      status: "blocked",
      channelReady: false,
      subscription: null,
      errorCode: "permission_dismissed",
    };
  }

  try {
    const subscription = await input.adapter.subscribe(key);
    if (
      !subscription.endpoint.startsWith("https://") ||
      !subscription.keys?.p256dh ||
      !subscription.keys?.auth
    ) {
      return {
        ok: false,
        status: "blocked",
        channelReady: false,
        subscription: null,
        errorCode: "subscribe_failed",
      };
    }

    return {
      ok: true,
      status: "pending_device_receipt",
      channelReady: false,
      subscription,
      errorCode: null,
    };
  } catch {
    return {
      ok: false,
      status: "blocked",
      channelReady: false,
      subscription: null,
      errorCode: "subscribe_failed",
    };
  }
}
