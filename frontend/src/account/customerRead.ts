// Bound both response headers and body reads without turning route
// cancellation into an error or allowing a former account result to render.
export function withCustomerReadDeadline<T>(
  caller: AbortSignal,
  read: (signal: AbortSignal) => Promise<T>,
  timeoutMs = 5000,
): Promise<T> {
  const controller = new AbortController();
  if (caller.aborted) return Promise.reject(caller.reason);
  return new Promise((resolve, reject) => {
    const clean = () => {
      clearTimeout(timer);
      caller.removeEventListener("abort", cancel);
    };
    const stop = (reason: unknown) => {
      clean();
      controller.abort(reason);
      reject(reason);
    };
    const cancel = () => stop(caller.reason);
    const timer = setTimeout(() => stop(new DOMException("The request timed out", "TimeoutError")), timeoutMs);
    caller.addEventListener("abort", cancel, { once: true });
    void Promise.resolve().then(() => {
      if (controller.signal.aborted) throw controller.signal.reason;
      return read(controller.signal);
    }).then((result) => { clean(); resolve(result); }, (error: unknown) => { clean(); reject(error); });
  });
}
