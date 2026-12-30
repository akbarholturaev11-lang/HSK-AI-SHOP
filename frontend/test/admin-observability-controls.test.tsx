// Steps 16.5 / 16.7 / 16.8: Admin Uzbek Cyrillic controls for experiments,
// abandonment research/insights, Telegram alert channel, and quota checks.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MarketingExperimentsView } from "../src/admin/marketing/MarketingExperimentsPanel";
import { CustomerInsightsView } from "../src/admin/demand/CustomerInsightsPanel";
import {
  OwnerTelegramChannelView,
  RecordQuotaCheckControl,
} from "../src/admin/alerts/AlertChannelAndQuotaPanel";

describe("Steps 16.5 / 16.7 / 16.8 — Admin observability & growth controls UI", () => {
  it("renders marketing experiments without auto-spend", () => {
    const html = renderToStaticMarkup(
      <MarketingExperimentsView
        experiments={[
          {
            id: "exp_1",
            experiment_kind: "approved_copy_revision",
            material_id: "mat_123456",
            baseline_revision: 1,
            variant_revision: 2,
            hypothesis: "Аниқроқ сарлавҳа кликларни оширади",
            baseline_start: "2026-12-01T00:00:00.000Z",
            baseline_end: "2026-12-10T00:00:00.000Z",
            variant_start: "2026-12-11T00:00:00.000Z",
            variant_end: "2026-12-20T00:00:00.000Z",
            bounded_cost_tjs_minor: 0,
            outcome_status: "unknown_insufficient_evidence",
            limitations_note: "Кўришлар сони кам",
            next_adjustment: "Даврни узайтириш",
            evaluated_at: "2026-12-21T00:00:00.000Z",
          },
        ]}
        onEvaluated={() => undefined}
      />,
    );
    expect(html).toContain("Тажрибани баҳолаш");
    expect(html).toContain("Автоматик реклама харажати йўқ");
    expect(html).toContain("Далил етарли эмас");
    expect(html).toContain("Даврни узайтириш");
  });

  it("renders abandonment feedback switch (OFF default) and S12.03c customer insights", () => {
    const html = renderToStaticMarkup(
      <CustomerInsightsView
        config={{
          enabled: false,
          quietStartHourLocal: 22,
          quietEndHourLocal: 9,
          timezone: "Asia/Dushanbe",
        }}
        insights={[
          {
            id: "cni_1",
            evidence_kind: "voluntary_motivation",
            topic: "Етказиш муддати",
            summary: "Мижозлар 20–30 кун муддатни аниқроқ кўрмоқчи.",
            sample_size: 4,
            is_small_sample: 1,
            contradictory_signals: 0,
            limitations_note: "Кичик намуна",
            proposed_action: "Карточкада муддатни аниқ кўрсатиш",
            created_at: "2026-12-29T10:00:00.000Z",
          },
        ]}
        onChanged={() => undefined}
      />,
    );
    expect(html).toContain("Сўровномани ёқиш");
    expect(html).toContain("Ўчиқ");
    expect(html).toContain("Янги хулоса қўшиш");
    expect(html).toContain("Ихтиёрий сабаб · n=4");
    expect(html).toContain("Автоматик ўзгариш қилинмайди");
  });

  it("renders Telegram-only owner alert channel settings and manual quota check trigger", () => {
    const tgHtml = renderToStaticMarkup(
      <OwnerTelegramChannelView
        channel={{
          id: "oac_1",
          chat_hint: "***9012",
          verified: true,
          quiet_start_hour_local: 22,
          quiet_end_hour_local: 9,
          timezone: "Asia/Dushanbe",
          active: true,
          updated_at: "2026-12-29T10:00:00.000Z",
        }}
        onSaved={() => undefined}
      />,
    );
    expect(tgHtml).toContain("фақат Telegram");
    expect(tgHtml).toContain("***9012");
    expect(tgHtml).toContain("Канални янгилаш");

    const quotaHtml = renderToStaticMarkup(<RecordQuotaCheckControl onRecorded={() => undefined} />);
    expect(quotaHtml).toContain("Ресурс текширувини қайд этиш");
  });
});
