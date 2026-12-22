'use strict';
// Rochasaurus Rex: a quip-off party game. Two players answer each prompt, everyone else votes.
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const P = require('./prompts');

const PORT = process.env.PORT || 4848;
const MIN_PLAYERS = Number(process.env.MIN_PLAYERS || 3);
const MAX_PLAYERS = 10;
const MAX_AUDIENCE = 100;
const GRACE_MS = Number(process.env.GRACE_MS || 1500);   // after a deadline, wait for clients to send typed drafts
const OFFLINE_WAIT_MS = Number(process.env.OFFLINE_WAIT_MS || 4000);
const TS = () => Number(process.env.TIME_SCALE || 1);   // tests speed every timer up

// seconds, before pace + TIME_SCALE
const T = { intro: 4, answer: 80, finalAnswer: 55, vote: 20, result: 7, finalVote: 30, finalResult: 11, scores: 9 };
const PACES = { chill: 1.5, normal: 1, hasty: 0.7 };
const PACKS = { family: 'Family Classics', spicy: 'Family + Hot Sauce' };
const MATCH_POOL = [0, 1000, 2000];       // points shared per matchup in round 1 / 2
const SWEEP_BONUS = [0, 250, 500];         // "EXTINCTION!" bonus for taking every vote
const STREAK_BONUS = 150;                  // "HOT STREAK!" bonus for 2+ consecutive matchup wins
const FINAL_VOTE_PTS = 400;
const FINAL_VOTES = 3;
const FINAL_FAVE_BONUS = 500;
const MAX_ANSWER = 80;
const MAX_CUSTOM_EACH = 3;
const REACT_COOLDOWN_MS = 1000;
const REACTIONS = require('./public/reactions');
const REACTION_IDS = new Set(REACTIONS.map(r => r.id));

const AVATAR_EMOJI = ['🦖','🦕','🐊','🐢','🦎','🐉','🐲','🥚','🌋','🦴','🌵','🤠','🐸','🦊','🐼','🐙','🦄','🐧'];
const AVATAR_COLORS = ['#ff6b5b','#ffb238','#ffe066','#5ad1a7','#4cc9f0','#7b8cff','#c77dff','#ff7eb6','#9bdb4d','#f4a261'];

const BOT_POOL = [
  { name: 'RexBot', emoji: '🦖', color: '#5ad1a7' },
  { name: 'T-Quip', emoji: '🦕', color: '#4cc9f0' },
  { name: 'Stego-Steve', emoji: '🐊', color: '#ffb238' },
  { name: 'Veloci-Pun', emoji: '🦎', color: '#ff6b5b' },
  { name: 'Tricera-LOL', emoji: '🐉', color: '#c77dff' },
  { name: 'Ptero-Dad', emoji: '🐲', color: '#ffe066' },
  { name: 'Bronto-Bro', emoji: '🌋', color: '#ff7eb6' },
  { name: 'Ankylo-Ace', emoji: '🥚', color: '#7b8cff' },
  { name: 'Spino-Spice', emoji: '🦴', color: '#9bdb4d' },
];

const BOT_QUIPS = [
  'Three raccoons in a trench coat',
  'A mildly aggressive goose',
  'My Wi-Fi password from 2011',
  'An expired Costco rotisserie chicken',
  'Loudly clearing your throat for 45 seconds',
  'A strongly worded Yelp review',
  'Zero regrets and a coupon for Applebee’s',
  'Aggressive jazz hands',
  'Suspiciously warm potato salad',
  'A T-Rex trying to clap',
  'Unlicensed backyard dentistry',
  'Forgetting everyone’s name simultaneously',
  'Two left Crocs in sport mode',
  'A PowerPoint with 94 slides and zero bullet points',
  'Calling tech support on speakerphone',
  'Bringing a kazoo to a serious meeting',
  'Gaslighting the smart fridge',
  'A haunted Roomba with a butter knife',
  'Accidentally replying all to the whole family',
  'Paying in loose nickels from a Ziploc bag',
  'An emotional support lawn flamingo',
  'Dramatically flipping a plastic folding table',
  'Microwaving leftover tilapia in the breakroom',
  'Giving a TED Talk nobody signed up for',
  'Sprinting in flip-flops',
  'A squirrel with suspiciously good credit',
  'Confidently giving the wrong directions',
  'Wearing sunglasses indoors to look mysterious',
  'Ordering water with seven lemon wedges',
  'A trophy for showing up 40 minutes late',
  'Pretending to read the terms and conditions',
  'A very judgmental pigeon',
  'Starting a podcast about nothing',
  'Leaving a 9-minute voicemail',
  'Trying to parallel park while everyone watches',
  'A fog machine at a quiet brunch',
  'Bringing an acoustic guitar to a trampoline park',
  'Blaming the dog when you do not own a dog',
  'A cardboard cutout of Danny DeVito',
  'Eating cereal with a fork to save time',
  'Clapping when the microwave hits zero',
  'A mystery Tupperware from the Clinton era',
  'Aggressive eye contact during karaoke',
  'A dad sneeze that shakes the drywall',
  'Calling dibs on the entire buffet',
  'An inflatable tube man with a megaphone',
  'Faking a British accent for three weeks',
  'A golden retriever who definitely ate the evidence',
  'Bringing a leaf blower to a pillow fight',
  'A motivational poster that just says "Yikes"',
  'Double-parking a shopping cart in the snack aisle',
  'High-fiving yourself in the mirror',
  'A tiny hat on an even tinier frog',
  'Telling everyone you do your own stunts',
  'A suspiciously loud velcro wallet',
  'Entering every room with finger guns',
  'A scented candle called "Wet Minivan"',
  'Taking a nap in the IKEA display bed',
  'Replacing all the family photos with dinosaurs',
  'Whispering "parkour" before stepping off a curb',
  'A slightly damp handshake',
  'An unsolicited 20-minute weather report',
  'Challenging the GPS to a duel',
  'A laser pointer and zero adult supervision',
  'Showing up in a full tuxedo to Taco Bell',
  'A bumper sticker that says "My Other Ride Is a Pterodactyl"',
  'Refusing to admit the map is upside down',
  'Trying to pay rent in Monopoly money',
  'A disco ball in the laundry room',
  'Sneezing with your eyes open like a legend',
  'A parrot that only knows embarrassing secrets',
  'Declaring yourself CEO of the group chat',
];

const app = express();
app.disable('x-powered-by');
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));
app.get(['/health', '/healthz'], (_req, res) => res.json({ ok: true, rooms: rooms.size }));
app.get(['/r/:code', '/tv', '/tv/:code'], (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

const server = http.createServer(app);
const io = new Server(server, { pingInterval: 10000, pingTimeout: 15000 });
/** @type {Map<string, any>} */
const rooms = new Map();

// ---------- helpers ----------
const CODE_CHARS = 'BCDFGHJKLMNPQRSTVWXZ';
function newCode() {
  let c;
  do { c = Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join(''); } while (rooms.has(c));
  return c;
}
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const rid = () => Math.random().toString(36).slice(2, 10);

// Optional family filter. Off by default unless the host explicitly turns it on. Length limits and HTML stripping always apply.
const BAD = /\b(f+u+c+k\w*|sh+i+t+\w*|bullshit\w*|bitch\w*|asshole\w*|ass(es)?|bastard\w*|damn\w*|goddamn\w*|hell|dick(s|head)?|cock(s)?|cunt\w*|slut\w*|whore\w*|porn\w*|nigg\w*|fag\w*|retard\w*|crap\w*|piss\w*|wtf|stfu|boob(s|ies)?|tits?|titties|penis\w*|vagina\w*|sex|sexy|horny|douche\w*|jackass|dumbass|wh0re|f\*ck|sh\*t)\b/gi;
const GRAWLIX = '#@$%&!';
function familyFilter(s) { return s.replace(BAD, (w) => Array.from(w, (_, i) => GRAWLIX[i % GRAWLIX.length]).join('')); }
function cleanLine(s, max, filter) {
  let t = String(s ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  if (filter) t = familyFilter(t);
  return t;
}
const cleanName = (s, filter = false) => cleanLine(s, 16, !!filter);
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');

/**
 * Pair prompts so that every player answers exactly 2 prompts and every prompt has exactly 2 different
 * players. Seat players around a circle; prompt i goes to seats i and i+1. Works for any n >= 3, and
 * nobody faces the same opponent twice in a round.
 */
function makePairs(ids) {
  const o = shuffle(ids); const n = o.length;
  if (n < 2) return [];
  if (n === 2) return [[o[0], o[1]]];
  return o.map((id, i) => [id, o[(i + 1) % n]]);
}

/**
 * Give each drawn prompt to one pair. Prefer a pair that does not include the author, so a player
 * does not have to answer their own prompt when any other pairing is free. Every prompt is used once.
 */
function assignPrompts(pairs, drawn) {
  const n = pairs.length;
  if (!n) return [];
  if (drawn.length !== n) return pairs.map((_, i) => drawn[Math.min(i, drawn.length - 1)]);
  const order = drawn.map((d, i) => i).sort((a, b) => (drawn[a].by ? 0 : 1) - (drawn[b].by ? 0 : 1));
  let best = null;
  let bestCost = Infinity;
  const used = new Uint8Array(n);
  const assign = new Array(n);
  function bt(k, cost) {
    if (cost >= bestCost) return;
    if (k === n) { bestCost = cost; best = assign.slice(); return; }
    const di = order[k];
    const by = drawn[di].by;
    for (let pass = 0; pass < 2; pass++) {
      for (let p = 0; p < n; p++) {
        if (used[p]) continue;
        const clash = by && pairs[p].includes(by) ? 1 : 0;
        if (pass === 0 && clash) continue;
        if (pass === 1 && !clash) continue;
        if (cost + clash >= bestCost) continue;
        used[p] = 1;
        assign[di] = p;
        bt(k + 1, cost + clash);
        used[p] = 0;
        if (bestCost === 0) return;
      }
      if (bestCost === 0) return;
    }
  }
  bt(0, 0);
  if (!best) return drawn.slice();
  const result = new Array(n);
  for (let di = 0; di < n; di++) result[best[di]] = drawn[di];
  return result;
}

// ---------- room/state ----------
function makeRoom() {
  const code = newCode();
  const r = {
    code, hostId: null, phase: 'lobby', players: new Map(), audience: new Map(), sockets: new Map(),
    settings: { pack: 'family', pace: 'normal', filter: false },
    custom: [], used: new Set(), game: null, timer: null, offlineTimer: null, botTimers: [], created: Date.now(),
  };
  rooms.set(code, r);
  return r;
}
function makeMember(data, filter) {
  const id = (data && typeof data.playerId === 'string' && /^[a-z0-9-]{8,40}$/i.test(data.playerId)) ? data.playerId : 'p' + rid() + Date.now().toString(36);
  const av = (data && data.avatar) || {};
  return {
    id, name: cleanName(data && data.name, filter) || 'Dino',
    avatar: { emoji: AVATAR_EMOJI.includes(av.emoji) ? av.emoji : AVATAR_EMOJI[0], color: AVATAR_COLORS.includes(av.color) ? av.color : AVATAR_COLORS[0] },
    socketId: null, connected: false, isBot: false, dropTimer: null,
  };
}
function makeBot(r) {
  const usedNames = new Set([...r.players.values()].map(p => p.name.toLowerCase()));
  const avail = BOT_POOL.filter(b => !usedNames.has(b.name.toLowerCase()));
  const spec = avail.length ? pick(avail) : pick(BOT_POOL);
  const name = uniqueName(r, spec.name, null);
  return {
    id: 'bot_' + rid(),
    name,
    avatar: { emoji: spec.emoji, color: spec.color },
    socketId: null,
    connected: true,
    isBot: true,
    dropTimer: null,
  };
}
const connectedPlayers = (r) => [...r.players.values()].filter(p => p.connected);
const connectedHumans = (r) => [...r.players.values()].filter(p => p.connected && !p.isBot);
const dur = (r, secs) => Math.max(200, Math.round(secs * 1000 * (PACES[r.settings.pace] || 1) * TS()));
const fixedDur = (secs) => Math.max(150, Math.round(secs * 1000 * TS()));
function clearBotTimers(r) {
  if (r.botTimers && r.botTimers.length) {
    for (const t of r.botTimers) clearTimeout(t);
    r.botTimers = [];
  }
}
function clearTimer(r) {
  if (r.timer) { clearTimeout(r.timer); r.timer = null; }
  if (r.offlineTimer) { clearTimeout(r.offlineTimer); r.offlineTimer = null; }
  clearBotTimers(r);
}
function setPhase(r, phase, ms, next) {
  clearTimer(r);
  r.phase = phase;
  const g = r.game;
  if (g) { g.duration = ms || 0; g.deadline = ms ? Date.now() + ms : 0; g.phaseId = rid(); g.phaseStartedAt = Date.now(); }
  if (ms && next) { const pid = g && g.phaseId; r.timer = setTimeout(() => { r.timer = null; if (!g || g.phaseId === pid) next(); }, ms); }
  sync(r);
}
function uniqueName(r, name, selfId) {
  const taken = new Set([...r.players.values(), ...r.audience.values()].filter(x => x.id !== selfId).map(x => x.name.toLowerCase()));
  let n = name, k = 2; while (taken.has(n.toLowerCase())) n = `${name.slice(0, 13)} ${k++}`;
  return n;
}
function nameOf(r, id) { const p = r.players.get(id) || r.audience.get(id) || (r.game && r.game.roster[id]); return p ? p.name : '???'; }

// ---------- prompts ----------
function drawPrompts(r, count, final) {
  const pool = final
    ? [...P.FINALS, ...(r.settings.pack === 'spicy' ? P.SPICY_FINALS : [])]
    : [...P.FAMILY, ...(r.settings.pack === 'spicy' ? P.SPICY : [])];
  let fresh = pool.filter(p => !r.used.has(p));
  if (fresh.length < count) { pool.forEach(p => r.used.delete(p)); fresh = pool.slice(); }
  const out = [];
  if (!final) {
    // player-written prompts (lobby or while waiting) go first, at most half a round so they spread out
    const customs = shuffle(r.custom.filter(c => !c.used));
    for (const c of customs.slice(0, Math.ceil(count / 2))) { if (out.length >= count) break; c.used = true; out.push({ text: c.text, by: c.by }); }
  }
  for (const t of shuffle(fresh)) { if (out.length >= count) break; r.used.add(t); out.push({ text: t, by: null }); }
  return shuffle(out);
}
function fillPlayer(r, text, exclude) {
  if (!text.includes('{player}')) return text;
  const roster = Object.values(r.game.roster);
  const others = roster.filter(p => !exclude.includes(p.id));
  return text.split('{player}').join((pick(others.length ? others : roster) || { name: 'Rex' }).name);
}

// ---------- bot AI ----------
function pickBotQuip(g, pr) {
  const taken = new Set(Object.values(pr.answers).map(a => norm(a.text)));
  if (!g.usedBotQuips) g.usedBotQuips = new Set();
  let pool = BOT_QUIPS.filter(q => !taken.has(norm(q)) && !g.usedBotQuips.has(q));
  if (!pool.length) pool = BOT_QUIPS.filter(q => !taken.has(norm(q)));
  const q = pick(pool.length ? pool : BOT_QUIPS);
  g.usedBotQuips.add(q);
  return q;
}
function botDelay(minMs, maxMs) {
  const scaled = (minMs + Math.random() * (maxMs - minMs)) * TS();
  return Math.max(18, Math.min(2500, Math.round(scaled)));
}
function scheduleBotAnswers(r) {
  const g = r.game; if (!g || r.phase !== 'answer') return;
  const pid = g.phaseId;
  for (const id of g.live) {
    const p = r.players.get(id);
    if (!p || !p.isBot) continue;
    const myPrompts = promptsFor(g, id);
    myPrompts.forEach((pr, idx) => {
      const t = setTimeout(() => {
        if (!r.game || r.game.phaseId !== pid || r.phase !== 'answer') return;
        if (pr.answers[id]) return;
        const quip = pickBotQuip(g, pr);
        const res = recordAnswer(r, id, pr.id, quip, false);
        if (res.ok) { sync(r); checkAnswersDone(r); }
      }, botDelay(600 + idx * 550, 1700 + idx * 700));
      r.botTimers.push(t);
    });
  }
}
function scheduleBotVotes(r) {
  const g = r.game; if (!g || (r.phase !== 'vote' && r.phase !== 'fvote')) return;
  const pid = g.phaseId;
  const pr = r.phase === 'fvote' ? g.prompts[0] : currentPrompt(g);
  const voters = r.phase === 'fvote'
    ? connectedPlayers(r).filter(p => p.isBot && g_has(r, p.id))
    : connectedPlayers(r).filter(p => p.isBot && g_has(r, p.id) && !pr.players.includes(p.id));
  for (const bot of voters) {
    const t = setTimeout(() => {
      if (!r.game || r.game.phaseId !== pid || (r.phase !== 'vote' && r.phase !== 'fvote')) return;
      if (pr.votes && pr.votes[bot.id]) return;
      if (r.phase === 'vote') {
        const [a, b] = pr.side;
        const aSafety = !!pr.answers[a]?.safety;
        const bSafety = !!pr.answers[b]?.safety;
        let choice;
        if (aSafety !== bSafety) choice = aSafety ? b : a;
        else choice = Math.random() < 0.5 ? a : b;
        castVote(r, bot.id, choice, false);
      } else {
        const opts = (pr.side || []).filter(id => id !== bot.id);
        const picked = shuffle(opts).slice(0, Math.min(FINAL_VOTES, opts.length));
        if (picked.length) castVote(r, bot.id, picked, false);
      }
    }, botDelay(450, 1350));
    r.botTimers.push(t);
  }
}
function scheduleBotReaction(r) {
  const g = r.game; if (!g) return;
  const bots = connectedPlayers(r).filter(p => p.isBot);
  if (!bots.length || Math.random() > 0.55) return;
  const pid = g.phaseId;
  const bot = pick(bots);
  const choices = ['laugh', 'clap', 'fire', 'yay', 'gasp', 'roar'].filter(id => REACTION_IDS.has(id));
  if (!choices.length) return;
  const id = pick(choices);
  const emoji = REACTIONS.find(x => x.id === id).emoji;
  const t = setTimeout(() => {
    if (!r.game || r.game.phaseId !== pid) return;
    io.to(r.code).emit('react', { id, emoji, from: bot.id });
  }, botDelay(900, 2000));
  r.botTimers.push(t);
}

// ---------- superlative awards ----------
function computeAwards(g) {
  const ids = g.ids.slice();
  if (!ids.length) return [];
  const stats = g.stats || {};
  const awards = [];
  const sortedScores = ids.slice().sort((a, b) => (g.scores[b] || 0) - (g.scores[a] || 0));
  if (sortedScores.length) {
    const w = sortedScores[0];
    awards.push({ icon: '👑', title: 'Comedy Monarch', id: w, detail: `${(g.scores[w] || 0).toLocaleString()} pts` });
  }
  const bySweeps = ids.filter(id => (stats[id]?.sweeps || 0) > 0).sort((a, b) => stats[b].sweeps - stats[a].sweeps);
  if (bySweeps.length) {
    const id = bySweeps[0];
    awards.push({ icon: '☄️', title: 'Apex Predator', id, detail: `${stats[id].sweeps} EXTINCTION sweep${stats[id].sweeps > 1 ? 's' : ''}` });
  }
  const byStreak = ids.filter(id => (stats[id]?.maxStreak || 0) >= 2).sort((a, b) => stats[b].maxStreak - stats[a].maxStreak);
  if (byStreak.length) {
    const id = byStreak[0];
    awards.push({ icon: '🔥', title: 'Unstoppable Streak', id, detail: `${stats[id].maxStreak} wins in a row` });
  }
  const byVotes = ids.filter(id => (stats[id]?.totalVotes || 0) > 0).sort((a, b) => stats[b].totalVotes - stats[a].totalVotes);
  if (byVotes.length && byVotes[0] !== sortedScores[0]) {
    const id = byVotes[0];
    awards.push({ icon: '🎯', title: 'Crowd Magnet', id, detail: `${stats[id].totalVotes} total votes` });
  } else if (byVotes.length > 1) {
    const id = byVotes[1];
    awards.push({ icon: '🎯', title: 'Fan Favorite', id, detail: `${stats[id].totalVotes} total votes` });
  }
  const bySpeed = ids
    .filter(id => (stats[id]?.answerCount || 0) >= 2 && !g.roster[id]?.isBot)
    .sort((a, b) => (stats[a].answerMsTotal / stats[a].answerCount) - (stats[b].answerMsTotal / stats[b].answerCount));
  if (bySpeed.length) {
    const id = bySpeed[0];
    const avgSec = Math.max(1, Math.round((stats[id].answerMsTotal / stats[id].answerCount) / 1000));
    awards.push({ icon: '⚡', title: 'Quickest Wit', id, detail: `~${avgSec}s avg quip` });
  }
  return awards.slice(0, 4);
}

// ---------- game flow ----------
function startGame(r) {
  for (const p of [...r.players.values()]) if (!p.connected) r.players.delete(p.id);
  const ids = connectedPlayers(r).map(p => p.id);
  r.game = {
    id: rid(), round: 0, totalRounds: 3, ids,
    roster: Object.fromEntries(ids.map(id => { const p = r.players.get(id); return [id, { id, name: p.name, avatar: p.avatar, isBot: !!p.isBot }]; })),
    scores: Object.fromEntries(ids.map(id => [id, 0])), roundGain: {},
    streaks: Object.fromEntries(ids.map(id => [id, 0])),
    stats: Object.fromEntries(ids.map(id => [id, { sweeps: 0, maxStreak: 0, totalVotes: 0, wins: 0, answerMsTotal: 0, answerCount: 0 }])),
    prompts: [], order: [], mi: 0, deadline: 0, duration: 0, phaseId: null, phaseStartedAt: 0, history: [], usedBotQuips: new Set(),
  };
  nextRound(r);
}
function nextRound(r) {
  const g = r.game;
  g.round++;
  g.roundGain = Object.fromEntries(g.ids.map(id => [id, 0]));
  const final = g.round === g.totalRounds;
  // players kicked mid-game are no longer dealt prompts
  const live = g.ids.filter(id => r.players.has(id));
  g.live = live;
  if (final) {
    const [pr] = drawPrompts(r, 1, true);
    g.prompts = [{ id: rid(), text: fillPlayer(r, pr.text, []), by: null, players: live.slice(), answers: {} }];
  } else {
    const pairs = makePairs(live);
    const drawn = drawPrompts(r, pairs.length, false);
    const assigned = assignPrompts(pairs, drawn);
    g.prompts = pairs.map((pair, i) => {
      const src = assigned[i] || drawn[i];
      return { id: rid(), text: fillPlayer(r, src.text, pair), by: src.by, players: pair, answers: {} };
    });
  }
  g.order = shuffle(g.prompts.map((_, i) => i)); g.mi = 0;
  setPhase(r, 'intro', fixedDur(T.intro), () => startAnswering(r));
}
function startAnswering(r) {
  const g = r.game; const final = g.round === g.totalRounds;
  setPhase(r, 'answer', dur(r, final ? T.finalAnswer : T.answer), () => {
    io.to(r.code).emit('force', { phaseId: g.phaseId });
    const pid = g.phaseId;
    r.timer = setTimeout(() => { if (g.phaseId === pid && r.phase === 'answer') finishAnswering(r); }, GRACE_MS);
  });
  scheduleBotAnswers(r);
  checkAnswersDone(r);
}
function promptsFor(g, id) { return g.prompts.filter(p => p.players.includes(id)); }
function allAnswered(g, ids) { return ids.every(id => promptsFor(g, id).every(p => p.answers[id])); }
function checkAnswersDone(r) {
  const g = r.game; if (r.phase !== 'answer') return;
  if (allAnswered(g, g.live)) { clearTimer(r); const pid = g.phaseId; r.timer = setTimeout(() => { if (g.phaseId === pid) finishAnswering(r); }, 700); return; }
  // everyone still online is done: don't make them wait out the clock for someone who left
  const online = g.live.filter(id => r.players.get(id)?.connected);
  if (online.length && allAnswered(g, online) && !r.offlineTimer) {
    const pid = g.phaseId;
    r.offlineTimer = setTimeout(() => { r.offlineTimer = null; if (g.phaseId === pid && r.phase === 'answer' && allAnswered(g, g.live.filter(id => r.players.get(id)?.connected))) finishAnswering(r); }, OFFLINE_WAIT_MS);
  }
}
function safetyQuip(g, prompt) {
  const taken = new Set(Object.values(prompt.answers).map(a => norm(a.text)));
  const opts = P.SAFETY.filter(s => !taken.has(norm(s)));
  return pick(opts.length ? opts : P.SAFETY);
}
function recordAnswer(r, playerId, promptId, text, safety) {
  const g = r.game; if (!g || r.phase !== 'answer') return { error: 'Answer time is over.' };
  const pr = g.prompts.find(p => p.id === promptId);
  if (!pr || !pr.players.includes(playerId)) return { error: 'That prompt isn\'t yours.' };
  if (pr.answers[playerId]) return { error: 'Already answered.' };
  let t = safety ? safetyQuip(g, pr) : cleanLine(text, MAX_ANSWER, r.settings.filter);
  if (!t) return { error: 'Type something first!' };
  pr.answers[playerId] = { text: t, safety: !!safety };
  if (!safety && g.stats && g.stats[playerId] && g.phaseStartedAt) {
    g.stats[playerId].answerMsTotal += Math.max(500, Date.now() - g.phaseStartedAt);
    g.stats[playerId].answerCount += 1;
  }
  return { ok: true, text: t };
}
function finishAnswering(r) {
  const g = r.game;
  for (const pr of g.prompts) for (const id of pr.players) if (!pr.answers[id]) pr.answers[id] = { text: safetyQuip(g, pr), safety: true, timedOut: true };
  if (g.round === g.totalRounds) return startFinalVote(r);
  startMatchup(r);
}

// ---------- head-to-head voting ----------
function currentPrompt(g) { return g.prompts[g.order[g.mi]]; }
function eligibleVoters(r, pr) { return connectedPlayers(r).filter(p => g_has(r, p.id) && !pr.players.includes(p.id)).map(p => p.id); }
function g_has(r, id) { return r.game && r.game.ids.includes(id); }
function startMatchup(r) {
  const g = r.game; const pr = currentPrompt(g);
  pr.votes = {}; pr.side = shuffle(pr.players.slice()); pr.result = null;
  const [a, b] = pr.side;
  if (norm(pr.answers[a].text) && norm(pr.answers[a].text) === norm(pr.answers[b].text)) {
    pr.jinx = true; return showResult(r);
  }
  setPhase(r, 'vote', dur(r, T.vote), () => showResult(r));
  scheduleBotVotes(r);
  checkVotesDone(r);
}
function castVote(r, voterId, choice, isAudience) {
  const g = r.game;
  if (r.phase === 'vote') {
    const pr = currentPrompt(g);
    if (pr.players.includes(voterId)) return { error: 'No voting in your own matchup!' };
    if (!pr.players.includes(choice)) return { error: 'Pick one of the two answers.' };
    if (pr.votes[voterId]) return { error: 'Already voted.' };
    pr.votes[voterId] = { choice, audience: !!isAudience };
    checkVotesDone(r);
    return { ok: true };
  }
  if (r.phase === 'fvote') {
    const pr = g.prompts[0];
    const list = Array.isArray(choice) ? [...new Set(choice.map(String))] : [];
    if (!list.length || list.length > FINAL_VOTES) return { error: `Pick up to ${FINAL_VOTES} answers.` };
    if (list.some(id => !pr.answers[id])) return { error: 'Unknown answer.' };
    if (!isAudience && list.includes(voterId)) return { error: 'You can\'t vote for yourself!' };
    if (pr.votes[voterId]) return { error: 'Already voted.' };
    pr.votes[voterId] = { choice: list, audience: !!isAudience };
    checkVotesDone(r);
    return { ok: true };
  }
  return { error: 'Not voting right now.' };
}
function checkVotesDone(r) {
  const g = r.game;
  const pr = r.phase === 'fvote' ? g.prompts[0] : currentPrompt(g);
  const voters = r.phase === 'fvote' ? connectedPlayers(r).filter(p => g_has(r, p.id)).map(p => p.id) : eligibleVoters(r, pr);
  sync(r);
  if (voters.length && voters.every(id => pr.votes[id])) {
    const pid = g.phaseId; clearTimer(r);
    r.timer = setTimeout(() => { if (g.phaseId === pid) (r.phase === 'fvote' ? showFinalResult(r) : showResult(r)); }, 900);
  }
}
// Audience votes count as one extra voter, split by how the audience voted.
function tally(pr, options) {
  const w = Object.fromEntries(options.map(o => [o, 0])); const counts = Object.fromEntries(options.map(o => [o, { players: 0, audience: 0, voters: [] }]));
  let aud = 0; const audCounts = Object.fromEntries(options.map(o => [o, 0]));
  for (const [vid, v] of Object.entries(pr.votes || {})) {
    const choices = Array.isArray(v.choice) ? v.choice : [v.choice];
    for (const c of choices) {
      if (!(c in w)) continue;
      if (v.audience) { aud++; audCounts[c]++; counts[c].audience++; }
      else { w[c] += 1; counts[c].players++; counts[c].voters.push(vid); }
    }
  }
  return { w, counts, aud, audCounts };
}
function showResult(r) {
  const g = r.game; const pr = currentPrompt(g); const round = g.round;
  const [a, b] = pr.side;
  const res = { jinx: !!pr.jinx, points: { [a]: 0, [b]: 0 }, pct: { [a]: 0, [b]: 0 }, counts: {}, sweep: null, streak: null };
  if (!pr.jinx) {
    const { w, counts, aud, audCounts } = tally(pr, [a, b]);
    if (aud) { const per = 1 / aud; for (const o of [a, b]) w[o] += audCounts[o] * per; }
    const total = w[a] + w[b];
    for (const o of [a, b]) {
      const share = total ? w[o] / total : 0;
      let pts = Math.round(MATCH_POOL[round] * share / 10) * 10;
      if (pr.answers[o].safety) pts = Math.round(pts / 2 / 10) * 10; // safety quips earn half
      res.points[o] = pts; res.pct[o] = Math.round(share * 100); res.counts[o] = counts[o];
      if (g.stats[o]) g.stats[o].totalVotes += counts[o].players + counts[o].audience;
    }
    for (const o of [a, b]) {
      const other = o === a ? b : a;
      if (total > 0 && w[other] === 0 && (counts[o].players + counts[o].audience) >= 1) {
        res.sweep = o;
        res.points[o] += SWEEP_BONUS[round];
        if (g.stats[o]) g.stats[o].sweeps += 1;
      }
    }
    // Hot Streak tracking (2+ consecutive head-to-head wins)
    if (total > 0 && w[a] !== w[b]) {
      const winner = w[a] > w[b] ? a : b;
      const loser = winner === a ? b : a;
      g.streaks[winner] = (g.streaks[winner] || 0) + 1;
      g.streaks[loser] = 0;
      if (g.stats[winner]) {
        g.stats[winner].wins += 1;
        g.stats[winner].maxStreak = Math.max(g.stats[winner].maxStreak, g.streaks[winner]);
      }
      if (g.streaks[winner] >= 2) {
        res.streak = { id: winner, count: g.streaks[winner], bonus: STREAK_BONUS };
        if (g.scores[winner] != null) { g.scores[winner] += STREAK_BONUS; g.roundGain[winner] += STREAK_BONUS; }
      }
    }
  }
  for (const o of [a, b]) { if (g.scores[o] != null) { g.scores[o] += res.points[o]; g.roundGain[o] += res.points[o]; } }
  pr.result = res;
  g.history.push({ round, prompt: pr.text, answers: [a, b].map(id => ({ id, text: pr.answers[id].text, points: res.points[id] + (res.streak && res.streak.id === id ? res.streak.bonus : 0) })) });
  setPhase(r, 'result', fixedDur(T.result + (res.sweep ? 1.5 : 0)), () => afterResult(r));
  scheduleBotReaction(r);
}
function afterResult(r) {
  const g = r.game;
  if (g.mi < g.order.length - 1) { g.mi++; return startMatchup(r); }
  setPhase(r, 'scores', fixedDur(T.scores), () => nextRound(r));
}

// ---------- the Last Roar (final round) ----------
function startFinalVote(r) {
  const g = r.game; const pr = g.prompts[0];
  pr.votes = {}; pr.side = shuffle(Object.keys(pr.answers));
  setPhase(r, 'fvote', dur(r, T.finalVote), () => showFinalResult(r));
  scheduleBotVotes(r);
  checkVotesDone(r);
}
function showFinalResult(r) {
  const g = r.game; const pr = g.prompts[0];
  const opts = pr.side;
  const { w, counts, aud, audCounts } = tally(pr, opts);
  // the whole audience counts as one extra voter (with the same 3 votes), split by how they voted
  if (aud) { const audVoters = Object.values(pr.votes).filter(v => v.audience).length; for (const o of opts) w[o] += audCounts[o] / audVoters; }
  const max = Math.max(0, ...opts.map(o => w[o]));
  const res = { points: {}, votes: {}, counts, fave: [] };
  for (const o of opts) {
    let pts = Math.round(w[o] * FINAL_VOTE_PTS / 10) * 10;
    if (pr.answers[o].safety) pts = Math.round(pts / 2 / 10) * 10;
    if (max > 0 && w[o] === max) { pts += FINAL_FAVE_BONUS; res.fave.push(o); }
    res.points[o] = pts; res.votes[o] = Math.round(w[o] * 10) / 10;
    if (g.stats[o]) g.stats[o].totalVotes += (counts[o]?.players || 0) + (counts[o]?.audience || 0);
    if (g.scores[o] != null) { g.scores[o] += pts; g.roundGain[o] += pts; }
  }
  pr.result = res;
  setPhase(r, 'fresult', fixedDur(T.finalResult), () => setPhase(r, 'end', 0));
  scheduleBotReaction(r);
}

// ---------- per-viewer state ----------
function publicMember(p) { return { id: p.id, name: p.name, avatar: p.avatar, connected: p.connected, isBot: !!p.isBot }; }
function viewFor(r, viewer) {
  const g = r.game; const you = viewer.memberId; const role = viewer.kind;
  const v = {
    code: r.code, hostId: r.hostId, you, role, phase: r.phase, settings: r.settings, packs: PACKS,
    minPlayers: MIN_PLAYERS, maxPlayers: MAX_PLAYERS, serverNow: Date.now(),
    players: [...r.players.values()].map(publicMember),
    audience: [...r.audience.values()].map(publicMember),
    customCount: r.custom.filter(c => !c.used).length,
    myCustom: r.custom.filter(c => c.by === you && !c.used).map(c => c.text),
  };
  if (!g) return v;
  v.game = { id: g.id, round: g.round, totalRounds: g.totalRounds, deadline: g.deadline, duration: g.duration, phaseId: g.phaseId, roster: g.roster };
  v.scores = Object.entries(g.scores).filter(([id]) => r.players.has(id) || r.phase === 'end').map(([id, s]) => ({ id, score: s, gain: g.roundGain[id] || 0 })).sort((x, y) => y.score - x.score);
  if (r.phase === 'intro' || r.phase === 'answer') {
    const final = g.round === g.totalRounds;
    v.answer = {
      final,
      mine: role === 'player' ? promptsFor(g, you).map(p => ({ id: p.id, text: p.text, by: p.by ? nameOf(r, p.by) : null, answer: p.answers[you]?.text || null, safety: !!p.answers[you]?.safety })) : [],
      done: g.live.filter(id => promptsFor(g, id).every(p => p.answers[id])),
      waiting: g.live.filter(id => !promptsFor(g, id).every(p => p.answers[id])),
      promptCount: g.prompts.length,
    };
  }
  if (r.phase === 'vote' || r.phase === 'result') {
    const pr = currentPrompt(g); const reveal = r.phase === 'result';
    const voters = eligibleVoters(r, pr);
    v.match = {
      index: g.mi, total: g.order.length, prompt: pr.text, by: pr.by ? nameOf(r, pr.by) : null,
      inIt: pr.players.includes(you), myVote: pr.votes[you]?.choice || null,
      voted: Object.keys(pr.votes).filter(id => !pr.votes[id].audience), votedCount: Object.keys(pr.votes).length,
      voterCount: voters.length, audienceVotes: Object.values(pr.votes).filter(x => x.audience).length,
      answers: pr.side.map(id => ({ key: id, text: pr.answers[id].text, mine: id === you,
        ...(reveal ? { authorId: id, safety: !!pr.answers[id].safety, timedOut: !!pr.answers[id].timedOut } : {}) })),
      result: reveal ? pr.result : null,
    };
  }
  if (r.phase === 'fvote' || r.phase === 'fresult' || r.phase === 'end') {
    const pr = g.prompts[0]; const reveal = r.phase !== 'fvote';
    v.final = {
      prompt: pr.text, by: pr.by ? nameOf(r, pr.by) : null, maxVotes: FINAL_VOTES, myVote: pr.votes?.[you]?.choice || null,
      votedCount: Object.keys(pr.votes || {}).length, voterCount: connectedPlayers(r).filter(p => g_has(r, p.id)).length,
      answers: (pr.side || []).map(id => ({ key: id, text: pr.answers[id].text, mine: id === you,
        ...(reveal ? { authorId: id, safety: !!pr.answers[id].safety } : {}) })),
      result: reveal ? pr.result : null,
    };
  }
  if (r.phase === 'end') {
    v.history = g.history;
    v.awards = computeAwards(g);
  }
  return v;
}
function sync(r) {
  for (const [sid, viewer] of r.sockets) {
    const s = io.sockets.sockets.get(sid);
    if (!s) { r.sockets.delete(sid); continue; }
    s.emit('state', viewFor(r, viewer));
  }
}

// ---------- sockets ----------
io.on('connection', (socket) => {
  let room = null; let me = null; let kind = null; // kind: player | audience | tv

  function bind(r, m, k) {
    room = r; me = m; kind = k;
    if (m) { m.socketId = socket.id; m.connected = true; if (m.dropTimer) { clearTimeout(m.dropTimer); m.dropTimer = null; } }
    socket.join(r.code);
    r.sockets.set(socket.id, { kind: k, memberId: m ? m.id : null });
    fixHost(r);
  }
  const ackFn = (a) => (typeof a === 'function' ? a : () => {});
  const K = () => { const v = room && room.sockets.get(socket.id); if (v) kind = v.kind; return kind; };
  const isHost = () => room && me && K() === 'player' && room.hostId === me.id;

  socket.on('create', (data, ack) => {
    const cb = ackFn(ack);
    const name = cleanName(data && data.name);
    if (!name) return cb({ error: 'Pick a nickname first.' });
    const r = makeRoom();
    const p = makeMember(data); r.players.set(p.id, p); r.hostId = p.id;
    bind(r, p, 'player');
    cb({ ok: true, code: r.code, you: p.id, role: 'player' });
    sync(r);
  });

  socket.on('join', (data, ack) => {
    const cb = ackFn(ack);
    const code = String(data && data.code || '').toUpperCase().trim();
    const r = rooms.get(code);
    if (!r) return cb({ error: 'No room with that code. Double-check it?' });
    const pid = String(data && data.playerId || '');
    const existing = pid && (r.players.get(pid) || r.audience.get(pid));
    if (existing) { // reconnect / refresh / rejoin
      if (existing.connected && existing.socketId && existing.socketId !== socket.id) {
        const old = io.sockets.sockets.get(existing.socketId);
        if (old) { old.emit('kicked', { reason: 'You opened this game in another tab.' }); old.leave(r.code); r.sockets.delete(old.id); }
      }
      if (data.name && r.phase === 'lobby') existing.name = uniqueName(r, cleanName(data.name, r.settings.filter) || existing.name, existing.id);
      const k = r.players.has(existing.id) ? 'player' : 'audience';
      bind(r, existing, k);
      cb({ ok: true, code, you: existing.id, role: k, rejoined: true });
      sync(r);
      if (r.phase === 'answer') checkAnswersDone(r);
      return;
    }
    if (r.wasKicked && r.wasKicked.has(pid)) return cb({ error: 'The host removed you from this room.' });
    const name = cleanName(data && data.name, r.settings.filter);
    if (!name) return cb({ error: 'Pick a nickname first.' });
    const m = makeMember(data, r.settings.filter); m.name = uniqueName(r, name, m.id);
    const asAudience = r.phase !== 'lobby' || r.players.size >= MAX_PLAYERS || (data && data.audience);
    if (asAudience) {
      if (r.audience.size >= MAX_AUDIENCE) return cb({ error: 'This room is packed, even the audience is full!' });
      r.audience.set(m.id, m); bind(r, m, 'audience');
      cb({ ok: true, code, you: m.id, role: 'audience' });
    } else {
      r.players.set(m.id, m);
      if (!r.hostId || !r.players.get(r.hostId)?.connected) r.hostId = m.id;
      bind(r, m, 'player');
      cb({ ok: true, code, you: m.id, role: 'player' });
    }
    sync(r);
  });

  socket.on('watch', (data, ack) => { // big-screen / TV view
    const cb = ackFn(ack);
    const r = rooms.get(String(data && data.code || '').toUpperCase().trim());
    if (!r) return cb({ error: 'No room with that code.' });
    bind(r, null, 'tv'); cb({ ok: true, code: r.code, role: 'tv' }); sync(r);
  });

  socket.on('addBot', (_d, ack) => {
    const cb = ackFn(ack);
    if (!isHost() || room.phase !== 'lobby') return cb({ error: 'Only the host can add bots in the lobby.' });
    if (room.players.size >= MAX_PLAYERS) return cb({ error: `Room is full (${MAX_PLAYERS} players max).` });
    const bot = makeBot(room);
    room.players.set(bot.id, bot);
    cb({ ok: true, bot: publicMember(bot) });
    sync(room);
  });

  socket.on('removeBot', (id, ack) => {
    const cb = ackFn(ack);
    if (!isHost() || room.phase !== 'lobby') return cb({ error: 'Only the host can remove bots in the lobby.' });
    const target = room.players.get(id);
    if (!target || !target.isBot) return cb({ error: 'Bot not found.' });
    room.players.delete(id);
    cb({ ok: true });
    sync(room);
  });

  socket.on('settings', (s) => {
    if (!isHost() || room.phase !== 'lobby' || !s) return;
    if (PACKS[s.pack]) room.settings.pack = s.pack;
    if (PACES[s.pace]) room.settings.pace = s.pace;
    if (typeof s.filter === 'boolean') room.settings.filter = s.filter;
    sync(room);
  });

  socket.on('custom', (text, ack) => {
    const cb = ackFn(ack);
    if (!room || !me || K() === 'tv') return cb({ error: 'Join a room on your phone to add a prompt.' });
    const mine = room.custom.filter(c => c.by === me.id && !c.used);
    if (mine.length >= MAX_CUSTOM_EACH) return cb({ error: `Up to ${MAX_CUSTOM_EACH} prompts each. Save some for later!` });
    const t = cleanLine(text, 100, room.settings.filter);
    if (t.length < 4) return cb({ error: 'That prompt is a little short.' });
    if (room.custom.some(c => norm(c.text) === norm(t))) return cb({ error: 'Someone already added that one!' });
    room.custom.push({ text: t, by: me.id, used: false });
    cb({ ok: true }); sync(room);
  });
  socket.on('custom:remove', (i) => {
    if (!room || !me || K() === 'tv') return;
    const mine = room.custom.filter(c => c.by === me.id && !c.used);
    const c = mine[i]; if (c) { room.custom.splice(room.custom.indexOf(c), 1); sync(room); }
  });

  socket.on('kick', (id) => {
    if (!isHost() || id === me.id) return;
    const r = room;
    const target = r.players.get(id) || r.audience.get(id); if (!target) return;
    if (target.socketId) { const s = io.sockets.sockets.get(target.socketId); if (s) { s.emit('kicked', { reason: 'The host removed you from the room.' }); s.leave(r.code); r.sockets.delete(s.id); } }
    if (!target.isBot) (r.wasKicked = r.wasKicked || new Set()).add(id);
    r.players.delete(id); r.audience.delete(id);
    r.custom = r.custom.filter(c => c.by !== id || c.used);
    if (r.game && r.phase === 'answer') checkAnswersDone(r);
    if (r.game && (r.phase === 'vote' || r.phase === 'fvote')) checkVotesDone(r); else sync(r);
  });

  socket.on('start', (_d, ack) => {
    const cb = ackFn(ack);
    if (!room || !me) return cb({ error: 'Not in a room.' });
    if (!isHost()) return cb({ error: 'Only the host can start.' });
    if (room.phase !== 'lobby') return cb({ error: 'Already started.' });
    const n = connectedPlayers(room).length;
    if (n < MIN_PLAYERS) return cb({ error: `Need at least ${MIN_PLAYERS} players (you have ${n}). Add bots or invite friends!` });
    cb({ ok: true }); startGame(room);
  });

  socket.on('answer', (data, ack) => {
    const cb = ackFn(ack);
    if (!room || !me || K() !== 'player' || !room.game) return cb({ error: 'Not playing.' });
    if (data && data.phaseId && data.phaseId !== room.game.phaseId) return cb({ error: 'Answer time is over.' });
    const res = recordAnswer(room, me.id, data && data.promptId, data && data.text, !!(data && data.safety));
    cb(res);
    if (res.ok) { sync(room); checkAnswersDone(room); }
  });

  socket.on('vote', (data, ack) => {
    const cb = ackFn(ack);
    if (!room || !me || !room.game || (K() !== 'player' && K() !== 'audience')) return cb({ error: 'Not in this game.' });
    const isAud = kind === 'audience' || !room.game.ids.includes(me.id);
    cb(castVote(room, me.id, data && data.choice, isAud));
  });

  socket.on('next', () => { // host can skip ahead on results/scores screens
    if (!isHost() || !room.game) return;
    if (room.phase === 'intro') startAnswering(room);
    else if (room.phase === 'result') afterResult(room);
    else if (room.phase === 'scores') nextRound(room);
    else if (room.phase === 'fresult') setPhase(room, 'end', 0);
  });

  socket.on('react', (id) => {
    if (!room || !me || typeof id !== 'string' || !REACTION_IDS.has(id)) return;
    const now = Date.now();
    if (me.lastReact && now - me.lastReact < REACT_COOLDOWN_MS) return;
    me.lastReact = now;
    const emoji = REACTIONS.find(r => r.id === id).emoji;
    io.to(room.code).emit('react', { id, emoji, from: me.id });
  });

  socket.on('lobby', () => { // play again
    if (!isHost() || room.phase !== 'end') return;
    const r = room; clearTimer(r);
    r.phase = 'lobby'; r.game = null;
    for (const p of [...r.players.values()]) if (!p.connected) r.players.delete(p.id);
    for (const a of [...r.audience.values()]) { // promote the audience if there are seats
      if (!a.connected) { r.audience.delete(a.id); continue; }
      if (r.players.size < MAX_PLAYERS) {
        r.audience.delete(a.id); r.players.set(a.id, a);
        const v = r.sockets.get(a.socketId); if (v) v.kind = 'player';
        const s = io.sockets.sockets.get(a.socketId); if (s) s.emit('role', 'player');
      }
    }
    fixHost(r); sync(r);
  });

  socket.on('leave', () => { if (room) drop(true); });
  socket.on('disconnect', () => { if (room && (!me || me.socketId === socket.id)) drop(false); else if (room) room.sockets.delete(socket.id); });

  function drop(intentional) {
    const r = room, m = me, k = K();
    socket.leave(r.code); r.sockets.delete(socket.id);
    room = null; me = null; kind = null;
    if (!m) return;
    m.connected = false; m.socketId = null;
    const remove = () => {
      if (m.connected) return;
      if (k === 'audience') r.audience.delete(m.id);
      else if (r.phase === 'lobby') { r.players.delete(m.id); r.custom = r.custom.filter(c => c.by !== m.id || c.used); }
      fixHost(r); sync(r); cleanupMaybe(r);
    };
    if (intentional) remove(); else m.dropTimer = setTimeout(remove, 15000); // allow refresh/reconnect
    fixHost(r);
    if (r.phase === 'answer') checkAnswersDone(r);
    if (r.phase === 'vote' || r.phase === 'fvote') checkVotesDone(r); else sync(r);
    cleanupMaybe(r);
  }
});

function fixHost(r) {
  const host = r.players.get(r.hostId);
  if (host && host.connected && !host.isBot) return;
  const next = connectedHumans(r)[0];
  if (next) r.hostId = next.id; else if (!host || host.isBot) r.hostId = null;
}
function cleanupMaybe(r) {
  if (connectedHumans(r).length || [...r.audience.values()].some(a => a.connected)) return;
  setTimeout(() => {
    if (rooms.get(r.code) === r && !connectedHumans(r).length && ![...r.audience.values()].some(a => a.connected)) { clearTimer(r); rooms.delete(r.code); }
  }, 10 * 60 * 1000).unref();
}

if (require.main === module) server.listen(PORT, '0.0.0.0', () => console.log(`Rochasaurus Rex running on http://localhost:${PORT}`));
module.exports = { server, rooms, makePairs, assignPrompts, familyFilter, tally, REACT_COOLDOWN_MS, STREAK_BONUS, computeAwards };
