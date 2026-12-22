// The bot interface and the built-in reference bots (all deterministic).
//
// A bot is a plain object { id, name, blurb, bid(view) }. bid(view) returns one
// hidden whole-number bid, or null to pass. The view is everything a bot may
// see: { orderIndex, ordersLeft, size, ceiling, cost, capacityLeft, score,
// random } — the order size, the price ceiling and its own remaining capacity,
// plus orders left, its own score and a seeded random() in [0, 1) so a bot can
// be pseudo-random yet replayable. A bid counts only above cost, at or under
// the ceiling, with enough capacity left; the engine enforces that.

/** Clamp a wanted bid into the valid window, or pass when no valid bid exists. */
export function bidWithinRules(view, wanted) {
  if (view.capacityLeft < view.size) return null;
  const lowest = view.cost + 1;
  if (lowest > view.ceiling) return null;
  return Math.max(lowest, Math.min(view.ceiling, Math.round(wanted)));
}

/** Sprint: bids just above cost to win volume, whatever the margin. */
export function makeSprintBot() {
  return {
    id: 'sprint',
    name: 'Sprint',
    blurb: 'Bids cost + 1 on everything it can carry. Wins volume, thin margin.',
    bid(view) {
      return bidWithinRules(view, view.cost + 1);
    },
  };
}

/** Marge: bids for margin — halfway between cost and the ceiling, never cheap. */
export function makeMargeBot() {
  return {
    id: 'marge',
    name: 'Marge',
    blurb: 'Bids halfway from cost to ceiling; passes when the margin is under 4.',
    bid(view) {
      if (view.ceiling - view.cost < 4) return null;
      return bidWithinRules(view, view.cost + Math.ceil((view.ceiling - view.cost) / 2));
    },
  };
}

/** Taktik v1: an early version — fixed markup, ignores the clock. */
export function makeTaktikV1Bot() {
  return {
    id: 'taktik-v1',
    name: 'Taktik v1',
    blurb: 'Version 1: a flat cost + 3 markup on every order it can carry.',
    bid(view) {
      return bidWithinRules(view, view.cost + 3);
    },
  };
}

/**
 * Taktik v2: adapts to remaining capacity and orders left. Capacity is the
 * scarce resource (24 units for 30 orders), so it prices each unit by how
 * much capacity is left per order still to come: tight capacity bids high
 * (only fat orders), spare capacity late bids low (use it or lose it).
 */
export function makeTaktikV2Bot() {
  return {
    id: 'taktik-v2',
    name: 'Taktik v2',
    blurb: 'Version 2: prices capacity against orders left; spends spare capacity late.',
    bid(view) {
      const capacityPerOrder = view.capacityLeft / Math.max(1, view.ordersLeft);
      const headroom = view.ceiling - view.cost;
      if (headroom < 1) return null;
      let share;
      if (capacityPerOrder < 0.55) share = 0.72;
      else if (capacityPerOrder < 0.85) share = 0.5;
      else if (capacityPerOrder < 1.2) share = 0.34;
      else share = 0.16;
      if (view.ordersLeft <= 4 && view.capacityLeft >= view.size) share = Math.min(share, 0.12);
      if (view.size >= 4 && capacityPerOrder < 0.7 && headroom < 6) return null;
      return bidWithinRules(view, view.cost + Math.max(1, Math.round(headroom * share)));
    },
  };
}

/** Taktik: the shipped adaptive bot (same brain as v2, tuned share curve). */
export function makeTaktikBot() {
  return {
    id: 'taktik',
    name: 'Taktik',
    blurb: 'Adapts to remaining capacity and orders left; guards big orders early.',
    bid(view) {
      const capacityPerOrder = view.capacityLeft / Math.max(1, view.ordersLeft);
      const headroom = view.ceiling - view.cost;
      if (headroom < 2 && capacityPerOrder < 1) return null;
      let share = capacityPerOrder < 0.6 ? 0.66 : capacityPerOrder < 0.9 ? 0.46 : capacityPerOrder < 1.25 ? 0.3 : 0.14;
      if (view.ordersLeft <= 3) share = Math.min(share, 0.1);
      return bidWithinRules(view, view.cost + Math.max(1, Math.round(headroom * share)));
    },
  };
}

/** Zufall-fix: seeded pseudo-random bids — wild, but the seed fixes every bid. */
export function makeZufallFixBot() {
  return {
    id: 'zufall-fix',
    name: 'Zufall-fix',
    blurb: 'Seeded pseudo-random bid in the valid window; same seed, same bids.',
    bid(view) {
      if (view.random() < 0.14) return null;
      const lowest = view.cost + 1;
      if (lowest > view.ceiling || view.capacityLeft < view.size) return null;
      return lowest + Math.floor(view.random() * (view.ceiling - lowest + 1));
    },
  };
}

/** All built-in bots, in leaderboard order. */
export function builtInBots() {
  return [makeSprintBot(), makeMargeBot(), makeTaktikBot(), makeZufallFixBot(), makeTaktikV1Bot(), makeTaktikV2Bot()];
}

/**
 * Build a custom bot from the developer page form: marginShare is where
 * between cost and ceiling it bids (0 = cheapest, 1 = at the ceiling),
 * minMargin is the smallest profit it will chase, maxSize the largest order.
 */
export function makeCustomBot({ name, marginShare, minMargin, maxSize }) {
  const clean = String(name || 'Custom').trim().slice(0, 24) || 'Custom';
  return {
    id: `custom-${clean.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    name: clean,
    blurb: `Custom: bids ${Math.round(marginShare * 100)}% of the way to the ceiling, min margin ${minMargin}, max size ${maxSize}.`,
    bid(view) {
      if (view.size > maxSize) return null;
      if (view.ceiling - view.cost < minMargin) return null;
      return bidWithinRules(view, view.cost + Math.max(1, Math.round((view.ceiling - view.cost) * marginShare)));
    },
  };
}
