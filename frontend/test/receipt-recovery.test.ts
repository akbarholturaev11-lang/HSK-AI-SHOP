import { afterEach, describe, expect, it, vi } from "vitest";
import { classifyReceiptRead, readPrepareCheckpoint, readReceiptCheckpoint, savePrepareCheckpoint, saveReceiptCheckpoint, type ReceiptCheckpoint } from "../src/payments/receiptRecovery";

describe("C07 interrupted receipt recovery", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("never authorizes retry from a blind/error read or one already under review", () => {
    expect(classifyReceiptRead({ state:"unavailable" })).toBe("unknown");
    expect(classifyReceiptRead({ state:"unavailable", can_submit_receipt:false })).toBe("unknown");
    expect(classifyReceiptRead({ state:"ready" })).toBe("unknown");
    expect(classifyReceiptRead({ state:"review", can_submit_receipt:true })).toBe("recorded");
    expect(classifyReceiptRead({ state:"verified", can_submit_receipt:false })).toBe("recorded");
    expect(classifyReceiptRead({ state:"refunded", can_submit_receipt:false })).toBe("recorded");
    expect(classifyReceiptRead({ state:"payable", can_submit_receipt:true })).toBe("retry_same");
    expect(classifyReceiptRead({ state:"unavailable", can_submit_receipt:true })).toBe("retry_same");
  });

  it("retains only order-scoped opaque retry keys in the same history entry and discards them when known", () => {
    let state:unknown = { scroll: 19 };
    vi.stubGlobal("window", { history: { get state(){return state;}, replaceState(value:unknown){state=value;} } });
    const pending:ReceiptCheckpoint = { mode:"pending", uploadKey:crypto.randomUUID(), attachKey:crypto.randomUUID() };
    saveReceiptCheckpoint("SHOP-FIXTURE-ONE", pending);
    expect(state).toEqual({ scroll:19, shopReceiptRecovery:{ orderRef:"SHOP-FIXTURE-ONE", attempt:pending } });
    expect(readReceiptCheckpoint("SHOP-FIXTURE-ONE")).toEqual(pending);
    expect(readReceiptCheckpoint("SHOP-FIXTURE-TWO")).toBe(null);
    saveReceiptCheckpoint("SHOP-FIXTURE-ONE", { mode:"recorded" });
    expect(readReceiptCheckpoint("SHOP-FIXTURE-ONE")).toEqual({ mode:"recorded" });
    expect(JSON.stringify(state)).not.toContain(pending.uploadKey);
    expect(JSON.stringify(state)).not.toContain(pending.attachKey);
  });

  it("does not mistake the original receipt for recording an interrupted second attachment", () => {
    const review = { state:"review", can_submit_receipt:true } as const;
    expect(classifyReceiptRead(review,true)).toBe("unknown");
    expect(classifyReceiptRead({...review,receipt_operation_recorded:false},true)).toBe("retry_same");
    expect(classifyReceiptRead({...review,receipt_operation_recorded:false,can_submit_receipt:false},true)).toBe("unknown");
    expect(classifyReceiptRead({...review,receipt_operation_recorded:true},true)).toBe("recorded");
    expect(classifyReceiptRead({state:"payable",can_submit_receipt:true},true)).toBe("unknown");
  });

  it("keeps a separate, opaque preparation ID across reload without overwriting the receipt marker", () => {
    let state:unknown={ scroll:23 };
    vi.stubGlobal("window", { history:{get state(){return state;},replaceState(value:unknown){state=value;}} });
    const id=crypto.randomUUID();
    saveReceiptCheckpoint("SHOP-FIXTURE-ONE",{mode:"recorded"});
    savePrepareCheckpoint("SHOP-FIXTURE-ONE",id);
    expect(readPrepareCheckpoint("SHOP-FIXTURE-ONE")).toBe(id);
    expect(readPrepareCheckpoint("SHOP-FIXTURE-TWO")).toBe(null);
    savePrepareCheckpoint("SHOP-FIXTURE-ONE",null);
    expect(readPrepareCheckpoint("SHOP-FIXTURE-ONE")).toBe(null);
    expect(readReceiptCheckpoint("SHOP-FIXTURE-ONE")).toEqual({mode:"recorded"});
    expect(state).toEqual({scroll:23,shopReceiptRecovery:{orderRef:"SHOP-FIXTURE-ONE",attempt:{mode:"recorded"}}});
  });
});
