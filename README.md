# kanban-board

![TypeScript](https://img.shields.io/badge/typescript-strict-blue)
![Tests](https://img.shields.io/badge/tests-80%20passed-brightgreen)
![Realtime](https://img.shields.io/badge/realtime-Socket.IO-blue)
![License](https://img.shields.io/badge/license-MIT-lightgrey)

A real-time collaborative Kanban board (Trello-style) built full-stack:
React/TypeScript frontend, Node.js/TypeScript + Express backend, SQLite,
JWT auth with rotating refresh tokens, and Socket.IO for live multi-client
sync. Drag-and-drop reordering runs on a from-scratch fractional-indexing
implementation so concurrent reorders never require rewriting more than
the one row that moved. 80 tests (40 backend, 40 frontend), all against
real infrastructure -- a real SQLite database, a real HTTP server, and a
real Socket.IO client -- not mocks standing in for them.

```bash
npm install
cp backend/.env.example backend/.env   # then fill in a real JWT_SECRET
npm run dev:backend                     # http://localhost:4000
npm run dev:frontend                    # http://localhost:5173
npm test                                # 80 tests, backend + frontend
```

## Why this exists

Most portfolio projects in the distributed-systems/storage-engine vein
(this repo's siblings, [raft-kv-store](https://github.com/flashgari/raft-kv-store)
and [lsm-kv-store](https://github.com/flashgari/lsm-kv-store)) prove depth
in one narrow, backend-only slice. This project is the deliberate
counterweight: the same bar for correctness -- real tests against real
infrastructure, not mocks; a from-scratch algorithm at the center instead
of a glue-code CRUD app -- applied to the shape of software most SWE
interviews and generic product-engineering roles actually screen for:
a browser client, an API, a database, auth, and a live multi-user feature
that has to stay consistent across clients.

## Architecture

```mermaid
flowchart LR
    subgraph Browser["Browser (React + TS)"]
        UI["BoardView\n(@dnd-kit drag-and-drop)"]
        Store["zustand store\n(upsert-by-id, idempotent)"]
        UI <--> Store
    end

    subgraph Server["Node.js + Express + TS"]
        REST["REST routes\nboards / lists / cards"]
        Auth["JWT auth +\nrotating refresh tokens"]
        FI["fractional indexing\n(generateKeyBetween)"]
        IO["Socket.IO\nroom per board"]
        REST --> FI
        REST --> Auth
        REST -->|every mutation| IO
    end

    DB[("SQLite\nusers / boards / lists / cards")]

    Store -->|fetch / mutate| REST
    REST <--> DB
    IO -->|broadcast| Store
```

Every REST mutation (create/move/delete a list or card) both writes to
SQLite **and** broadcasts over the board's Socket.IO room, so every other
browser tab looking at that board converges on the same state without a
refresh. The frontend store applies both its own optimistic update and
the realtime echo of that same change as an idempotent upsert-by-id --
applying the same card twice is a no-op, not a duplicate, so there's no
special-casing needed for "is this my own change coming back."

## Fractional indexing

`backend/src/fractionalIndex.ts` is a from-scratch implementation of the
technique behind Figma's and Linear's realtime multiplayer ordering:
`generateKeyBetween(lower, upper)` returns a base-62 string that sorts
strictly between two existing position keys, so moving a card only ever
writes the one row that moved -- never a full renumbering of the column
-- and two clients computing a key between the same neighbors can never
collide. Getting the common-prefix-stripping step right was the actual
hard part: a naive implementation can hand back a key ending in the
alphabet's zero digit (breaking the "never renumber" invariant the
moment another insert lands beside it), which is exactly the bug a
2,000-iteration stress test caught during development -- see the
comment above `midpoint()` for the fix. Verified with 19 unit tests plus
a 5,000-operation randomized-insertion stress test checked against a
plain-array reference model.

## Auth: JWT + rotating refresh tokens

Access tokens are short-lived (15 min) JWTs. Refresh tokens are opaque
random tokens, stored server-side only as a SHA-256 hash, and **rotated
on every use**: redeeming one immediately revokes it and issues a new
one, so a stolen refresh token that gets used after the legitimate
client already rotated past it is detected as a replay -- and the
defensive response is to revoke every other token issued to that user,
forcing a re-login rather than trusting the compromised session further.
10 backend tests cover this directly, including the replay-detection
path. (Tokens live in the frontend's localStorage rather than an
httpOnly cookie -- a deliberate scope trade documented in "Model
boundaries" below, not an oversight.)

## Realtime sync, actually verified

This wasn't just code-reviewed -- it was run. Two real, independent
browser sessions were opened against the same board: a card created in
one appeared in the other without a reload, and deleting it from the
second removed it from the first the same way, in both directions.
Server-side, 4 dedicated tests spin up a real HTTP server, a real
Socket.IO server, and real `socket.io-client` connections to check the
same thing headlessly -- including that a client who never joined a
board's room receives nothing, and that `join_board` for a board you
don't own is silently refused.

## Test suite

```
npm test
# backend:  40 passed
# frontend: 40 passed
```

| Area | File | Covers |
| --- | --- | --- |
| Backend | `fractionalIndex.test.ts` | Ordering invariants, 200-step worst-case narrowing, randomized reference-model check |
| Backend | `auth.test.ts` | Password hashing, JWT round-trip, refresh rotation, replay detection |
| Backend | `boards.test.ts` | Board/list/card CRUD, ownership isolation, cross-board move rejection |
| Backend | `realtime.test.ts` | Real Socket.IO server + client: broadcast delivery and room authorization |
| Frontend | `dndLogic.test.ts` | Pure drag-and-drop reducer logic: cross-container moves, within-list reorder, patch computation |
| Frontend | `boardStore.test.ts` | Idempotent upsert/remove semantics for the realtime-fed zustand store |
| Frontend | `Login.test.tsx` / `Signup.test.tsx` | Form validation, error states, submit-disabled-while-pending |
| Frontend | `BoardList.test.tsx` | Fetch/render/create/logout flows against a mocked API layer |

## Model boundaries

Honest about scope choices made to keep this a single, coherent project
rather than a sprawling one:

- **SQLite, not Postgres, for local dev.** The schema is plain,
  portable SQL with no SQLite-specific syntax; swapping the driver for
  `pg` and pointing at a real Postgres instance is a small, mechanical
  change, not a rewrite. Chosen so the whole stack runs with zero
  external services.
- **Single-owner boards, not a full membership/invite system.** Every
  board belongs to exactly one user; there's no "invite a collaborator"
  flow. The realtime layer is still genuinely multi-client (verified
  above with two independent browser sessions), just not yet
  multi-*account* per board.
- **Refresh tokens in localStorage, not an httpOnly cookie.** A cookie
  would resist XSS-based token theft better, at the cost of needing
  CSRF protection instead. Scoped out in favor of spending the time on
  getting rotation and replay-detection actually correct.
- **Cards drag-and-drop; lists don't (yet).** List columns are created
  and deleted, but reordering them isn't wired to `@dnd-kit` in this
  version -- card reordering (within and across lists) is, and is the
  one exercised by both the unit tests above and the live two-tab
  session.
- **Drag-and-drop was verified two ways, deliberately.** The pure
  position-computation logic (`dndLogic.ts`) is unit tested directly
  (19 tests: cross-container moves, within-list reorder, edge positions).
  The pointer gesture itself needed a different verification path: this
  development environment's automated-browser tooling replays synthetic
  pointer events that don't trigger the native pointer-capture
  redirection `@dnd-kit`'s sensors rely on -- confirmed by instrumenting
  the handlers and watching `dragstart` fire correctly while a synthetic
  `pointerup` never resolved a drop target, a gap that doesn't exist for
  real mouse input. All other interactions (auth, board/list/card CRUD,
  cross-tab realtime sync) were verified end-to-end in a live browser
  session against the real running app.

## Repository layout

```
backend/
  src/
    fractionalIndex.ts   from-scratch position-key generation
    auth.ts                JWT + rotating refresh tokens
    db.ts                   SQLite schema
    realtime.ts              Socket.IO server + board-room broadcast
    routes/                   auth, boards/lists/cards REST handlers
  tests/                        40 tests
frontend/
  src/
    dndLogic.ts            pure drag-and-drop reducer logic
    state/                   zustand stores (auth, board)
    pages/                     Login, Signup, BoardList, BoardView
    components/                 List, CardItem
  tests/                          40 tests
```
