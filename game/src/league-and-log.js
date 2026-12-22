// Leaderboard (round-robin), version comparison, and duel-log export/import.
// Everything here runs the real duel engine; nothing is hard-coded.

import { runDuel, duelLogHash } from './duel-engine.js';

/**
 * Round-robin leaderboard: every pair of bots duels in both seat orders
 * (bot X named first, then bot Y named first) on seeds derived from the
 * league seed. League points: 3 per duel win, 1 per draw. Average score is
 * the bot's mean duel total.
 */
export function runRoundRobinLeaderboard(bots, leagueSeed) {
  const table = new Map(bots.map((bot) => [bot.id, {
    id: bot.id, name: bot.name, played: 0, wins: 0, draws: 0, losses: 0, points: 0, scoreSum: 0,
  }]));
  const duels = [];
  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      for (const [first, second] of [[bots[i], bots[j]], [bots[j], bots[i]]]) {
        const seed = `${leagueSeed}:${first.id}-vs-${second.id}`;
        const log = runDuel(first, second, seed);
        duels.push(log);
        const rowFirst = table.get(first.id);
        const rowSecond = table.get(second.id);
        rowFirst.played += 1;
        rowSecond.played += 1;
        rowFirst.scoreSum += log.totals[first.id];
        rowSecond.scoreSum += log.totals[second.id];
        if (log.winner === null) {
          rowFirst.draws += 1; rowSecond.draws += 1;
          rowFirst.points += 1; rowSecond.points += 1;
        } else if (log.winner === first.id) {
          rowFirst.wins += 1; rowSecond.losses += 1; rowFirst.points += 3;
        } else {
          rowSecond.wins += 1; rowFirst.losses += 1; rowSecond.points += 3;
        }
      }
    }
  }
  const rows = [...table.values()].map((row) => ({
    ...row,
    averageScore: row.played ? row.scoreSum / row.played : 0,
  }));
  rows.sort((a, b) => b.points - a.points || b.averageScore - a.averageScore || a.name.localeCompare(b.name));
  return { rows, duels };
}

/**
 * Version comparison: version X and version Y each duel the same three
 * opponents on the same seeds. Reports both totals per opponent, the overall
 * difference, and every order where the candidate's result changed between
 * the X duel and the Y duel (won/lost/passed, or a different profit).
 */
export function compareBotVersions(versionX, versionY, opponents, seeds) {
  const perOpponent = [];
  const changedOrders = [];
  let totalX = 0;
  let totalY = 0;
  for (const opponent of opponents) {
    let sumX = 0;
    let sumY = 0;
    for (const seed of seeds) {
      const logX = runDuel(versionX, opponent, seed);
      const logY = runDuel(versionY, opponent, seed);
      sumX += logX.totals[versionX.id];
      sumY += logY.totals[versionY.id];
      for (let leg = 0; leg < 2; leg++) {
        for (let k = 0; k < logX.legs[leg].events.length; k++) {
          const ex = logX.legs[leg].events[k];
          const ey = logY.legs[leg].events[k];
          const wonX = ex.winner === versionX.id;
          const wonY = ey.winner === versionY.id;
          const profitX = wonX ? ex.profit : 0;
          const profitY = wonY ? ey.profit : 0;
          if (wonX !== wonY || profitX !== profitY) {
            changedOrders.push({
              opponent: opponent.name,
              seed: String(seed),
              leg: leg + 1,
              order: ex.order + 1,
              size: ex.size,
              ceiling: ex.ceiling,
              resultX: wonX ? `won +${profitX}` : ex.winner === opponent.id ? 'lost' : 'nobody',
              resultY: wonY ? `won +${profitY}` : ey.winner === opponent.id ? 'lost' : 'nobody',
            });
          }
        }
      }
    }
    perOpponent.push({ opponent: opponent.name, totalX: sumX, totalY: sumY, diff: sumY - sumX });
    totalX += sumX;
    totalY += sumY;
  }
  return { perOpponent, totalX, totalY, diff: totalY - totalX, changedOrders };
}

/** Export a duel log as pretty JSON text (the full log, hash included). */
export function exportDuelLogJson(log) {
  return JSON.stringify(log, null, 2);
}

/**
 * Import a duel log from JSON text. Validates the format tag, the 30 orders,
 * both legs of 30 events and the log hash; throws with a readable message.
 * Returns the log, ready to step through on the replay screen.
 */
export function importDuelLogJson(text) {
  let log;
  try {
    log = JSON.parse(text);
  } catch {
    throw new Error('That is not valid JSON.');
  }
  if (!log || log.format !== 'botarena-duel-log/v1') throw new Error('Missing format "botarena-duel-log/v1".');
  if (!Array.isArray(log.orders) || log.orders.length !== 30) throw new Error('A duel log holds exactly 30 orders.');
  if (!Array.isArray(log.legs) || log.legs.length !== 2) throw new Error('A duel log holds two legs (seats swapped).');
  for (const leg of log.legs) {
    if (!Array.isArray(leg.events) || leg.events.length !== 30) throw new Error('Each leg holds 30 order events.');
  }
  const { hash, ...withoutHash } = log;
  if (typeof hash !== 'string' || duelLogHash(withoutHash) !== hash) {
    throw new Error('Log hash does not match the log contents — the file was changed.');
  }
  return log;
}
