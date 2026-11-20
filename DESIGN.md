# Design system — incident log

The portal is an operations log sheet that residents and responders share.
Warm paper ground, ink type, hairline rules, tabular figures, square status
marks. Public surfaces read as a calm intake form; operations surfaces read as
a dense desk log; the tracking page reads as a record of what happened.

## Modes

| Surface | Mode | What success looks like |
|---|---|---|
| `/` report flow, `/success` | Persuade | A worried resident on a phone picks a type and files in under a minute |
| `/admin`, `/staff`, `/admin/units`, `/admin/users`, `/admin/settings`, `/department`, `/responder`, `/respond/:token` | Operate | A dispatcher reads state from across the desk, then acts without hunting |
| `/track` | Read | A resident understands what is happening and what happens next |

Public pages carry more air. Operations pages compress: smaller type, tighter
rows, more numbers per screen. They share one palette and one component set.

## Tokens

Defined once in `:root` in `public/css/style.css`. Never hardcode a colour.

```
Ground      --bg            #f5f4f0   warm paper
Surface     --surface       #ffffff
Surface alt --surface-soft  #faf9f6
Ink         --text          #14171c
Ink soft    --text-soft     #3a4048
Muted       --muted         #63686f
Rule        --border        #dedbd4   hairline
Rule strong --border-strong #c2beb4
Accent      --brand         #9c1c1f   service red, actions and links
Accent dark --brand-strong  #761215
Accent wash --brand-soft    #f8e9e8
Critical    --danger        #9c1c1f   life-threatening, overdue, destructive
High        --warning       #8a5300   elevated urgency, en route
Done        --success       #1c6140   resolved, accepted, available
```

Colour is semantic, never decorative. Red carries the institution and it also
carries danger, so red is always paired with a word: nothing is encoded by hue
alone. Everything else is ink on paper.

Radii: 12px panels, 8px controls, 5px small controls and chips. Elevation is a
hairline border; the single shadow token is barely visible and exists only to
lift floating cards off the ground.

## Type

One system stack (`--font`): Inter where available, Segoe UI on Windows, then
the platform sans. No webfont is loaded; CSP allows same-origin files only.

- Display headings: 640 weight, tracking -0.021 to -0.028em, `text-wrap: balance`.
- Body: 16px / 1.55, measure 65–75ch on read surfaces.
- Micro labels (table headers, stat labels): 11px, 700, 0.06–0.1em tracking, uppercase.
- Data uses tabular figures: tables, stat values, reference codes, counters, timings.
- Reference codes and identifiers use `--mono`.

No eyebrow or kicker above a heading. The heading carries its own weight.

## Components

- **Emergency strip** — full-width red bar above the header, links to `tel:911`. On public pages it is the only full-bleed colour block, so the page reads: call 911 first, then file the report.
- **Header** — solid surface, hairline bottom, no blur, no glass. Brand lockup brings the official logo and the word MDRRMO.
- **Buttons** — solid accent primary, hairline outline secondary, danger outline for destructive actions. No gradients, no shadow lift.
- **Panels** — one hairline border, 12px radius, header separated by a rule. No nested cards.
- **Status badges** — 5px radius, square 6px dot, tinted background plus matching text. New/info accent, in progress and en route amber, resolved and on scene green, closed and cancelled neutral, declined and critical red.
- **Urgency** — low neutral, medium pale amber, high amber with a stronger rule and heavier weight, critical solid red with white text.
- **Stat cards** — label above, tabular number below. The urgent card alone is tinted red; the rest stay neutral.
- **Category picker** — one neutral card shape for all four types. Icons tint per family, the selected card takes the accent border and solid accent icon. No four-colour pastel grid.
- **Forms** — 1px rule inputs, accent focus ring at 3px alpha, invalid fields red with a red inline message and `aria-invalid` preserved.
- **Tables** — uppercase 11px headers on the soft surface, hairline row rules, tabular numerals, row hover tint.

## Analytics

Analytics answers four questions in reading order, on the dashboard and the
department view alike. Each card carries one answer in its heading and one
number in its meta line, so the chart is confirmation, not the only source.

1. **Requests received, last 14 days** — line and area on a 4-tick grid, peak and total in the meta line. Renders when the period is empty (a flat baseline is information).
2. **Where requests come from** — ranked barangay rows: name, bar scaled to the leader, count, share. Ranked rows beat a pie chart for comparing named places.
3. **Urgency mix** — one horizontal stack of the four levels with a legend that states count and share; the meta line leads with how many high or critical cases are still open.
4. **Status breakdown** — donut with the total in the centre, legend carrying counts and shares.
5. **Requests by type** — horizontal bars with values printed at the end of each row, so no tooltip is required.
6. **Time from assignment to arrival** — four buckets (under 15, 15–30, 30–60, over 60 minutes) with the average in the meta line, and an honest empty state before the first arrival is recorded.

Charts are inline SVG with `<title>` elements and a text `aria-label` on the
container; every segment has a printed label or legend entry, so colour never
carries the meaning alone. Bars are 14px or thinner, radius 2–3px, tracks in
`--muted-soft`, primary series in `--brand`. Tabular figures everywhere a
number is compared.

Data comes from `buildAnalytics` and `buildDispatchMetrics` in
`src/analytics.js` — one query per question, no client JavaScript.

## Reports

`/admin/reports` is the planning surface for the Super Admin: a period selector
(7 · 30 · 90 days · all time, as plain links so it works without JavaScript),
four summary counts, then tables. A report is a table, not a chart — the
Super Admin compares named places and categories and needs exact numbers.

- **By barangay** — every barangay with at least one request, count and share.
- **By type**, **by urgency**, **by status** — count and share, urgency and status keep their badges so the table stays legible next to the board.
- **Response times** — completed dispatches, average minutes to assign, arrive and complete, plus how many arrivals landed inside 15 minutes. Empty state when nothing completed.
- **Export CSV** — same period, one row per request: reference, received, barangay, type, urgency, status, assigned unit, public update. UTF-8 with BOM so Excel opens Filipino names correctly, CRLF line endings, every field quoted only when needed.

Report numbers come from `src/reports.js` (`buildReportSummary`,
`buildReportCsv`), filtered on `reports.created_at` so the same period means the
same thing across every table.

## Motion

One authored moment: the flash message slides down on arrival. Everything else
is a 150ms colour or border transition. `prefers-reduced-motion` disables both.

## Browser surfaces

Selection is accent at 16% alpha, the caret and focus ring take the accent,
scrollbars are thin and tinted from the rule colour, and link underlines use
`text-underline-offset: 3px` where they appear inline in prose.

## Copy

Plain, calm, public-service. Controls name their action. Errors name the
problem and the recovery. Life-threatening cases always point to 911 before
anything else.

## Provenance

Set from the existing product truth in `PRODUCT.md` and the implementation in
`src/` and `views/`. The name MDRRMO and `public/images/logo.png` are official
identity and remain unchanged.
