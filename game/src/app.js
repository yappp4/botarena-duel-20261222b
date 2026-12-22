// BotArena app: Arena (live duel), Replay, Leaderboard, Version compare and
// Developer screens — every screen driven by the real duel engine in
// duel-engine.js, the bots in bots.js and the league/log tools in
// league-and-log.js. No network requests; everything runs from these files.

import { runDuel, explainOrder, SEAT_PRIORITY, START_CAPACITY } from './duel-engine.js';
import { builtInBots, makeCustomBot } from './bots.js';
import { runRoundRobinLeaderboard, compareBotVersions, exportDuelLogJson, importDuelLogJson } from './league-and-log.js';

const params = new URLSearchParams(location.search);
const bots = builtInBots();
const botById = (id) => bots.find((bot) => bot.id === id) || bots[0];
const nameOf = (id) => (bots.find((bot) => bot.id === id)?.name || id || 'nobody');
const esc = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const el = (id) => document.getElementById(id);

const state = {
  arena: { a: params.get('a') || 'taktik', b: params.get('b') || 'marge', seed: params.get('seed') || 'arena-42', cursor: 0, playing: false, timer: null, log: null },
  replay: { a: params.get('a') || 'taktik', b: params.get('b') || 'marge', seed: params.get('seed') || 'arena-42', cursor: 41, log: null, imported: false },
  leagueSeed: params.get('league') || 'league-7',
  compare: { x: 'taktik-v1', y: 'taktik-v2', seeds: '101, 202, 303' },
};
state.arena.cursor = Math.min(60, Math.max(0, Number(params.get('step') || 17) || 0));
state.replay.cursor = Math.min(60, Math.max(1, Number(params.get('rstep') || 41) || 41));

function botOptions(selected) {
  return bots.map((bot) => `<option value="${bot.id}" ${bot.id === selected ? 'selected' : ''}>${esc(bot.name)}</option>`).join('');
}

function flatEvents(log) {
  const flat = [];
  for (const leg of log.legs) {
    for (const event of leg.events) flat.push({ ...event, leg: leg.leg, seatAId: leg.seatA, seatBId: leg.seatB });
  }
  return flat;
}

/** Running duel totals per bot id after `cursor` revealed events. */
function runningTotals(log, cursor) {
  const totals = { [log.botA]: 0, [log.botB]: 0 };
  for (const event of flatEvents(log).slice(0, cursor)) {
    if (event.winner) totals[event.winner] += event.profit;
  }
  return totals;
}

function botCard(log, event, seat) {
  const botId = seat === 'A' ? event.seatAId : event.seatBId;
  const bot = botById(botId);
  const bid = seat === 'A' ? event.bidSeatA : event.bidSeatB;
  const valid = seat === 'A' ? event.validSeatA : event.validSeatB;
  const reason = seat === 'A' ? event.reasonSeatA : event.reasonSeatB;
  const capacity = event.capacityAfter[seat === 'A' ? 0 : 1];
  const legScore = event.scoreAfter[seat === 'A' ? 0 : 1];
  const won = event.winnerSeat === seat;
  return `<div class="botcard ${seat.toLowerCase()} ${won ? 'winner' : ''}">
    <div class="seat">Seat ${seat}${seat === 'A' ? ' · tie priority' : ''}</div>
    <div class="botname">${esc(bot.name)}</div>
    <div class="blurb">${esc(bot.blurb)}</div>
    <div class="bid">${bid === null ? 'PASS' : bid}<small> ${bid === null ? '' : 'points bid'}</small></div>
    <div class="verdict ${valid ? 'ok' : 'bad'}">${won ? `★ WINS ORDER · +${event.profit} profit` : valid ? 'valid bid — outbid' : `no valid bid (${esc(reason)})`}</div>
    <div class="meter"><i style="width:${(capacity / START_CAPACITY) * 100}%"></i></div>
    <div class="statrow"><span>Capacity left</span><b>${capacity} / ${START_CAPACITY}</b></div>
    <div class="statrow"><span>Leg score</span><b>${legScore}</b></div>
  </div>`;
}

function stageHtml(log, cursor) {
  const events = flatEvents(log);
  const shown = Math.max(1, cursor);
  const event = events[shown - 1];
  const totals = runningTotals(log, cursor);
  const legEvents = events.filter((e) => e.leg === event.leg);
  const dots = legEvents.map((e) => {
    const globalIndex = (e.leg - 1) * 30 + e.order + 1;
    const cls = globalIndex > cursor ? '' : e.winnerSeat === 'A' ? 'a' : e.winnerSeat === 'B' ? 'b' : 'none';
    return `<div class="dot ${cls} ${globalIndex === cursor ? 'now' : ''}" data-jump="${globalIndex}" title="Order ${e.order + 1}">${e.order + 1}</div>`;
  }).join('');
  const winnerText = cursor === 0
    ? 'Press play — both bots bid in secret, then bids are revealed.'
    : event.winner
      ? `${esc(nameOf(event.winner))} takes order ${event.order + 1} · +${event.profit} points`
      : `Order ${event.order + 1} goes to nobody — no valid bid`;
  const finalText = cursor >= 60
    ? `<div class="winnerline">${log.winner ? `🏆 ${esc(nameOf(log.winner))} wins the duel ${log.totals[log.botA]}–${log.totals[log.botB]}` : `Draw ${log.totals[log.botA]}–${log.totals[log.botB]}`}</div>`
    : '';
  return `
  <div class="stage">
    ${botCard(log, event, 'A')}
    <div class="card ordercard">
      <div class="orderno">Leg ${event.leg} of 2 · seats ${event.leg === 1 ? 'as picked' : 'swapped'} · Order ${event.order + 1} / 30</div>
      <div class="ordersize">${event.size} unit${event.size === 1 ? '' : 's'}</div>
      <div class="ordermeta">price ceiling <b>${event.ceiling}</b> · cost <b>${event.cost}</b> (3/unit)</div>
      <div class="ordermeta">valid bid: above ${event.cost}, at most ${event.ceiling}, capacity permitting</div>
      <div class="winnerline">${winnerText}</div>
      ${finalText}
      <div class="statrow"><span>${esc(nameOf(log.botA))} total</span><b>${totals[log.botA]}</b></div>
      <div class="statrow"><span>${esc(nameOf(log.botB))} total</span><b>${totals[log.botB]}</b></div>
    </div>
    ${botCard(log, event, 'B')}
  </div>
  <div class="dots" aria-label="Orders in this leg">${dots}</div>`;
}

function rulesStrip() {
  return `<div class="rules">
    <span class="rule"><b>30</b> orders · size 1–5 · ceiling 8–28</span>
    <span class="rule">each bot starts <b>24</b> capacity, reset each leg</span>
    <span class="rule">lowest valid bid wins · <b>${esc(SEAT_PRIORITY)}</b></span>
    <span class="rule">winner earns <b>bid − cost</b> (3/unit)</span>
    <span class="rule">same orders twice, <b>seats swapped</b> · higher total wins</span>
  </div>`;
}

function renderArena() {
  const s = state.arena;
  s.log = runDuel(botById(s.a), botById(s.b), s.seed);
  el('screen-arena').innerHTML = `
    <div class="controls card">
      <div><label for="arena-a">Bot A</label><select id="arena-a">${botOptions(s.a)}</select></div>
      <div><label for="arena-b">Bot B</label><select id="arena-b">${botOptions(s.b)}</select></div>
      <div><label for="arena-seed">Seed</label><input type="text" id="arena-seed" value="${esc(s.seed)}" size="14"></div>
      <button class="action" id="arena-new">New duel</button>
      <div class="seedhash med">seed ${esc(s.log.seed)} · log #${s.log.hash}</div>
    </div>
    ${rulesStrip()}
    <div id="arena-stage">${stageHtml(s.log, s.cursor)}</div>
    <div class="transport">
      <button class="ghost" id="arena-back">⏮ Back</button>
      <button class="action" id="arena-play">${s.playing ? '⏸ Pause' : '▶ Play'}</button>
      <button class="ghost" id="arena-step">Step ⏭</button>
      <input type="range" id="arena-scrub" min="0" max="60" value="${s.cursor}" aria-label="Duel progress">
      <span class="dim"><b>${s.cursor}</b> / 60 orders revealed</span>
      <span class="spacer"></span>
      <button class="ghost" id="arena-to-replay">Open in Replay →</button>
    </div>
    <p class="note">Both bots bid in secret on every order; the arena reveals both bids, the winner,
    capacity left and the running score. Deterministic: seed <b>${esc(s.log.seed)}</b> with these bots
    always produces log <b>#${s.log.hash}</b>.</p>`;
  const refresh = () => { el('arena-stage').innerHTML = stageHtml(s.log, s.cursor); bindDots('arena'); };
  const stop = () => { s.playing = false; clearInterval(s.timer); const b = el('arena-play'); if (b) b.textContent = '▶ Play'; };
  el('arena-new').onclick = () => {
    stop();
    s.a = el('arena-a').value; s.b = el('arena-b').value;
    if (s.a === s.b) s.b = bots.find((bot) => bot.id !== s.a).id;
    s.seed = el('arena-seed').value.trim() || 'arena-42'; s.cursor = 0;
    renderArena();
  };
  el('arena-step').onclick = () => { stop(); s.cursor = Math.min(60, s.cursor + 1); renderArenaKeep(); };
  el('arena-back').onclick = () => { stop(); s.cursor = Math.max(0, s.cursor - 1); renderArenaKeep(); };
  el('arena-scrub').oninput = (e) => { stop(); s.cursor = Number(e.target.value); refresh(); syncTransport(); };
  el('arena-play').onclick = () => {
    if (s.playing) { stop(); return; }
    if (s.cursor >= 60) s.cursor = 0;
    s.playing = true; el('arena-play').textContent = '⏸ Pause';
    s.timer = setInterval(() => {
      s.cursor += 1;
      if (s.cursor >= 60) { s.cursor = 60; stop(); }
      refresh(); syncTransport();
    }, 750);
  };
  el('arena-to-replay').onclick = () => {
    state.replay = { a: s.a, b: s.b, seed: s.seed, cursor: Math.max(1, s.cursor), log: null, imported: false };
    showScreen('replay');
  };
  function syncTransport() {
    const scrub = el('arena-scrub'); if (scrub) scrub.value = s.cursor;
    const label = document.querySelector('#screen-arena .transport .dim');
    if (label) label.innerHTML = `<b>${s.cursor}</b> / 60 orders revealed`;
  }
  function renderArenaKeep() { refresh(); syncTransport(); }
  bindDots('arena');
}

function bindDots(which) {
  document.querySelectorAll(`#screen-${which} .dot`).forEach((dot) => {
    dot.onclick = () => {
      state[which].cursor = Number(dot.dataset.jump);
      if (which === 'arena') renderArena(); else renderReplay();
    };
  });
}

function renderReplay() {
  const s = state.replay;
  if (!s.log) s.log = runDuel(botById(s.a), botById(s.b), s.seed);
  const log = s.log;
  const events = flatEvents(log);
  const event = events[Math.max(1, s.cursor) - 1];
  const rows = events.slice(0, s.cursor).map((e) => `<tr>
    <td>L${e.leg} · #${e.order + 1}</td><td>${e.size}u</td><td>${e.ceiling}</td>
    <td>${e.bidSeatA ?? 'pass'}</td><td>${e.bidSeatB ?? 'pass'}</td>
    <td>${e.winner ? esc(nameOf(e.winner)) : 'nobody'}</td><td>${e.winner ? `+${e.profit}` : '—'}</td>
    <td>${e.capacityAfter[0]} / ${e.capacityAfter[1]}</td></tr>`).join('');
  el('screen-replay').innerHTML = `
    <div class="controls card">
      <div><label for="replay-a">Bot A</label><select id="replay-a">${botOptions(s.a)}</select></div>
      <div><label for="replay-b">Bot B</label><select id="replay-b">${botOptions(s.b)}</select></div>
      <div><label for="replay-seed">Replay from seed</label><input type="text" id="replay-seed" value="${esc(s.seed)}" size="14"></div>
      <button class="action" id="replay-load">Load duel</button>
      <span class="dim">${s.imported ? 'Showing an imported duel log (hash verified).' : 'Rebuilt from the seed by the engine — identical every time.'}</span>
    </div>
    <div class="seedhash big">seed ${esc(log.seed)} · log #${log.hash}</div>
    <div style="height:14px"></div>
    <div id="replay-stage">${stageHtml(log, s.cursor)}</div>
    <div class="transport">
      <button class="ghost" id="replay-back">⏮ Back</button>
      <button class="ghost" id="replay-step">Step ⏭</button>
      <input type="range" id="replay-scrub" min="1" max="60" value="${s.cursor}" aria-label="Replay position">
      <span class="dim">order <b>${s.cursor}</b> / 60 · final ${log.totals[log.botA]}–${log.totals[log.botB]}${log.winner ? ` · ${esc(nameOf(log.winner))} wins` : ' · draw'}</span>
    </div>
    <div class="why"><b>Why:</b> ${esc(explainOrder(event, nameOf))}</div>
    <h3>Order log up to here</h3>
    <div class="card scroll"><table>
      <tr><th>Order</th><th>Size</th><th>Ceiling</th><th>Seat A bid</th><th>Seat B bid</th><th>Winner</th><th>Profit</th><th>Capacity A / B</th></tr>
      ${rows}
    </table></div>`;
  el('replay-load').onclick = () => {
    s.a = el('replay-a').value; s.b = el('replay-b').value;
    if (s.a === s.b) s.b = bots.find((bot) => bot.id !== s.a).id;
    s.seed = el('replay-seed').value.trim() || 'arena-42';
    s.log = null; s.imported = false; s.cursor = 1;
    renderReplay();
  };
  el('replay-step').onclick = () => { s.cursor = Math.min(60, s.cursor + 1); renderReplay(); };
  el('replay-back').onclick = () => { s.cursor = Math.max(1, s.cursor - 1); renderReplay(); };
  el('replay-scrub').oninput = (e) => { s.cursor = Number(e.target.value); renderReplay(); };
  bindDots('replay');
}

function renderLeaderboard() {
  const { rows, duels } = runRoundRobinLeaderboard(bots, state.leagueSeed);
  const body = rows.map((row, i) => `<tr class="${i === 0 ? 'lead' : ''}">
    <td>${i + 1}. <b>${esc(row.name)}</b></td><td>${row.played}</td><td>${row.wins}</td>
    <td>${row.draws}</td><td>${row.losses}</td><td><b>${row.points}</b></td>
    <td>${row.averageScore.toFixed(1)}</td></tr>`).join('');
  const duelRows = duels.map((log) => `<tr>
    <td>${esc(nameOf(log.botA))} vs ${esc(nameOf(log.botB))}</td>
    <td>${log.totals[log.botA]}–${log.totals[log.botB]}</td>
    <td>${log.winner ? esc(nameOf(log.winner)) : 'draw'}</td><td>#${log.hash}</td></tr>`).join('');
  el('screen-leaderboard').innerHTML = `
    <div class="controls card">
      <div><label for="league-seed">League seed</label><input type="text" id="league-seed" value="${esc(state.leagueSeed)}" size="14"></div>
      <button class="action" id="league-run">Run round-robin</button>
      <span class="dim">Every pair duels in <b>both seat orders</b> · 3 league points per win, 1 per draw · ${duels.length} duels, all from the engine.</span>
    </div>
    <div class="grid2">
      <div class="card"><h2>🏆 Leaderboard</h2><table>
        <tr><th>Bot</th><th>Played</th><th>W</th><th>D</th><th>L</th><th>League pts</th><th>Avg score</th></tr>
        ${body}</table>
        <p class="note">Average score is the mean duel total (both legs). Change the league seed and the whole table replays deterministically.</p>
      </div>
      <div class="card"><h2>Every duel</h2><div class="scroll"><table>
        <tr><th>Pairing (named first)</th><th>Total</th><th>Winner</th><th>Log hash</th></tr>
        ${duelRows}</table></div>
      </div>
    </div>`;
  el('league-run').onclick = () => {
    state.leagueSeed = el('league-seed').value.trim() || 'league-7';
    renderLeaderboard();
  };
}

function renderCompare() {
  const c = state.compare;
  const opponents = ['sprint', 'marge', 'zufall-fix'].map(botById);
  const seeds = c.seeds.split(',').map((s) => s.trim()).filter(Boolean);
  const result = compareBotVersions(botById(c.x), botById(c.y), opponents, seeds.length ? seeds : ['101']);
  const perOpponent = result.perOpponent.map((row) => `<tr>
    <td>vs ${esc(row.opponent)}</td><td>${row.totalX}</td><td>${row.totalY}</td>
    <td class="${row.diff >= 0 ? 'diffpos' : 'diffneg'}">${row.diff >= 0 ? '+' : ''}${row.diff}</td></tr>`).join('');
  const changed = result.changedOrders.slice(0, 14).map((row) => `<tr>
    <td>${esc(row.opponent)}</td><td>${esc(row.seed)}</td><td>L${row.leg} #${row.order}</td>
    <td>${row.size}u · ceil ${row.ceiling}</td><td>${esc(row.resultX)}</td><td>${esc(row.resultY)}</td></tr>`).join('');
  el('screen-compare').innerHTML = `
    <div class="controls card">
      <div><label for="cmp-x">Version X</label><select id="cmp-x">${botOptions(c.x)}</select></div>
      <div><label for="cmp-y">Version Y</label><select id="cmp-y">${botOptions(c.y)}</select></div>
      <div><label for="cmp-seeds">Same seeds for both</label><input type="text" id="cmp-seeds" value="${esc(c.seeds)}" size="18"></div>
      <button class="action" id="cmp-run">Compare versions</button>
      <span class="dim">Both versions face the <b>same three opponents</b> (Sprint, Marge, Zufall-fix) on the <b>same seeds</b>.</span>
    </div>
    <div class="grid2">
      <div class="card"><h2>${esc(nameOf(c.x))} → ${esc(nameOf(c.y))}</h2><table>
        <tr><th>Opponent</th><th>${esc(nameOf(c.x))} total</th><th>${esc(nameOf(c.y))} total</th><th>Difference</th></tr>
        ${perOpponent}
        <tr class="lead"><td>All opponents</td><td>${result.totalX}</td><td>${result.totalY}</td>
        <td class="${result.diff >= 0 ? 'diffpos' : 'diffneg'}">${result.diff >= 0 ? '+' : ''}${result.diff}</td></tr>
        </table>
        <p class="note">${result.changedOrders.length} orders changed result between the two versions
        across ${seeds.length * opponents.length} paired duels. Identical tasks, so every difference is the bot, not the draw.</p>
      </div>
      <div class="card"><h2>Orders where the result changed</h2><div class="scroll"><table>
        <tr><th>Opponent</th><th>Seed</th><th>Order</th><th>Task</th><th>${esc(nameOf(c.x))}</th><th>${esc(nameOf(c.y))}</th></tr>
        ${changed || '<tr><td colspan="6">No order changed — the versions played identically.</td></tr>'}
        </table></div>
      </div>
    </div>`;
  el('cmp-run').onclick = () => {
    c.x = el('cmp-x').value; c.y = el('cmp-y').value; c.seeds = el('cmp-seeds').value;
    renderCompare();
  };
}

function renderDeveloper() {
  const log = state.arena.log || runDuel(botById(state.arena.a), botById(state.arena.b), state.arena.seed);
  el('screen-developer').innerHTML = `
    <div class="grid2">
      <div class="card"><h2>Bot interface</h2>
        <p class="note">A bot is a JavaScript object with a <b>bid(view)</b> function. It receives only what
        the rules let it see and returns one hidden whole-number bid — or <b>null</b> to pass.
        The engine rejects bids at or below cost, above the ceiling, or beyond remaining capacity.</p>
        <pre>// view = { orderIndex, ordersLeft, size, ceiling,
//          cost, capacityLeft, score, random }
export const myBot = {
  id: 'my-bot',
  name: 'My Bot',
  blurb: 'What it does, in one line.',
  bid(view) {
    if (view.capacityLeft &lt; view.size) return null; // pass
    const margin = Math.ceil((view.ceiling - view.cost) * 0.4);
    return view.cost + Math.max(1, margin);
  },
};
// Add it to builtInBots() in game/src/bots.js and it
// appears in the Arena, Leaderboard and Compare.</pre>
        <h3>Build a bot without code</h3>
        <div class="controls">
          <div><label for="custom-name">Name</label><input type="text" id="custom-name" value="My Bot" size="12"></div>
          <div><label for="custom-margin">Bid position cost→ceiling %</label><input type="number" id="custom-margin" value="35" min="1" max="100"></div>
          <div><label for="custom-min">Min margin</label><input type="number" id="custom-min" value="3" min="1" max="20"></div>
          <div><label for="custom-max">Max order size</label><input type="number" id="custom-max" value="5" min="1" max="5"></div>
          <button class="action" id="custom-add">Add bot &amp; duel it</button>
        </div>
        <p class="note" id="custom-note">Custom bots join every screen immediately and stay deterministic.</p>
      </div>
      <div class="card"><h2>Duel log export / import</h2>
        <p class="note">The full duel log as JSON — seed, orders, both legs, every bid, totals and the log hash.
        Import verifies the hash, so a changed log is refused.</p>
        <label for="export-json">Export — current arena duel (seed ${esc(log.seed)}, #${log.hash})</label>
        <textarea id="export-json" readonly>${esc(exportDuelLogJson(log))}</textarea>
        <div class="transport">
          <button class="ghost" id="export-download">⬇ Download duel-log.json</button>
          <button class="ghost" id="export-copy">Copy JSON</button>
        </div>
        <label for="import-json">Import — paste a duel log</label>
        <textarea id="import-json" placeholder='{"format":"botarena-duel-log/v1", …}'></textarea>
        <div class="transport">
          <button class="action" id="import-load">Import &amp; open replay</button>
          <span class="dim" id="import-note"></span>
        </div>
      </div>
    </div>`;
  el('export-download').onclick = () => {
    const blob = new Blob([exportDuelLogJson(log)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `botarena-duel-${log.seed}-${log.hash}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  };
  el('export-copy').onclick = async () => {
    try { await navigator.clipboard.writeText(exportDuelLogJson(log)); el('export-copy').textContent = 'Copied ✓'; }
    catch { el('export-json').select(); }
  };
  el('import-load').onclick = () => {
    try {
      const imported = importDuelLogJson(el('import-json').value);
      state.replay = { a: imported.botA, b: imported.botB, seed: imported.seed, cursor: 1, log: imported, imported: true };
      showScreen('replay');
    } catch (error) {
      el('import-note').textContent = `Import refused: ${error.message}`;
    }
  };
  el('custom-add').onclick = () => {
    const bot = makeCustomBot({
      name: el('custom-name').value,
      marginShare: Math.min(1, Math.max(0.01, Number(el('custom-margin').value || 35) / 100)),
      minMargin: Number(el('custom-min').value || 3),
      maxSize: Number(el('custom-max').value || 5),
    });
    const existing = bots.findIndex((b) => b.id === bot.id);
    if (existing >= 0) bots[existing] = bot; else bots.push(bot);
    state.arena.a = bot.id; state.arena.cursor = 0;
    showScreen('arena');
  };
}

const renderers = {
  arena: renderArena,
  replay: renderReplay,
  leaderboard: renderLeaderboard,
  compare: renderCompare,
  developer: renderDeveloper,
};

function showScreen(name) {
  document.querySelectorAll('#tabs button').forEach((button) => {
    button.classList.toggle('active', button.dataset.screen === name);
  });
  document.querySelectorAll('.screen').forEach((section) => {
    section.classList.toggle('active', section.id === `screen-${name}`);
  });
  renderers[name]();
}

document.querySelectorAll('#tabs button').forEach((button) => {
  button.onclick = () => showScreen(button.dataset.screen);
});

showScreen(params.get('screen') in renderers ? params.get('screen') : 'arena');
