# Responsive rule and shared states — scope `laklak,custom`

Prepared 2026-12-18 for task 1.5, open items 4 and 8 of the design gate check in `open-decisions-register.md`. The owner asked for this the same day.

- **Authority:** S03.03e owner simplification (2026-12-12) lets agents resolve "standard loading/error/retry/focus/empty states, responsive/localization details" within approved standards and unchanged business behavior. Each common state is defined once per shared component, and screens reference it.
- **Status:** decided by default by the agent on 2026-12-18, after the owner asked for logical defaults instead of questions. The owner can reverse any line. It stays part of the design baseline the owner accepts under item 10. It adds no screen, navigation destination, business behavior, token value or brand change.
- **Sources:** S03.02, S03.03a–d, S03.04, S04.02b, S04.02c, S11.01a, and the owner's Penpot boards (customer 392×852, operator 1360×900).

## 1. Breakpoints

S03.03d leaves desktop breakpoints open. Layouts are mobile-first and use min-width queries. Every token stays as approved: type scale, spacing, radii, 48 px primary button and 44×44 px touch target.

| Class | Viewport width (CSS px) | Reference |
|---|---|---|
| Phone | below 600 | Customer boards as drawn (392 wide) |
| Tablet | 600–1023 | Rules below |
| Desktop | 1024 and above | Operator boards as drawn (1360 wide); customer rules below |

## 2. Customer screens (C01–C15, H01.1)

| Element | Phone | Tablet | Desktop |
|---|---|---|---|
| Side padding | 16 px | 24 px | 32 px |
| List screens (C01.1, C02.x, C08.x, C12.1, C15.x) | Full width | Full width | Centred, max 1200 px |
| Single-task screens (C05.x, C06.x, C07.x, C09.x, C10.x, C11.2, C13.x, C14.x) | Full width | Centred, max 560 px | Centred, max 560 px |
| Main navigation: Home / Order / Profile only (S03.02) | Bottom bar as drawn | Bottom bar as drawn | The same three items in the top header next to the logo; no bottom bar |
| Product grid (S03.03a), gap 12 px, images 1:1 | 2 columns | 3 columns | 4 columns |
| Product detail C03.1 | Stacked as drawn | Stacked; gallery max 480 px | Two columns: gallery left (max 560 px), details and the one primary action right |
| Sheets (C02.2 filter, C04.1 variant and quantity, C11.1 entry, C14.5 channel) | Bottom sheet as drawn | Bottom sheet | Centred dialog, max 480 px, same content |
| Primary action on forms and checkout | Fixed at the bottom, above the safe area | Fixed at the bottom, above the safe area | Inline at the end of the form column |

- **Back:** the header back arrow works the same as browser Back at every size. A sheet's X closes only that sheet (S04.02b).
- **Text:** TJ and RU wrap and are never clipped. Buttons grow in height when text is enlarged. Prices, totals, deadlines and order numbers are never truncated.
- **Not applicable:** separate landscape layouts (the width rules cover them) and dark mode (S03.03c).

## 3. Operator screens (A01.1–A06.5)

| Element | Desktop (1024+) | Tablet (600–1023) | Phone (below 600) |
|---|---|---|---|
| Section navigation: overview plus four sections (S11.01a) | Left sidebar as drawn | Collapsed to an icon rail with the same items; each icon keeps its accessible name | Menu button opens a full-height drawer with the same items |
| Tables (A02.1, A03.1, A04.1 and others) | As drawn | Same columns; the table alone scrolls sideways | Each row becomes a stacked card with the same fields in the same order and the same row action |
| Detail screens with tabs (A03.2, A05.1, A06.2 and others) | As drawn | Single column; tabs scroll sideways | Single column; tabs scroll sideways |

Owner-only financial actions keep their step-up confirmation at every size.

## 4. Telegram messages (B01.1–B01.3)

These are bot messages, not web layouts, so breakpoints do not apply. Text follows the customer's language (TJ or RU). A failed send leaves the website Inbox as the record, as PLAN S05.03a requires.

## 5. Shared states (S04.02c, S03.03b)

Every screen and control references these rules. A screen's Penpot board shows only what differs.

| State | Rule | Shared component |
|---|---|---|
| Initial loading | Skeleton with the final geometry of the affected block only, marked busy for screen readers. No full-screen loader for a local request. | Product card, list row, detail block, table row, metric tile |
| Refresh | Last known data stays visible with a small progress mark in the block header. No layout jump. | Same |
| Offline | Inline banner at the top of the page; entered drafts stay (S04.02b). Actions that need the server are disabled with the reason shown. | Page shell |
| Server error or timeout | Message and a Retry button inside the affected block. Retry reuses the same operation key. | Block message |
| Stale or unknown data | The last check time is shown. Unknown price or stock is never shown as available, and the buy action is disabled with the reason. | Price and availability line |
| Empty list | The screen's drawn empty state (C02.1 ∅, C02.3), with recommendations only where drawn. Never used for an error. | List |
| Empty after filter | Message plus the existing «Пок кардан» / «Сбросить» action. | List |
| Sign-in needed | Customer: the C11 entry sheet, then back to the same action and draft. Operator: sign in again, then back to the same page. | Page shell |
| No permission | Message only; no data is shown. | Page shell |
| Pending action | Spinner inside the button, label kept, button blocked against a second tap. | Button |
| Unknown result (order, payment) | Status-check view; nothing is resubmitted before the server state is read. No success until confirmed (C07.2 is the drawn example). | Result view |
| Success | Toast for ordinary feedback; a full screen only for committed order or money states as drawn (C07.3). | Toast, result view |
| Field error | Message under the field; focus moves to the first invalid field. | Form field |
| Disabled | The reason is visible next to the control (C06.1 Pay until terms are accepted is the drawn example). | Button |
| Focus and pressed | Visible focus ring and pressed shade from the approved brand tokens; no new colors. | Every control |
| Reduced motion | Skeleton shimmer and sheet slide are replaced by static or fade. | Every motion |

## 6. New TJ/RU text for these states

The owner has not reviewed the TJ wording; the agent wrote it (INFERRED). `{time}` is filled in by the app.

| Use | TJ | RU |
|---|---|---|
| Offline banner | Интернет нест | Нет подключения к интернету |
| Offline banner, second line | Маълумоти воридкардаатон нест намешавад. | Введённые данные не пропадут. |
| Block error | Бор кардан нашуд | Не удалось загрузить |
| Retry button | Аз нав кӯшиш кардан | Повторить |
| Last check | Санҷиши охир · {time} | Последняя проверка · {time} |
| Unknown result | Натиҷа ҳоло маълум нест. Мо онро месанҷем. | Результат пока неизвестен. Мы его проверяем. |
| Empty after filter | Бо ин филтр чизе ёфт нашуд. | По этому фильтру ничего не найдено. |
| Operator session ended | Вақти сессия гузашт. Дубора ворид шавед. | Сессия истекла. Войдите снова. |
| No permission | Ин амал барои шумо дастрас нест. | Это действие вам недоступно. |
| Loading (screen reader) | Бор шуда истодааст | Загрузка |
