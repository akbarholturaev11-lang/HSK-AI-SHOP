// Step 8.1: Canonical six profile shortcuts for C11.1 (PLAN S04.01f).
// Strictly TJ first, RU second copy. Zero Uzbek characters.
import type { Lang } from "../locales";

export type ProfileShortcutId =
  | "orders"
  | "favorites"
  | "returns"
  | "payments"
  | "support"
  | "addresses";

export interface ProfileShortcutSpec {
  id: ProfileShortcutId;
  path: string;
  requiresAuth: boolean;
  readOnly?: boolean;
  label: Record<Lang, string>;
}

export const PROFILE_SHORTCUTS: readonly ProfileShortcutSpec[] = [
  {
    id: "orders",
    path: "/account/orders",
    requiresAuth: true,
    label: { tj: "Фармоишҳо", ru: "Заказы" },
  },
  {
    id: "favorites",
    path: "/account/favorites",
    requiresAuth: true,
    label: { tj: "Дӯстдоштаҳо", ru: "Избранное" },
  },
  {
    id: "returns",
    path: "/account/returns",
    requiresAuth: true,
    label: { tj: "Бозгаштҳо", ru: "Возвраты" },
  },
  {
    id: "payments",
    path: "/account/payments",
    requiresAuth: true,
    readOnly: true,
    label: { tj: "Пардохтҳо", ru: "Платежи" },
  },
  {
    id: "support",
    path: "/support",
    requiresAuth: false,
    label: { tj: "Дастгирӣ", ru: "Поддержка" },
  },
  {
    id: "addresses",
    path: "/account/addresses",
    requiresAuth: true,
    label: { tj: "Суроғаҳо", ru: "Адреса" },
  },
] as const;

export interface ShortcutNavigationResolution {
  shortcutId: ProfileShortcutId;
  targetPath: string;
  redirectToSignIn: boolean;
  resumePath: string | null;
}

export function resolveShortcutNavigation(
  shortcutId: ProfileShortcutId,
  isAuthenticated: boolean,
): ShortcutNavigationResolution {
  const spec = PROFILE_SHORTCUTS.find((item) => item.id === shortcutId);
  if (!spec) {
    throw new Error(`unknown_shortcut:${shortcutId}`);
  }
  if (spec.requiresAuth && !isAuthenticated) {
    return {
      shortcutId,
      targetPath: `/signin?returnTo=${encodeURIComponent(spec.path)}`,
      redirectToSignIn: true,
      resumePath: spec.path,
    };
  }
  return {
    shortcutId,
    targetPath: spec.path,
    redirectToSignIn: false,
    resumePath: null,
  };
}
