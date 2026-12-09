# Goals and the year in HMN

HMN keeps goals as first-class rows. Notion is not mirrored and is not imported from here. When the graph is ready, an agent can move Notion content into HMN in a one-time pass that Nelson asks for.

## Spine

Area → Goal → Project → Task

- A **goal** is a horizon (“this year”, “this season”), status `active` / `paused` / `done`.
- A **project** serves a goal (`serves`).
- A **task** is `part_of` a project, or `about` a goal when there is no project yet.
- The **Goals** worker (monthly) proposes one next-step task for an active goal that has no active project and no open task.

## Year cycle

| When | What HMN does | What Nelson does |
| --- | --- | --- |
| January | Goals worker keeps next steps flowing | Set or revive the year’s goals |
| Monthly (1st) | Goals worker proposes a next step where needed | Approve or edit in Review |
| Weekly | Week review draft (separate worker) | Skim, keep what matters |
| December | Goals worker proposes “Write the YYYY year note” if missing | Open **The year**, write the Private note |
| Year screen anytime | `GET /api/v1/review/year` builds the card from the record | Save the note; no charts or streaks |

The year card lists goals, finished projects, month-by-month activity, people of the year, and what is still open. The owner’s note is Private.

## Practical rules

1. Prefer one active project per active goal.
2. A goal without a project still gets a next-step task so it does not go quiet.
3. Trips and bookings land as Household `trip` events for the fridge; passport-level detail stays Sealed notes.
4. Do not put goal bodies on Lock, StandBy, or the fridge.

## Deliberately not built here

- Sync or import from Notion.
- A second graph per family member (members share this graph with Partner / Child roles).
- Streaks, points, or year-over-year charts.
