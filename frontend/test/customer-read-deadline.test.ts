import { afterEach, describe, expect, it, vi } from "vitest";
import { withCustomerReadDeadline } from "../src/account/customerRead";

describe("a customer-owned read deadline", () => {
  afterEach(() => vi.useRealTimers());

  it("ends a stalled response, aborts the request and does not retry", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    let requestSignal: AbortSignal | undefined;
    const load = vi.fn((signal: AbortSignal) => {
      requestSignal = signal;
      return new Promise<string>(() => undefined);
    });
    const pending = withCustomerReadDeadline(controller.signal, load);
    const rejection = expect(pending).rejects.toMatchObject({ name: "TimeoutError" });
    await vi.advanceTimersByTimeAsync(5000);
    await rejection;
    expect(load).toHaveBeenCalledTimes(1);
    expect(requestSignal?.aborted).toBe(true);
    expect(controller.signal.aborted).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("cancels on exit before a prior owner can render and ignores late data", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    let release: (value: string) => void = () => undefined;
    const pending = withCustomerReadDeadline(controller.signal, () => new Promise((resolve) => { release = resolve; }));
    await vi.advanceTimersByTimeAsync(0);
    const rejection = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    controller.abort();
    release("late private payload");
    await rejection;
    expect(vi.getTimerCount()).toBe(0);
  });

  it("clears the deadline after a normal read", async () => {
    vi.useFakeTimers();
    const caller = new AbortController();
    await expect(withCustomerReadDeadline(caller.signal, async () => "ok")).resolves.toBe("ok");
    expect(vi.getTimerCount()).toBe(0);
  });
});
