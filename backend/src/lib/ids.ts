// Shared cryptographic ID & token generation helpers used across backend
// domain modules (eliminates 20+ duplicate crypto.getRandomValues loops).

export function randomHex(byteLength = 12): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function prefixedHexId<P extends string>(prefix: P, byteLength = 12): `${P}_${string}` {
  return `${prefix}_${randomHex(byteLength)}`;
}

export function randomBase64Url(byteLength = 16): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function prefixedBase64UrlId<P extends string>(
  prefix: P,
  byteLength = 16,
): `${P}_${string}` {
  return `${prefix}_${randomBase64Url(byteLength)}`;
}
