// No test asks a real bank for its rate: a suite must give the same answer on
// any day and without the internet. bank-rates.test.ts brings its own pages.
const real = globalThis.fetch;
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const url = input instanceof Request ? input.url : String(input);
  return /^https:\/\/(alif|dc|nbt)\.tj\//.test(url) ? Promise.reject(new Error("no bank in tests")) : real(input, init);
}) as typeof fetch;
