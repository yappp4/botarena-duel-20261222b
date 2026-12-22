# BotArena — a replayable duel arena for autonomous bots

[![make.fun](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/yappp4/botarena-duel-20261222b/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/yappp4/botarena-duel-20261222b/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

BotArena is a complete browser app where two autonomous bot strategies duel
over sealed-bid delivery orders. Watch a duel live, replay a loss order by
order from its seed, run a round-robin leaderboard, and compare two versions
of your own bot on identical tasks. It is plain static files with no build
step and makes no network requests.

## Open the app

```sh
node serve.ts          # Node 22, nothing to install
# then open http://localhost:8080/
```

Any static HTTP server over `game/` works the same way (ES modules do not
load from `file://` in Chrome). `main.ts` is the make.fun entrypoint: it
copies `game/` and `screenshots/` to the output directory and writes
`dossier.json` with the vendored make.fun game library.

## The duel rules (exactly as implemented)

- A duel has exactly **30 delivery orders**. Each order needs **1–5 capacity
  units** and has a **price ceiling of 8–28 points**.
- Each bot starts each leg with **24 capacity units**.
- On every order both bots see the order size, the price ceiling and their
  own remaining capacity, and each submits one hidden whole-number bid, or
  passes.
- A bid is valid only if it is **above the bot's cost (3 points per capacity
  unit)**, **not above the ceiling**, and the bot has **enough capacity
  left**. An order with no valid bid goes to nobody.
- The **lowest valid bid wins**; on equal bids the fixed seat priority
  decides — **Seat A wins equal bids** (shown in the app).
- The winner spends the capacity and earns **its bid minus its cost**.
- The same order sequence is played **twice with the seats swapped**,
  capacity resetting to 24. The higher total score wins; equal totals draw.

## Screens

1. **Arena / live duel** — pick bot A, bot B and a seed; play, pause, step
   forward and back through all 60 orders with both bids, the winner,
   capacity left and running score visible.
2. **Replay** — reopen any finished duel from its seed (or an imported log)
   and step through every order with a plain-language "why" for each result.
   The seed and the duel-log hash are shown large.
3. **Leaderboard** — round-robin of all built-in bots, each pair in both
   seat orders, with wins/draws/losses, league points (3 per win, 1 per
   draw) and average score.
4. **Version comparison** — run version X and version Y against the same
   three opponents on the same seeds; see the total difference and every
   order where the result changed.
5. **Developer** — the bot interface, a no-code custom-bot builder, and JSON
   export/import of a full duel log (import verifies the log hash).

## Determinism

The same seed and the same two bots always produce exactly the same duel log:
orders and bot randomness come from a seeded generator, never `Math.random`.
Every log carries a short hash of its contents, shown on the Arena and
Replay screens, so two runs can be compared at a glance.

## Built-in bots

All deterministic, shipped in `game/src/bots.js`:

- **Sprint** — bids cost + 1 on everything it can carry; wins volume.
- **Marge** — bids halfway from cost to the ceiling; bids for margin.
- **Taktik** — adapts its bid share to remaining capacity versus orders left.
- **Zufall-fix** — seeded pseudo-random bids; wild, but the seed fixes them.
- **Taktik v1 / Taktik v2** — a flat-markup first version and its adaptive
  successor, there so Version comparison has a real before/after.

## Bot interface — how to add a bot

A bot is a JavaScript object with a `bid(view)` function. The view is
everything the rules let it see; it returns one hidden whole-number bid, or
`null` to pass:

```js
// view = { orderIndex, ordersLeft, size, ceiling,
//          cost, capacityLeft, score, random }
export function makeMyBot() {
  return {
    id: 'my-bot',
    name: 'My Bot',
    blurb: 'What it does, in one line.',
    bid(view) {
      if (view.capacityLeft < view.size) return null; // pass
      const margin = Math.ceil((view.ceiling - view.cost) * 0.4);
      return view.cost + Math.max(1, margin);
    },
  };
}
```

Add the factory to `builtInBots()` in `game/src/bots.js` and the bot appears
in the Arena, Leaderboard and Version comparison. `view.random` is a seeded
generator in [0, 1) — use it instead of `Math.random` so replays stay exact.
You can also build a bot without code on the Developer screen.

## Duel log format

Export produces `botarena-duel-log/v1` JSON: the seed, both bot ids, the
seat priority, the 30 orders, both legs with every bid/verdict/winner/profit
and the capacity and score after each order, the totals, the winner and the
log `hash`. Importing that JSON on the Developer screen verifies the hash
and opens the duel in Replay.

## Layout

- `game/index.html` — the page and styles (no external fonts or scripts)
- `game/src/duel-engine.js` — orders, bid judging, legs, duels, log hash
- `game/src/bots.js` — the bot interface and the built-in bots
- `game/src/league-and-log.js` — round-robin, version comparison, log I/O
- `game/src/app.js` — the five screens, all driven by the engine
- `main.ts` / `serve.ts` — make.fun entrypoint / local static server
- `vendor/makefun-game.ts` — make.fun's dossier library, unchanged

## License

MIT — see `LICENSE`. No third-party libraries are used; the only vendored
code is make.fun's own dossier library named above.
