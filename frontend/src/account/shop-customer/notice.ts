/** Why the last sign-in came back without a session. Set by the callback only. */
export type SignInNotice = "failed" | "documents" | "switch";
export const signInNotice = (value: string | null): SignInNotice | undefined =>
  value === "failed" || value === "documents" || value === "switch" ? value : undefined;
