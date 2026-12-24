// Step 7.8: C11.2 shared account entry sheet, Instagram external Google handoff,
// and draft restoration tests.
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  C11EntrySheet,
  areRequiredDocsChecked,
  buildSafeInstagramExternalUrl,
  chooseC11Provider,
  createC11EntryState,
  restoreAllowedDraftAfterAuth,
  setC11PrivacyChecked,
  setC11TermsChecked,
} from "../src/account/entry";
import { createInitialSessionState } from "../src/ui";

const SHOP_ORIGIN = "https://shop.hskai.example";
const DOCS_BOTH_MISSING = {
  termsVersion: "2026-12-17",
  privacyVersion: "2026-12-17",
  missingTerms: true,
  missingPrivacy: true,
};

describe("7.8 C11.2 entry sheet modes and copy", () => {
  it("shows Google and Telegram once with two initially unchecked checkboxes in TJ and RU (zero Uzbek chars)", () => {
    const state = createC11EntryState({
      knownOwner: false,
      isInstagramWebView: false,
      docs: DOCS_BOTH_MISSING,
      returnPath: "/p/hsk-writing-set",
    });

    expect(state.mode).toBe("full_provider_and_docs");
    expect(state.termsChecked).toBe(false);
    expect(state.privacyChecked).toBe(false);
    expect(areRequiredDocsChecked(state)).toBe(false);

    // Selecting provider before checking both checkboxes blocks with acknowledgements_required.
    const blocked = chooseC11Provider(state, "google");
    expect(blocked.blockedReason).toBe("acknowledgements_required");

    const tjHtml = renderToString(
      <C11EntrySheet locale="tj" state={state} shopOrigin={SHOP_ORIGIN} />,
    );
    const ruHtml = renderToString(
      <C11EntrySheet locale="ru" state={state} shopOrigin={SHOP_ORIGIN} />,
    );
    const words = (html: string) => html.replace(/<[^>]*>/g, "");
    // The refused press names what is missing, next to the two empty boxes.
    const refused = renderToString(<C11EntrySheet locale="tj" state={blocked} shopOrigin={SHOP_ORIGIN} />);
    expect(refused).toContain("Аввал ҳар ду бандро қайд кунед.");
    expect(refused.match(/aria-invalid="true"/g)).toHaveLength(2);
    expect(tjHtml).not.toContain("aria-invalid");

    expect(tjHtml).toContain("Бо Google");
    expect(tjHtml).toContain("Бо Telegram");
    expect(words(tjHtml)).toContain("Шартҳои истифодаро қабул мекунам.");
    expect(words(tjHtml)).toContain("Бо сиёсати махфият шинос шудам.");
    expect(tjHtml).not.toContain('checked=""');
    expect(tjHtml).not.toMatch(/[ўЎʻʼ]/);

    expect(ruHtml).toContain("Продолжить с Google");
    expect(ruHtml).toContain("Продолжить с Telegram");
    expect(words(ruHtml)).toContain("Принимаю условия использования.");
    expect(words(ruHtml)).toContain("С политикой конфиденциальности ознакомлен(а).");
    expect(ruHtml).not.toMatch(/[ўЎʻʼ]/);
  });

  it("skips provider choice for an existing verified HSK AI session and requests only missing documents", () => {
    const docsOnly = createC11EntryState({
      knownOwner: true,
      isInstagramWebView: false,
      docs: {
        termsVersion: "2026-12-17",
        privacyVersion: "2027-01-01",
        missingTerms: false,
        missingPrivacy: true,
      },
    });

    expect(docsOnly.mode).toBe("docs_only_known_owner");
    const html = renderToString(
      <C11EntrySheet locale="tj" state={docsOnly} shopOrigin={SHOP_ORIGIN} />,
    );
    // Provider buttons must NOT appear for an already verified HSK AI owner.
    expect(html).not.toContain("data-c11-provider");
    expect(html).not.toContain("Бо Google");
    expect(html).not.toContain("Бо Telegram");
    // Only the missing Privacy checkbox is shown.
    expect(html).not.toContain('name="c11_terms"');
    expect(html).toContain('name="c11_privacy"');

    // When a known owner already accepted current documents, C11.2 skips completely.
    const ready = createC11EntryState({
      knownOwner: true,
      isInstagramWebView: false,
      docs: {
        termsVersion: "2026-12-17",
        privacyVersion: "2026-12-17",
        missingTerms: false,
        missingPrivacy: false,
      },
    });
    expect(ready.mode).toBe("resume_ready");
    expect(
      renderToString(<C11EntrySheet locale="tj" state={ready} shopOrigin={SHOP_ORIGIN} />),
    ).toBe("");
  });

  it("routes Instagram WebView Google sign-in to external browser carrying ONLY safe public product state", () => {
    const start = createC11EntryState({
      knownOwner: false,
      isInstagramWebView: true,
      docs: DOCS_BOTH_MISSING,
      publicSelection: {
        productSlug: "hsk-writing-set",
        skuId: "sku_blue_a4",
        quantity: 2,
      },
    });

    const igState = chooseC11Provider(start, "google");
    expect(igState.mode).toBe("instagram_open_in_browser");

    const url = buildSafeInstagramExternalUrl(SHOP_ORIGIN, igState.publicSelection);
    expect(url).toBe("https://shop.hskai.example/p/hsk-writing-set?sku=sku_blue_a4&qty=2");

    const html = renderToString(
      <C11EntrySheet locale="ru" state={igState} shopOrigin={SHOP_ORIGIN} />,
    );
    expect(html).toContain('data-c11-sheet="instagram_open_in_browser"');
    expect(html).toContain("Выбранный товар сохранится.");
    expect(html).toContain("https://shop.hskai.example/p/hsk-writing-set?sku=sku_blue_a4&amp;qty=2");
  });

  it("restores allowed draft without order auto-submit, blocks altered callback or missing terms, and clears prior private state on owner change", () => {
    let session = createInitialSessionState("cust_old_1");
    session = {
      ...session,
      publicDraft: {
        query: "HSK 4 прописи",
        quantity: 2,
        notes: "Синий цвет",
        sourceUrl: "",
        updatedAt: 1000,
      },
    };

    // Altered callback blocks private action.
    const altered = restoreAllowedDraftAfterAuth({
      session,
      callbackReturnPath: "https://evil.example/steal",
      expectedReturnPath: "/p/hsk-writing-set",
      verifiedOwnerId: "cust_old_1",
      acknowledgementsAccepted: true,
    });
    expect(altered.allowed).toBe(false);
    expect(altered.reason).toBe("altered_callback");
    expect(altered.autoSubmitted).toBe(false);

    // Missing terms blocks private action.
    const missingTerms = restoreAllowedDraftAfterAuth({
      session,
      callbackReturnPath: "/p/hsk-writing-set",
      expectedReturnPath: "/p/hsk-writing-set",
      verifiedOwnerId: "cust_old_1",
      acknowledgementsAccepted: false,
    });
    expect(missingTerms.allowed).toBe(false);
    expect(missingTerms.reason).toBe("acknowledgements_required");
    expect(missingTerms.autoSubmitted).toBe(false);

    // Same verified owner with current terms restores draft for review — NEVER auto-submits.
    const ok = restoreAllowedDraftAfterAuth({
      session,
      callbackReturnPath: "/p/hsk-writing-set",
      expectedReturnPath: "/p/hsk-writing-set",
      verifiedOwnerId: "cust_old_1",
      acknowledgementsAccepted: true,
    });
    expect(ok.allowed).toBe(true);
    expect(ok.restoredDraft?.query).toBe("HSK 4 прописи");
    expect(ok.autoSubmitted).toBe(false);
    expect(ok.requiresExplicitSubmit).toBe(true);
    expect(ok.clearedPreviousPrivateState).toBe(false);

    // Different verified owner clears prior private draft/state.
    const switched = restoreAllowedDraftAfterAuth({
      session,
      callbackReturnPath: "/p/hsk-writing-set",
      expectedReturnPath: "/p/hsk-writing-set",
      verifiedOwnerId: "cust_new_2",
      acknowledgementsAccepted: true,
    });
    expect(switched.allowed).toBe(true);
    expect(switched.restoredDraft).toBeNull();
    expect(switched.clearedPreviousPrivateState).toBe(true);
    expect(switched.autoSubmitted).toBe(false);

    // Checking both controls unlocks provider selection.
    let s = createC11EntryState({
      knownOwner: false,
      isInstagramWebView: false,
      docs: DOCS_BOTH_MISSING,
    });
    s = setC11TermsChecked(s, true);
    s = setC11PrivacyChecked(s, true);
    expect(areRequiredDocsChecked(s)).toBe(true);
    expect(chooseC11Provider(s, "telegram").blockedReason).toBeNull();
  });
});
