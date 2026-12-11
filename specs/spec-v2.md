# Buyer mockup spec, version 2

Dec 11, 2026 · Raj

Changes from version 1 are listed at the end.

## Purpose and user

The purpose of this idea is to enable operations and supply chain teams to understand how digital and AI solutions, including agentic AI solutions, can improve their workflows consistently.

For that reason, the mockup is focused on the buyer persona. A buyer tries the idea on synthetic data: see how their account is doing, see why parts were late, and act on what is on order and still to release. It is an interactive idea to react to. It is not a product and not a full simulator.

The user is a buyer at a discrete machine builder. A good session lasts about 10 minutes.

## Agent names

The names come from the control elements in Swaminathan, Smith and Sadeh (1998), "Modeling Supply Chain Dynamics: A Multiagent Approach". In the paper an agent is a company or a site, and a control element is the decision logic it uses. The mockup names one agent per control element.

| Agent | Control element in the paper | What it does in the mockup |
| --- | --- | --- |
| Inventory control agent | Inventory control (MRP-based ordering: when and how much) | Drafts POs and BPA releases for lines due to release |
| Supply control agent | Supply control (contracts: price, lead time, penalty, flexibility) | Drafts chase emails, RFQ packages for alternate suppliers and RFQ reminders |
| Information control agent | Information control (direct and periodic information) | Flags PO lines that do not join cleanly. Drafts design change notices |
| Demand control agent | Demand control (forecast element) | Not built yet |

Flow control (loading and routing of transport) does not fit the buyer's work and is left out. Actions that no agent does carry the tag Rule (a fixed setting) or Buyer (no automation helps).

## Users and access

- A View as switch shows the app as one of four buyers (Asha, Ben, Chen, Dara) or as the Team lead. It is a demo control, not a login.
- A buyer sees only the suppliers assigned to them, on every screen.
- The Team lead sees every PO line, every supplier and every buyer, and has one more screen: Data check.
- Everyone starts on Account summary.

## Calendar

- The top bar shows the current calendar week (ISO week) and today's date.
- The synthetic data rolls with the calendar. It is anchored to one date and moved forward by whole weeks, so it always ends at the current week. The data is "as of" the Friday of that week.
- Past screens have a period choice: rolling 13 weeks (default), this quarter to date, previous quarter, or any dates the user picks. Lines count by need date.
- Open orders has two tabs: this quarter (rest of the calendar quarter) and next quarter.
- For testing, `?today=YYYY-MM-DD` in the address sets another date.

## Screens

1. **Account summary.** Five figures for the period:
   - POs placed: count and value of POs released.
   - On-time delivery: PO lines received by the need date, out of the lines due.
   - Late lines, with their value.
   - Line stop hours.
   - Cost of the misses.

   It also shows the cost split, line stops by the class of the part that arrived last, and a table by value class. A **Report a discrepancy** button sends a report to the Team lead.
2. **Late lines.** Lines that arrived after the need date, or are still open past it. Ranked by line stop hours or expedite cost, with filters for class and cause. Each line opens a detail view where the buyer can record a cause, add a note, or report a discrepancy.
3. **Patterns.** Cuts by supplier, part family, cause and class, and the top ten delays by line stop hours. The supplier cut does not count lines the buyer released late.
4. **Open orders.** For the selected quarter:
   - builds and their kit status: received, on order and on track, at risk, to release;
   - open PO lines that need attention (overdue or at risk), each with actions;
   - lines to release, grouped by supplier, in three lists: act first, review or replace, safe to automate.

   An RFQ tracker appears after RFQs are sent.
5. **Data check (Team lead only).** A register of every PO line with filters (buyer, supplier, search, only rows with an issue). The Information control agent flags rows that do not join cleanly. The Team lead approves each fix. Buyer reports appear at the top, to mark fixed or dismiss.

Actions open in a panel. Each action carries the name of the agent that drafts it, or Rule, or Buyer. An agent never acts alone: it drafts, and the buyer confirms, edits or cancels. Every action is simulated.

## Synthetic data

- 34 suppliers, 4 buyers, 120 part numbers in eight families.
- 42 past builds (27 weeks) and 40 upcoming builds (28 weeks). Each build needs a kit of 15 PO lines: 3 class A, 4 to 5 class B, 7 to 8 class C. About 1,230 PO lines in all.
- Several lines from one supplier in the same week share a PO number.
- In the last 13 weeks about one third of lines are late: class A about 20%, class B about 40%, class C about 33%.
- Line stop hours sit on the line that arrived last in its build.

Planted patterns in the last 13 weeks:

1. Kestrel Hydraulics ships late on about 70% of its lines, not counting lines the buyer released late.
2. Connectors and cables has many lines released late, mostly by one buyer (Ben).
3. A long lead gearbox (30 weeks) was released late and caused the largest stop. Its part number is one of the rows the data check flags, so it counts only after the Team lead approves the fix.
4. Three large stops come from class C connectors worth a few hundred dollars. In the same kits the class A part was expedited at a premium.
5. About 25 of the late lines are unexplained.
6. Four lines show a design change, untagged, with a note "Drawing revision issued after PO".
7. Two suppliers moved from Chen to Dara and carry Chen's notes.

Planted in the upcoming builds:

- Kestrel open POs at risk.
- Two near builds where a class C connector is at risk while the class A part is on track.
- The long lead gearbox released late again, now at risk.
- Some lines still open past the need date (overdue).

Data check rows, 18 in all, in the last 13 weeks:

| Issue | Rows | Fix |
| --- | --- | --- |
| Part number not in the item master (short form on the PO) | 8 | Match to the item master after the Team lead approves |
| Same PO line key twice | 6 (3 keys) | The Team lead keeps one row per key |
| Unit differs (PO each, receipt box of 12) | 4 | No fix. Not summed, not converted |

## Cost of the misses

| Part | How it is computed |
| --- | --- |
| Line stop | Line stop hours x $3,000 per hour (placeholder, no benchmark) |
| Expedite | Actual cost on the line: freight, overtime, premium |
| Waiting kits | Value of the kit lines that arrived on time x 22% a year x days late / 365 |

Not counted: customer penalties, lost sales, late machine shipments. Line stop hours and expedite cost stay separate on every ranking.

## Definitions (assumptions to correct)

- Value class: A is the top group of lines, about 65% of the value. C is the lowest half of lines, about 10% of the value.
- Stable part: on time on every line in the last 13 weeks and no change after the PO.
- Repeat late supplier: at least 5 lines in the last 13 weeks and late on 60% or more, not counting lines the buyer released late.
- Act first: release due within 7 days, or within 14 days for a part family with many late releases in the last 13 weeks.
- At risk: the promised ship date plus transit time is after the need date.
- Overdue: on order, not received, need date passed.

## Rules

- No email, PO or data leaves the browser. Notes, reports and choices live in the browser tab only.
- Supplier drafts never hold the current price, a target price or another supplier's bid.
- A quiet supplier shows as "no response", never "declined".
- A part with one approved supplier is flagged as single source. No RFQ goes out for it.

## What is synthetic

- Banner on every screen: "Synthetically generated data. Any similarity to a real company is accidental."
- Every agent action carries the label "Simulated".

## Feedback

- GitHub Discussions, linked from every screen.
- No click logging and no analytics in this version.

## Technical

- Static site: plain HTML, CSS and JavaScript, no build step, no backend. GitHub Pages.
- Data: `data/mock.json`, with `data/mock.js` as a copy that lets the page open from disk. Both come from `tools/generate_data.py`.
- Desktop and phone width, light and dark mode, visible keyboard focus.

## Open questions

- [ ] Is on-time delivery the right lead figure for a buyer, or is something else better?
- [ ] What should replace the excusable and not excusable labels for line stops? They are removed for now.
- [ ] Which approaches would a real buyer use, and which look like a gimmick?
- [ ] Do the cost inputs look believable?
- [ ] When should analytics come in, and which tool?

## Changes from version 1

- Banner: "Synthetically generated data. Any similarity to a real company is accidental."
- Agents named after the paper's control elements. "Approaches" renamed to Actions.
- Quarter summary renamed to Account summary and made the start screen. "Spend" replaced by POs placed. On-time delivery added.
- Calendar week in the top bar. Data rolls with the calendar. Period choice on past screens.
- Next quarter replaced by Open orders, with this quarter and next quarter.
- Data check moved to the Team lead and redone as a PO line register. Buyers report discrepancies to it.
- Excusable and not excusable labels removed.
- Step numbers and "own suppliers" removed from the navigation.
