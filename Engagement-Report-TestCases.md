# Engagement Report — Proposed Test Cases

Drafted after logging into the live application (`admin@incyte.com`) and exploring the
**Engagement Report** page (`/media-internalization/engagement-report`) the same way the
existing `Error.spec.ts` covers the **Error Report** page. No automation code has been written —
this is scenario/description only, for manual review before implementation.

## What the page actually does (observed live)

- On load it defaults to a rolling **30-day window** (e.g. `2026-07-03 → 2026-08-02`) and shows:
  - An **"Open engagement requests"** panel (vendor data asks pending follow-up).
  - Filters: **Activity start / Activity end** (date), **Vendor / Brand / Disease state / Activity
    code** (searchable dropdowns), **Search campaign** (text, "Contains…"), and **Group by**
    (select: Campaign / Vendor / Brand / Disease state / Activity code).
  - 5 summary cards: **Total activities, Distinct campaigns, Distinct brands, Distinct disease
    states, Distinct vendors**.
  - An **"Activity-code mix"** panel and a **"Grouped by \<X\>"** panel/table that re-labels itself
    based on the Group By selection.
  - A **Refresh** button that visibly disables while a fetch is in flight and re-enables once it
    resolves.
- **Current data state:** the environment has zero engagement activity records right now — this
  was confirmed against the underlying API (`/api/ingest/engagement-report`), not just the UI,
  across the default window and much wider windows. So today every card, dropdown, and panel
  correctly shows 0 / empty-state copy ("No activities match the current filters. Widen the date
  range or clear filters to see more results."). Test cases below are written so they hold up
  whether the environment has data or not (mirroring how `Error.spec.ts` checks the search box
  "if present" instead of assuming it).
- Two behaviors worth calling out because they were verified directly and are the kind of thing a
  smoke suite should pin down:
  1. **Activity end can be set earlier than Activity start with no warning.** The app accepts it
     silently, sends `start > end` straight to the API, gets back an empty (200 OK) result, and
     displays the inverted range (e.g. `2026-07-10 → 2026-01-01`) as if it were normal — no
     inline error, no field highlight.
  2. **Response time grows sharply with a wider date range.** A ~2-month window returns in ~2
     seconds; a 3-month window took over 10–20 seconds; multi-year windows didn't return within 60
     seconds in testing. There's no loading indicator beyond the Refresh button's disabled state,
     so a user widening the range gets no feedback that anything is still happening.

---

## TC15 — Verify the Engagement Report page loads with all filters, cards, and panels populated and internally consistent

**Description:** After logging in and opening Engagement Report, confirm the page loads within a
reasonable time showing: the default date range populated in both date fields, all four dropdown
filters (Vendor, Brand, Disease state, Activity code) and the Search campaign box present, the
Group By select containing exactly its 5 expected options, and all 5 summary cards rendering a
numeric value (not stuck on a loading placeholder). Then verify the numbers agree with each other
and with the rest of the page: the header's "N activities across M campaigns" matches the Total
Activities / Distinct Campaigns cards, and if the totals are 0, the Activity-code mix panel and the
Grouped-by panel both show their respective empty-state messages rather than a stale table or a
spinner. This is the page's baseline health check, equivalent to Error Report's "page loads and
filters are populated" case.

## TC16 — Verify each Group By option relabels the results panel correctly and its row count stays consistent with the matching summary card

**Description:** Switch the Group By selector through all 5 values (Campaign, Vendor, Brand,
Disease state, Activity code) one at a time and confirm each selection updates the panel's heading
("Grouped by \<X\>"), its helper description text, and its row/record count — and that these three
things always change together (no stale heading with a new count, or vice versa). Where the group-by
dimension has a matching summary card (e.g. grouping by Vendor vs. the "Distinct vendors" card),
confirm the panel's row count never exceeds that card's value. This is unique to Engagement Report
(Error Report has no equivalent grouping control) and is a meaningful check because the panel's
copy is dynamic per-selection rather than a fixed table.

## TC17 — Verify the date range, dropdown, and Search campaign filters narrow the report and keep the summary cards in sync

**Description:** Change the Activity start/end dates to a few different windows and confirm: the
Refresh button disables while the corresponding fetch is in flight and re-enables once it
completes, the header's displayed date range updates to match what was entered, and the summary
cards/panels update to reflect the new window rather than holding onto stale numbers. Then, if the
current data set has any values in the Vendor/Brand/Disease state/Activity code dropdowns or any
matchable campaign text, apply one and confirm the Grouped-by panel and the summary cards narrow
consistently; if the dropdowns/search currently have no real options to select (as observed today,
since the data set is empty), verify that is detected dynamically and the check is skipped
gracefully rather than assumed — the same pattern `Error.spec.ts` already uses for its optional
search box.

## TC18 — Verify the Engagement Report rejects or clearly reports an invalid date range (Activity end before Activity start)

**Description:** Set Activity end to a date earlier than Activity start and observe what the
application actually does. As currently observed, no client-side validation blocks this: the field
accepts the inverted date, the request is still sent, and the page silently shows the inverted
range with an empty result and no warning message. This test case locks in that current behavior
(or the corrected behavior, once/if validation is added) so a regression — in either direction —
gets caught: either the app starts silently accepting bad ranges when it shouldn't, or it starts
blocking a legitimate edit without a proper user-facing message. Worth flagging to the team as a
possible UX gap regardless of whether it's automated as "expect an error" or "document current
pass-through behavior."

## TC19 — Verify the report responds within an acceptable time as the date range widens, instead of hanging with no feedback

**Description:** Progressively widen the Activity start date (e.g. ~1 month, ~3 months, ~6 months,
multi-year) and measure how long the page takes to finish loading and update its summary cards for
each. As observed directly against the API, a ~2-month range returns in a couple of seconds, but a
3-month range took 10–20+ seconds, and multi-year ranges did not complete within 60 seconds in
testing — with no visible progress indicator beyond the Refresh button staying disabled. This test
case would assert the page settles within a defined, generous timeout for a "reasonably wide"
range (e.g. a full year) and would document/flag it if that budget is exceeded, so a future
performance regression (or improvement) on this endpoint is visible in the smoke suite rather than
silently tolerated.

---

Please review these 5 against how you'd expect the page to behave, and let me know which (if any)
to adjust before I turn them into an automated spec (`EngagementReport.spec.ts` + a matching
`engagementReport.page.ts`), following the same Page Object + `richReport` pattern used by
`Error.spec.ts`.
