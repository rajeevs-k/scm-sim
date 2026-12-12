# scm-sim: project context

This file is the running memory of the project. Read it first, whether you are a person, Claude or another AI. Update it when a decision is made. Keep it short: decisions and pointers, not discussion.

Last updated: 12 Dec 2026

## Goal

Help operations and supply chain teams see what digital and AI tools, including agents, actually do in their daily work. Start with the buyer persona. Grow later into a full web app where agents act in real time on synthetic data, and where domain experts can bring their own AI or knowledge to find and describe problems.

## Owner

Raj (GitHub `rajeevs-k`). Former buyer and supply chain professional, GE Healthcare.

## Where things are

| What | Where |
| --- | --- |
| Live mockup (static) | https://rajeevs-k.github.io/scm-sim/ (served from `main`) |
| Repo | https://github.com/rajeevs-k/scm-sim |
| Current spec | `specs/spec-v2.md` |
| Earlier specs | `specs/spec-v1.md` |
| Synthetic data and how it is made | `data/mock.json`, `tools/generate_data.py` |
| Source paper | Swaminathan, Smith, Sadeh (1998), "Modeling Supply Chain Dynamics: A Multiagent Approach" |
| Feedback from testers | GitHub Discussions on the repo |

## Branches

- `main`: what testers see on GitHub Pages. Changes only by pull request when something is ready.
- `archive/v2-static`: frozen copy of the static mockup, version 2. Do not change.
- `spec/v3`: work on the next spec (the vision doc and the architecture).
- New work: `feature/<name>`, `fix/<name>`, `spec/<version>`.

## Decisions so far

1. Persona: the buyer at a mid-size discrete machine builder (make to order, about 3,000 purchased parts, 100 to 200 suppliers, 4 buyers).
2. All data is synthetic. Banner: "Synthetically generated data. Any similarity to a real company is accidental."
3. Agent names follow the paper's control elements: Inventory control agent, Supply control agent, Information control agent, Demand control agent (not built). Flow control is left out for now.
4. An agent never acts alone. It drafts, and a person confirms, edits or cancels. Actions that need no agent are tagged Rule or Buyer.
5. No negotiation agents. Payment and vendor brokering are parked.
6. The data rolls with the calendar (current calendar week at the top). Past views: rolling 13 weeks by default, any period on request.
7. Every build needs a full kit of class A, B and C parts. A missing cheap part stops the line as hard as an expensive one.
8. Cost of misses: line stop hours x $3,000 + expedite + waiting kit carrying cost (22% a year). All are assumptions.
9. No analytics in the static version.
10. Specs are versioned as new files (`spec-v1.md`, `spec-v2.md`, ...). Older ones stay.

## Open questions

- Is on-time delivery the right headline figure for a buyer?
- What replaces the excusable and not excusable labels for line stops?
- Which actions would a real buyer use, and which look like a gimmick?
- Vision for the next version: real-time agents, backend, hosting, which AI models. Waiting for Raj's vision doc.

## Planned shape of the full app (draft, not decided)

| Part | Role | Paper's term |
| --- | --- | --- |
| ERP simulator | Mock ERP with a clock. Produces events: PO released, ship date confirmed, shipment late, part received, demand changed | Structural elements |
| Agents | Listen to events, decide, draft actions through the simulator's API | Control elements |
| Web app | Shows events and agent decisions as they happen, asks the user to confirm | |
| Shared schema | One definition of PO line, supplier, build, event | |

Agents talk to the simulator through an API shaped like a real ERP's, so a real connector can replace the simulator later. The agent layer should not depend on one AI vendor, so open models can be swapped in.

## Working style

- Short sentences, one meaning per word, plain language (light ASD-STE100).
- Diagrams with text when content has structure.
- No AI-sounding phrasing.

## Log

- 11 Dec 2026: spec v1, static mockup v1 deployed.
- 11 Dec 2026: spec v2, mockup v2 deployed (agent names, rolling calendar, Account summary, Open orders, Team lead data check).
- 12 Dec 2026: branches set up (`archive/v2-static`, `spec/v3`). This context file created.
