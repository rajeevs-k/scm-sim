# Carnot mockup spec, version 3

18 Dec 2026 · Raj

Version 3 adds user segments. Everything in `spec-v2.md` still applies unless this file changes it. Changes are listed at the end.

## Titles and access rights

A title is what a person does. An access right is what the system lets them see and do. They are separate: a person can hold buyer rights in the ERP without the title Buyer, and a buyer can also hold sourcing rights.

The View as switch picks a person. Each person has one or more rights. The screens a person sees come from their rights.

| Person (demo) | Title | Rights | Screens | Data scope |
| --- | --- | --- | --- | --- |
| Maya | Purchasing team lead | Buyer, Team lead | Account summary, Late lines, Patterns, Open orders, Data check | All suppliers |
| Asha, Ben, Dara | Buyer | Buyer | Account summary, Late lines, Patterns, Open orders | Own suppliers |
| Chen | Buyer | Buyer, Sourcing | Buyer screens and Sourcing | Own suppliers on buyer screens, all on Sourcing |
| Farah | Finance controller | Finance | Finance | All |
| Sam | Strategic sourcing manager | Sourcing | Sourcing | All |
| Dev | Demand planner | Demand planning | Demand | All |

Each person starts on their first screen.

## Segments

### Buyers (purchasers)

Buy what the plant needs, on time. Screens as in version 2.

### Finance

Watches every financial effect of purchasing, for a quarter and for a financial year (FY = calendar year, an assumption).

Finance screen:

- POs placed (by release date) and received value (goods receipt, by receipt date).
- Purchase price variance (PPV) = (price paid − standard cost) × quantity received. Positive is unfavorable. Standard cost is the item master price.
- Expedite and premium freight, split by who caused it: supplier (may be claimed back under the contract), both, buyer (own cost), other.
- Line stop cost.
- Early receipts: lines received more than 7 days before the need date, and their carrying cost.
- By quarter: the last three quarters side by side.
- Open commitments: open PO value by need date (overdue, rest of this quarter, next quarter, later), and planned value not yet released.
- Not in the synthetic data yet, listed on the screen: supplier invoices (goods received not invoiced, three-way match, payment terms), inventory on hand (turns, excess and obsolete), budgets and savings targets.

### Strategic sourcing

Improves overall performance and tests changes before pursuing them. In some companies buyers do this too.

Sourcing screen, three tabs:

1. **MOQ and price breaks.** Pick a part. Edit usage, price, MOQ, cost per PO, carrying rate, cover limit and two price breaks. The table updates at once and shows, for each order quantity:
   - yearly total cost (purchase + ordering + carrying);
   - savings against today;
   - extra average stock;
   - savings per dollar of extra stock;
   - weeks of cover;
   - break-even discount.

   It also flags cover over the limit and large parts that need space. Line stops caused by the part and open design changes are shown next to it.
2. **Proposals against the inventory budget.** Add options as proposals. They are ranked by savings per dollar of extra stock and accepted until the budget is full. Proposals over the cover limit or on a part with an open design change are blocked. An accepted proposal can open a draft MOQ and price request to the supplier (supply control agent). The draft never states the price we expect.
3. **Supplier scorecard and supply risk.** On-time delivery, PPV, expedite, single-source parts and open lines at risk per supplier. Single-source parts, and class A parts whose suppliers are all overseas.

### Demand planners

Plan builds per machine model and see what a change does to parts.

Demand screen:

- Builds per month for three models (M-200, M-300, M-450). Past months show actual / forecast made three months before. This month and later show scheduled / latest forecast, with the change since last month.
- Forecast accuracy = 1 − Σ|actual − forecast| ÷ Σ actual. Bias = (forecast − actual) ÷ actual.
- Planted change: M-450 orders for the next two months moved out (forecast to zero). The screen lists affected PO lines on order and not released. The demand control agent drafts one notice per buyer.
- Parts used in all three models.

## Synthetic data added

- Each build has a machine model. M-450 is over-forecast on purpose.
- Each supplier has a region: local, regional or overseas.
- Each part has a size (small, medium, large), an MOQ and two price breaks.
- Forecasts are computed in the app from the builds, with a fixed bias per model and fixed noise.

## Assumptions

| Item | Value |
| --- | --- |
| Cost per PO | $42 |
| Carrying rate | 22% a year |
| Cover limit | 26 weeks class C, 13 weeks class B |
| Budget for extra average stock | $20,000 |
| Financial year | Calendar year |

## Changes from version 2

- People and access rights replace the buyer list in View as.
- New screens: Finance, Sourcing, Demand.
- Period choice adds financial year to date and previous financial year.
- Name: Carnot.
