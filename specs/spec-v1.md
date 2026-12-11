# Buyer simulator V1 spec

Dec 11, 2026 · Raj

## Purpose and user

The purpose of this idea is to enable operations and supply chain teams to understand how digital and AI solutions, including agentic AI solutions, can improve their workflows consistently.

For that reason, V1 is a mockup focused on the buyer persona. It lets a buyer try the idea on sample data: review last quarter's late parts, see why they were late, and plan next quarter. It is an interactive idea to react to. It is not a product and not a full simulator.

The user is a buyer at a discrete machine builder. A good session lasts about 10 minutes. The buyer finds the planted problems, tries two or three approaches, and then says what is wrong, missing or useful.

## Scope and non-goals

V1 covers one quarter of late PO lines and a plan for the next quarter.

In scope:

- A data check on the sample export, with proposed fixes that the buyer approves.
- A value for every line, in classes A, B and C, and a dollar cost for the misses.
- Kits: every build needs a kit of A, B and C parts. Each line stop is labelled excusable or not excusable.
- A review of late lines, ranked by impact.
- Automatic cause tags from dates for two causes: buyer (PO released too late) and supplier (shipped after the promised date).
- Manual cause tags for everything else, including quality, demand change and design change.
- Patterns by supplier, part family, cause and class.
- Three lists for next quarter: act first, review or replace, safe to automate.
- Approaches with simulated agent actions and a confirm step.
- A supplier RFQ package for the repeat late supplier: drafts and a reply tracker only.
- A note on any unexplained line, which comes back when the buyer views that supplier or part.

Out of scope:

- A real ERP connection, data upload, accounts and payment.
- Real emails or real POs. Nothing leaves the browser.
- Partial receipts, incoming quality detail and failures after receipt.
- Alerts, gate passes and slot booking.
- Sliders and what-if simulation, including editing the cost assumptions.
- Reading returned supplier bids, comparing them and awarding.
- Benchmarks, supplier count scaling, vendor listings and negotiation.

## Company archetype

The sample company is a mid-size OEM that builds machines to order. Every number below is an assumption to correct from field experience.

| Item | Assumed value |
| --- | --- |
| Plant | One site, 3 to 6 production lines |
| Purchased part numbers | About 3,000, including many fasteners |
| Suppliers | 100 to 200, local and global, some single source |
| Buyers | 4, each with 25 to 50 suppliers |
| Lead times | Mostly weeks, a few items over 6 months |
| Persona in V1 | The buyer. Sourcing, planning and SQE come later |

The mock shows 34 suppliers, which is enough to find the patterns.

## Screens and flow

The buyer moves through seven screens in order and can go back at any point. A View as switch at the top shows the app as one of the four buyers, who sees only the suppliers assigned to them, or as the Team lead, who sees everything. It is a demo control, not a login.

1. **Data check.** Before any review, the buyer sees the sample export with its as-of date and the period it covers. A short list shows what does not join cleanly, each with a proposed fix. Nothing changes until the buyer says yes. Lines not yet fixed stay out of the ranking, and the screen says how many.
2. **Quarter summary.** A banner reads "Sample data from a mock ERP". It shows total lines, total spend, late lines and their value, and the cost of the misses with its three parts shown next to the total.
3. **Late lines.** Ranked by line stop hours, with a switch to rank by expedite cost. Each line shows its value class (A, B or C) and a cause tag: automatic, manual or unexplained.
4. **Patterns.** Cuts by supplier, part family and cause, with the top ten delays by line stop hours first.
5. **Next quarter.** Three lists: act first, review or replace, safe to automate. Each item says why it is on the list.
6. **Approaches.** Selecting an item shows the approaches available, each tagged Agent, Rule or Human.
7. **Confirm.** For an agent approach, the screen shows a draft (a PO, a chase email or a supplier RFQ package) with Confirm, Edit and Cancel. Confirm marks the item done in the mock.

On any unexplained line, the buyer can record a cause with one tap and add a short note. The note appears again on that supplier and part views, for the buyer assigned to that supplier and for the Team lead. A buyer can also search notes, but only within their own suppliers.

## Mock data

The data set has 300 PO lines for one past quarter. They belong to 20 builds. Each build needs a kit of 15 lines: 3 class A, 4 to 5 class B and 7 to 8 class C. A real kit can hold more B and C lines. The mock keeps 15 so it stays readable. About 100 lines are late (one third), and 40 lines are planned for next quarter. Each line has one receipt date. There are no partial receipts. The late share of one third is deliberate: a digital or AI tool pays off mostly when more than 25 to 30 percent of lines fail.

| Field | Meaning |
| --- | --- |
| Line ID, part number, part family | Identity of the line |
| Supplier, buyer | Who ships and who placed the PO |
| Quantity, unit value, build (kit), PO type (standard PO or BPA release) | Size, and the kit the line belongs to |
| Line value, value class | Quantity times unit value. Class A, B or C by value |
| Kit value waiting | Value of the other lines in the same build that arrived on time and wait for the late line |
| Data check status | Clean, or the issue found (see Data check) |
| Lead time (days) | Standard lead time for the part |
| Need date | When production needs the part |
| PO release date | When the buyer released the PO |
| Promised ship date, actual ship date | Supplier's commitment and result |
| Receipt date | When the part was received |
| Impact | Line stop hours (operations) and expedite cost (budget), shown as two separate measures. When a build stops, the hours sit on the line that arrived last |
| Cause tag and source | Automatic, manual or unexplained |
| Note | Free text, blank on most lines |

Automatic tags use two rules:

- **Buyer:** the PO release date is later than the need date minus the lead time.
- **Supplier:** the actual ship date is later than the promised ship date.

Planted patterns, so a tester can find them:

1. One supplier ships late on about 70% of its lines. Lines that the buyer released late do not count against the supplier.
2. One part family (connectors and cables) has late POs on most of its late lines, mostly from one buyer.
3. One long lead part (over 26 weeks) was released late and caused the largest line stop. It is a class A part, so the stop is excusable.
4. Three of the next largest line stops come from class C connectors worth a few hundred dollars each. They are not excusable. In the same kits the buyer paid a premium to expedite a class A part.
5. About 25 of the 100 late lines are unexplained.
6. Four lines show a design change, left untagged, with a seeded note such as "drawing revision issued after PO".
7. Two suppliers were reassigned to a new buyer this quarter and carry notes from the previous buyer. The new buyer sees the notes for those two suppliers only, not for the rest of the previous buyer's list.

For next quarter, each planned line has a release-by date, which is the need date minus the lead time.

## Kits and line stops

Every build needs a kit. A kit is a set of parts in classes A, B and C. The build stops if any one part is missing, whatever its class or value. A missing screw stops a machine as hard as a missing gearbox.

When a build stops, the line stop hours sit on the line that arrived last.

A stop is excusable when a class A part caused it. These parts are costly, and lead times are long. A stop is not excusable when a class B or C part caused it. These parts are cheap and quick to buy, so the stop points to a missed follow-up. The mock labels each stop Excusable or Not excusable.

The risk the mock shows: a buyer who chases the class A part in a kit can miss the class B and C parts in the same kit.

## Data check

Before the review, V1 checks the sample export the way a data consolidation step would. The aim is to show the buyer which lines cannot be trusted yet. The issues are planted and the fixes are simulated.

The screen shows the export's as-of date and the period it covers. A line with no receipt date shows as open. It is not counted as on time and not counted as zero.

Planted issues, 23 rows in all:

| Issue | Rows | Proposed fix |
| --- | --- | --- |
| Part number written two ways (PN-4471-B and 4471B) | 8 | Match them on the item master. Applied only after a yes |
| Receipt date missing | 5 | No fix. The line stays open |
| Same line key twice | 6 (3 keys) | No automatic fix. The buyer picks the real line for each key |
| Quantity unit differs (each and box of 12) | 4 | No fix. Flag the line, no sum, no conversion |

Rules for the data check:

- A yes covers only the fixes shown on the screen.
- Until a fix is approved, the affected lines stay out of the ranking. A line at the top says how many.
- The long lead part (pattern 3 above) sits in the 8 lines with the part number problem. It is missing from the top ten until the buyer approves the fix.
- Counts are computed in code and reconcile: lines in, lines matched, lines waiting for a fix.

## Value and cost of the lines

Every line has a value, so a miss can be priced. Spend means what the company bought in the quarter. It does not mean stock on hand. All numbers are assumptions for the sample company. The build computes the exact figures in code, and the screens must agree with the data file.

Classes are set by line value. Class A is the top group of lines, about 65% of spend. The figures below are for the 288 lines that remain after the data check, once the buyer approves the part number fix and picks one line for each repeated key.

| Class | Lines | Spend | Late lines | Late % | Late value | Stop hours |
| --- | --- | --- | --- | --- | --- | --- |
| A | 59 | $3.86M | 12 | 20% | $1.02M | 38 |
| B | 87 | $1.42M | 36 | 41% | $576k | 34 |
| C | 142 | $575k | 48 | 34% | $153k | 79 |
| Total | 288 | $5.86M | 96 | 33% | $1.75M | 151 |

Late lines concentrate in classes B and C. That is where buyers get hit most often. Class A is late on 20% of its lines, which is already a problem. More than that would point to a bigger issue than digital tools.

The cost of the misses has three parts:

| Part | How it is computed | Mock total |
| --- | --- | --- |
| Line stop | Line stop hours times cost per line hour | 151 h x $3,000 = $453k |
| Expedite | Actual cost on the line: freight, overtime, premium | $86k |
| Waiting kits | Kit value waiting x carrying rate x days late / 365 | $51k |
| Total |  | $591k |

The total is about 10% of spend and about a third of the value of the late lines. A build that waits on several late lines counts once, from its longest delay.

What the number shows: line stop is about 77% of the total, and waiting kits are about 9%. Inventory time alone would make the misses look cheap.

Where the stops came from: 18 of 19 stops, and 113 of 151 hours (75%), were held up by a class B or C part. Those stops are not excusable.

Line stop hours and expedite cost stay separate measures on every ranking. The dollar total appears on the quarter summary only, with its three parts next to it.

Inputs for the calculation:

| Input | Mock value | Source |
| --- | --- | --- |
| Cost per line stop hour | $3,000 | Placeholder. No benchmark. Replace with the company value |
| Carrying rate | 22% a year | Assumption. No source yet |
| Average delay | 12 days late, with a long tail | Set in the mock data |

Not counted: customer penalties, lost sales and late shipments of finished machines. These can be larger than the three parts above, and they depend on the company.

In V1 testers see these values and say in the feedback space if they are wrong. Editing them is a what-if control and stays out of scope.

## Approaches and agent actions

Each approach carries a tag that says who acts. Agent means software drafts the action. Rule means a fixed setting does the work. Human means no automation helps.

| Finding | Approach | Tag |
| --- | --- | --- |
| Buyer released PO late | Draft POs for upcoming parts at risk, ready to confirm (a release against the BPA, or a standard PO) | Agent |
| Buyer released PO late | Set an earlier release reminder for that part family | Rule |
| Supplier repeatedly late | Draft a chase email for open lines | Agent |
| Supplier repeatedly late | Add the supplier to the review or replace list | Human |
| Stable, low value part (definitions below) | Release the ready PO and follow up with the supplier, after the buyer confirms | Rule |
| Unexplained delay | Record a cause and a note | Human |
| Design change | Draft a notice to affected suppliers | Agent drafts, human decides |
| Supplier on the review or replace list | Draft a supplier RFQ package and one email per approved alternate supplier. The buyer sends each email | Agent drafts, human decides |
| RFQ sent, supplier quiet | Show days past due and draft a chase email | Agent |

Rules for agent actions:

- An agent never acts alone. It shows a draft, and the buyer confirms, edits or cancels.
- Last quarter's misses cannot be fixed. Actions apply to upcoming parts with the same pattern.
- In V1 every action is simulated. Confirm only changes a status in the mock.

Definitions used in the mock. All are assumptions to correct:

- Stable part: on time on every line last quarter and no change after the PO.
- Low value part: class C. These are the lowest half of lines and about 10% of spend.
- Repeat late supplier: at least 5 lines, and late on 60% or more of them, not counting lines the buyer released late.
- Act first: release-by date within 14 days of the export date, or a part family where many lines were released late last quarter.

Many ERPs can already release such POs automatically. The mockup still offers this approach, to learn whether buyers use it or already have it.

Rules for supplier RFQs:

- Candidates come from the approved supplier list. A part with one approved supplier is flagged as single source, at the top, because that is the finding.
- Each draft goes to one supplier only. The buyer sends it. Nothing is sent in V1.
- The reply format is fixed, so replies can be compared: unit price per quantity, tooling, lead time (first article and production), minimum order, currency and validity.
- The package lists what is missing, and names the search that did not find it.
- A quiet supplier shows as "no response", never "declined". The event stays open until the buyer closes it.
- A draft never holds the current price, a target price or what another supplier bid. A chase email follows the same rule.

## What is fake

All data is invented. The site is public, so it says so on every screen.

- A banner on every screen reads "Sample data. No real company, no real ERP."
- Every agent action carries the label "Simulated".
- No email, PO or data leaves the browser.
- Notes live in the current browser session only, and the site says so.
- The page links to the spec and says the numbers are assumptions.

## Pass tests

The mockup passes if a tester can do all of this without help:

- [ ] Find the repeat late supplier in under 2 minutes.
- [ ] Find the part family with late PO releases.
- [ ] Find the long lead part with the largest impact.
- [ ] Approve the part number fix in the data check and see the long lead part enter the ranking.
- [ ] Say what the late lines cost in total and which part of the cost is the largest.
- [ ] Say which class of part caused most of the line stops, and which stops were excusable.
- [ ] Confirm one agent draft and see the status change.
- [ ] Open the RFQ drafts for the repeat late supplier and say which email you would send first.
- [ ] Record a note on an unexplained line and see it again on that supplier.

After the session, ask each tester three questions:

1. Does this look like your week?
2. Which approach would you use, and which would you ignore?
3. What is missing or wrong?

## Technical constraints

- A static site: plain HTML, CSS and JavaScript, with no build step and no backend.
- Mock data sits in a JSON file in the repo (`data/mock.json`). A copy as a script (`data/mock.js`) lets the page open from disk. Both come from `tools/generate_data.py`.
- Public GitHub repo named `scm-sim`, served on GitHub Pages.
- This spec is stored in the repo as `specs/spec-v1.md`. Each new version is added as a new file (`spec-v2.md` and so on), and older versions stay in the folder for anyone who wants to read them.
- Works at desktop and phone width, in light and dark mode, with visible keyboard focus.

## Feedback and logging

- Comments: a GitHub Discussions space in the `scm-sim` repo, linked from every screen, where testers say what is useful and what is not. A short form link is the backup for testers without a GitHub account.
- V1 has no click logging and no analytics. Nothing is collected. The site stores notes and choices in the browser tab only.
- Analytics is a later decision, after the first tests.

## Open questions

- [ ] Which approaches would a real buyer find useful, and which look like a gimmick? Testers will show this.
- [ ] Does the sample quarter feel real to a buyer: one third of lines late, class A 20%, class B 41%, class C 34%? Adjust after the first tests.
- [ ] Do the cost inputs ($3,000 per line hour, 22% carrying rate) look believable? Testers replace them with their own values.
- [ ] Do the data check and the RFQ drafts make V1 too big? Cut them first if the build runs long.
- [ ] When should analytics come in, and which tool? Decide after the first tests.
