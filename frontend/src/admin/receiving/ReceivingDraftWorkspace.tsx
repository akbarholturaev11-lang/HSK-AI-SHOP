import { useState } from "react";
import { z } from "zod";
import { ApiError, OWNER_SESSION_INVALID_EVENT, type AccessClient } from "../access/api";
import { OwnerReadMessage, useOwnerRead } from "../OwnerReadSections";
import { A065ReceivingMethods, type ReceivingFormDraft } from "./A065ReceivingMethods";
import { ReceivingMethodControls } from "./ReceivingMethodControls";

const schema = z.object({ methods: z.array(z.object({
  id: z.string(), bank_name: z.string(), account_or_card: z.string(), active: z.boolean(), verified: z.boolean(),
  version: z.number().int().positive(), revision: z.number().int().positive(),
})).max(20), more: z.boolean() });

export function ReceivingDraftWorkspace({ client }: { client: AccessClient }) {
  const state = useOwnerRead("/api/v1/owner/receiving-methods", schema, 8_000);
  const [edited, setEdited] = useState(false);
  async function create(draft: ReceivingFormDraft) {
    try {
      await client.saveReceivingDraft({
        bank_name: draft.bankName, recipient_name: draft.recipientName, account_or_card: draft.accountOrCard,
      });
      setEdited(true);
      state.retry();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
      throw error;
    }
  }
  return <section className="mx-auto max-w-[720px] rounded-2xl bg-paper-raised p-6" data-testid="owner-receiving-draft">
    {edited && <p role="status" className="mb-3">Қоралама сақланди. Тўлов очилмади.</p>}
    {state.status !== "ready" ? <OwnerReadMessage state={state} lang="tj" rows={2} uzbek /> :
      <A065ReceivingMethods lang="uz" draftOnly methods={state.data.methods.map((item) => ({ ...item, recipient_name: "", qr_evidence_ref: null }))}
        onCreate={create} rowControls={(method) => <ReceivingMethodControls key={`${method.id}:${method.revision}`} method={method} client={client} changed={state.retry} />} />}
  </section>;
}
