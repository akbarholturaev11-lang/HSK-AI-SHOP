/**
 * The first answer travels inside the page (backend/src/seo/html.ts), so the
 * first screen does not wait for a second trip to the server. It is used once,
 * for exactly the address it was made for; every later read asks the server.
 */
export function takeFirstData(url: string): unknown {
  if (typeof document === "undefined") return undefined;
  const node = document.getElementById("shop-first-data");
  if (node === null || node.dataset["url"] !== url) return undefined;
  node.remove();
  try {
    return JSON.parse(node.textContent ?? "") as unknown;
  } catch {
    return undefined;
  }
}
