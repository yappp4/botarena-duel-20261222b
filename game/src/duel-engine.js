// BotArena duel engine: sealed-bid delivery orders, exactly as the brief rules them.
// A duel is 30 orders played twice with the seats swapped; capacity resets to 24
// at the start of each playing. The lowest valid bid wins; Seat A wins equal bids
// (the fixed seat priority, shown in the UI). Pure and deterministic: the same
// seed and the same two bots always produce the same duel log and the same hash.

export const ORDERS_PER_DUEL = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const SEAT_PRIORITY = 'Seat A wins equal bids';

/** Hash any seed text to a 32-bit integer (FNV-1a), so seeds can be words. */
export function seedToInt(seed) {
  let h = 0x811c9dc5;
  const text = String(seed);
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Deterministic pseudo-random generator (mulberry32) from a seed. */
export function seededRandom(seed) {
  let state = seedToInt(seed) || 1;
  return function nextRandom() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The 30 delivery orders for a seed: size 1-5 units, price ceiling 8-28 points. */
export function ordersForSeed(seed) {
  const random = seededRandom(`orders:${seed}`);
  const orders = [];
  for (let i = 0; i < ORDERS_PER_DUEL; i++) {
    orders.push({
      index: i,
      size: 1 + Math.floor(random() * 5),
      ceiling: 8 + Math.floor(random() * 21),
    });
  }
  return orders;
}

/**
 * Why a bid counts or not. A bid is valid only when it is a whole number above
 * the bot's cost (3 points per capacity unit), not above the price ceiling,
 * and the bot still has enough capacity left. Passing is always allowed.
 */
export function judgeBid(bid, order, capacityLeft) {
  if (bid === null || bid === undefined) return { valid: false, reason: 'passed' };
  if (!Number.isInteger(bid)) return { valid: false, reason: 'not a whole number' };
  if (capacityLeft < order.size) return { valid: false, reason: 'not enough capacity left' };
  if (bid <= COST_PER_UNIT * order.size) return { valid: false, reason: 'at or below cost' };
  if (bid > order.ceiling) return { valid: false, reason: 'above the price ceiling' };
  return { valid: true, reason: 'valid bid' };
}

/**
 * Play one leg: botInSeatA and botInSeatB bid on every order in sequence.
 * Each bot only sees the order size, the ceiling and its own remaining
 * capacity (plus orders left and its own score), through the bot interface.
 */
export function playLeg(botInSeatA, botInSeatB, orders, seed, legNumber) {
  const seats = [
    { bot: botInSeatA, capacity: START_CAPACITY, score: 0, random: seededRandom(`${seed}:leg${legNumber}:${botInSeatA.id}`) },
    { bot: botInSeatB, capacity: START_CAPACITY, score: 0, random: seededRandom(`${seed}:leg${legNumber}:${botInSeatB.id}`) },
  ];
  const events = orders.map((order) => {
    const bids = seats.map((seat) => {
      const view = {
        orderIndex: order.index,
        ordersLeft: ORDERS_PER_DUEL - order.index,
        size: order.size,
        ceiling: order.ceiling,
        cost: COST_PER_UNIT * order.size,
        capacityLeft: seat.capacity,
        score: seat.score,
        random: seat.random,
      };
      const bid = seat.bot.bid(view);
      return bid === undefined ? null : bid;
    });
    const verdicts = bids.map((bid, i) => judgeBid(bid, order, seats[i].capacity));
    let winnerSeat = -1;
    if (verdicts[0].valid && verdicts[1].valid) winnerSeat = bids[0] <= bids[1] ? 0 : 1;
    else if (verdicts[0].valid) winnerSeat = 0;
    else if (verdicts[1].valid) winnerSeat = 1;
    let profit = 0;
    if (winnerSeat >= 0) {
      profit = bids[winnerSeat] - COST_PER_UNIT * order.size;
      seats[winnerSeat].capacity -= order.size;
      seats[winnerSeat].score += profit;
    }
    return {
      order: order.index,
      size: order.size,
      ceiling: order.ceiling,
      cost: COST_PER_UNIT * order.size,
      bidSeatA: bids[0],
      bidSeatB: bids[1],
      validSeatA: verdicts[0].valid,
      validSeatB: verdicts[1].valid,
      reasonSeatA: verdicts[0].reason,
      reasonSeatB: verdicts[1].reason,
      winnerSeat: winnerSeat === 0 ? 'A' : winnerSeat === 1 ? 'B' : null,
      winner: winnerSeat >= 0 ? seats[winnerSeat].bot.id : null,
      profit,
      capacityAfter: [seats[0].capacity, seats[1].capacity],
      scoreAfter: [seats[0].score, seats[1].score],
    };
  });
  return {
    leg: legNumber,
    seatA: botInSeatA.id,
    seatB: botInSeatB.id,
    events,
    scores: [seats[0].score, seats[1].score],
    capacityLeft: [seats[0].capacity, seats[1].capacity],
  };
}

/** Short stable hash of a duel log (FNV-1a over its canonical JSON), 12 hex chars. */
export function duelLogHash(logWithoutHash) {
  const text = JSON.stringify(logWithoutHash);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    h1 ^= text.charCodeAt(i);
    h1 = Math.imul(h1, 0x01000193);
    h2 = Math.imul(h2 ^ text.charCodeAt(i), 0x85ebca6b);
  }
  return ((h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0')).slice(0, 12);
}

/**
 * Run a full duel: the same 30 orders twice, seats swapped, capacity reset.
 * Returns the complete duel log (the export format), totals and the winner:
 * the higher total score wins, equal totals are a draw.
 */
export function runDuel(botA, botB, seed) {
  const orders = ordersForSeed(seed);
  const leg1 = playLeg(botA, botB, orders, seed, 1);
  const leg2 = playLeg(botB, botA, orders, seed, 2);
  const totalA = leg1.scores[0] + leg2.scores[1];
  const totalB = leg1.scores[1] + leg2.scores[0];
  const log = {
    format: 'botarena-duel-log/v1',
    seed: String(seed),
    botA: botA.id,
    botB: botB.id,
    seatPriority: SEAT_PRIORITY,
    rules: { orders: ORDERS_PER_DUEL, startCapacity: START_CAPACITY, costPerUnit: COST_PER_UNIT },
    orders,
    legs: [leg1, leg2],
    totals: { [botA.id]: totalA, [botB.id]: totalB },
    winner: totalA === totalB ? null : totalA > totalB ? botA.id : botB.id,
  };
  log.hash = duelLogHash(log);
  return log;
}

/** One plain sentence on why an order was won, lost or went to nobody (replay). */
export function explainOrder(event) {
  if (!event.validSeatA && !event.validSeatB) {
    return `No valid bid (Seat A ${event.reasonSeatA}, Seat B ${event.reasonSeatB}), so the order goes to nobody.`;
  }
  if (event.validSeatA && event.validSeatB && event.bidSeatA === event.bidSeatB) {
    return `Equal bids of ${event.bidSeatA}: ${SEAT_PRIORITY.toLowerCase()}, so Seat A takes it and earns ${event.profit} (bid minus cost ${event.cost}).`;
  }
  if (event.validSeatA && event.validSeatB) {
    const low = Math.min(event.bidSeatA, event.bidSeatB);
    return `Lowest valid bid wins: ${low} beats ${Math.max(event.bidSeatA, event.bidSeatB)}, earning ${event.profit} (bid minus cost ${event.cost}).`;
  }
  const winnerBid = event.winnerSeat === 'A' ? event.bidSeatA : event.bidSeatB;
  const loserReason = event.winnerSeat === 'A' ? event.reasonSeatB : event.reasonSeatA;
  return `Only one valid bid (${winnerBid}); the other seat ${loserReason}. The winner earns ${event.profit} (bid minus cost ${event.cost}).`;
}
