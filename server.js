// 連線版大老二伺服器：提供網頁，並用 WebSocket 讓 4 個人在同一個房間打牌。
// 所有牌局判斷都在伺服器上做，玩家只會收到自己的手牌，看不到別人的牌。
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const G = require('./game');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };

const server = http.createServer((req, res) => {
  if (req.url === '/health') { res.writeHead(200); return res.end('ok'); }
  let p = decodeURIComponent((req.url || '/').split('?')[0]);
  if (p === '/mahjong') { res.writeHead(301, { Location: '/mahjong/' }); return res.end(); }
  if (p.endsWith('/')) p += 'index.html';
  const file = path.normalize(path.join(PUBLIC, p));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});

// 大老二用根目錄的連線，麻將用 /mj
const wss = new WebSocketServer({ noServer: true });
const mjWss = require('./mjserver').attach(server);
server.on('upgrade', (req, socket, head) => {
  const target = (req.url || '').startsWith('/mj') ? mjWss : wss;
  target.handleUpgrade(req, socket, head, ws => target.emit('connection', ws, req));
});
const rooms = new Map();
const BOT_NAMES = ['電腦小明', '電腦阿華', '電腦小美'];
const BOT_DELAY = 900;        // 電腦出牌前等待（毫秒）
const AWAY_TURN = 20000;      // 斷線玩家輪到時，等多久由電腦代打
const ROOM_IDLE = 30 * 60e3;  // 房間沒人多久後刪除

const clean = (s, n) => String(s || '').replace(/[<>&"'`]/g, '').trim().slice(0, n);
function newCode() { let c; do { c = String(Math.floor(1000 + Math.random() * 9000)); } while (rooms.has(c)); return c; }
const send = (ws, msg) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg)); };

function makeRoom(code) {
  return { code, seats: [null, null, null, null], hostPid: null, phase: 'lobby', hands: null, turn: 0, last: null, passes: 0,
    first: true, played: [null, null, null, null], scores: [0, 0, 0, 0], round: 0, result: null, msg: '', timer: null, touched: Date.now() };
}

function seatOf(room, pid) { return room.seats.findIndex(s => s && s.pid === pid); }
function humans(room) { return room.seats.filter(s => s && !s.bot); }

function view(room, seat) {
  const g = room.phase === 'lobby' ? null : {
    hand: room.hands[seat],
    counts: room.hands.map(h => h.length),
    turn: room.turn,
    last: room.last && { cs: room.last.cs, type: room.last.k.type, by: room.last.by },
    played: room.played,
    first: room.first,
    msg: room.msg,
    result: room.result,
  };
  return {
    t: 'state', code: room.code, you: seat, phase: room.phase, round: room.round,
    seats: room.seats.map(s => s && { name: s.name, bot: !!s.bot, online: s.bot ? true : !!(s.ws && s.ws.readyState === 1), host: s.pid === room.hostPid }),
    scores: room.scores, game: g,
  };
}
function broadcast(room) {
  room.touched = Date.now();
  room.seats.forEach((s, i) => { if (s && !s.bot) send(s.ws, view(room, i)); });
}

function startRound(room) {
  const used = new Set(room.seats.filter(Boolean).map(s => s.name));
  const free = BOT_NAMES.filter(n => !used.has(n));
  for (let i = 0; i < 4; i++) if (!room.seats[i]) room.seats[i] = { bot: true, name: free.shift() || '電腦' + (i + 1), pid: 'bot' + i };
  room.hands = G.deal();
  room.turn = room.hands.findIndex(h => h.includes(G.CLUB3));
  room.last = null; room.passes = 0; room.first = true; room.played = [null, null, null, null];
  room.result = null; room.phase = 'play'; room.round++;
  room.msg = `${room.seats[room.turn].name} 有梅花 3，由他先出`;
  broadcast(room); schedule(room);
}

function act(room, p, cards) {
  if (room.phase !== 'play' || room.turn !== p) return false;
  if (cards) {
    const hand = room.hands[p];
    if (!cards.every(v => hand.includes(v)) || new Set(cards).size !== cards.length) return false;
    if (!G.legal(cards, room.last, room.first)) return false;
    room.hands[p] = hand.filter(v => !cards.includes(v));
    room.last = { cs: [...cards].sort((a, b) => a - b), k: G.classify(cards), by: p };
    room.passes = 0; room.first = false; room.played[p] = { cs: room.last.cs };
    for (let q = 0; q < 4; q++) if (q !== p && room.played[q] && room.played[q].pass) room.played[q] = null;
    room.msg = `${room.seats[p].name} 出了 ${G.TYPE_NAME[room.last.k.type]}`;
    if (!room.hands[p].length) return endRound(room, p), true;
    if (room.hands[p].length === 1) room.msg += `，只剩一張！`;
  } else {
    if (!room.last) return false; // 自由出牌時不能過
    room.played[p] = { pass: true }; room.passes++;
    room.msg = `${room.seats[p].name} 過`;
  }
  room.turn = (room.turn + 1) % 4;
  if (room.last && room.passes >= 3 && room.turn === room.last.by) {
    room.last = null; room.passes = 0; room.played = [null, null, null, null];
    room.msg = `沒人要，${room.seats[room.turn].name} 自由出牌`;
  }
  broadcast(room); schedule(room);
  return true;
}

function endRound(room, w) {
  room.phase = 'end';
  const rows = []; let gain = 0;
  for (let p = 0; p < 4; p++) {
    if (p === w) continue;
    const pen = G.penalty(room.hands[p]);
    room.scores[p] -= pen; gain += pen;
    rows.push({ seat: p, left: room.hands[p].length, delta: -pen, hand: room.hands[p] });
  }
  room.scores[w] += gain;
  room.result = { winner: w, rows: [{ seat: w, left: 0, delta: gain, hand: [] }, ...rows] };
  room.msg = `${room.seats[w].name} 出完了！`;
  clearTimeout(room.timer);
  broadcast(room);
}

function schedule(room) {
  clearTimeout(room.timer);
  if (room.phase !== 'play') return;
  const s = room.seats[room.turn];
  const away = !s.bot && !(s.ws && s.ws.readyState === 1);
  if (!s.bot && !away) return;
  room.timer = setTimeout(() => {
    if (room.phase !== 'play') return;
    const cur = room.seats[room.turn];
    const stillAway = !cur.bot && !(cur.ws && cur.ws.readyState === 1);
    if (cur.bot || stillAway) act(room, room.turn, G.choose(room.hands, room.turn, room.last, room.first));
  }, s.bot ? BOT_DELAY : AWAY_TURN);
}

wss.on('connection', ws => {
  let room = null, pid = null;
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'ping') return send(ws, { t: 'pong' });
    if (m.t === 'create' || m.t === 'join') {
      pid = clean(m.pid, 40) || Math.random().toString(36).slice(2);
      const name = clean(m.name, 10) || '玩家';
      if (m.t === 'create') { room = makeRoom(newCode()); rooms.set(room.code, room); room.hostPid = pid; }
      else {
        room = rooms.get(clean(m.code, 4));
        if (!room) { room = null; return send(ws, { t: 'err', msg: '找不到這個房號，可能打錯或房間已經關閉了' }); }
      }
      let seat = seatOf(room, pid);
      if (seat < 0) seat = room.seats.findIndex(s => !s);
      if (seat < 0) seat = room.seats.findIndex(s => s && s.bot); // 牌局中可以接手電腦的位子
      if (seat < 0) { const r = room; room = null; return send(ws, { t: 'err', msg: `房間 ${r.code} 已經坐滿 4 個人了` }); }
      const old = room.seats[seat];
      if (old && old.ws && old.ws !== ws) { try { old.ws.close(); } catch {} }
      room.seats[seat] = { pid, name, ws, bot: false };
      if (!room.hostPid || !humans(room).some(s => s.pid === room.hostPid)) room.hostPid = pid;
      broadcast(room); schedule(room);
      return;
    }
    if (!room) return;
    const seat = seatOf(room, pid);
    if (seat < 0) return;
    if (m.t === 'start' && room.phase === 'lobby' && pid === room.hostPid) return startRound(room);
    if (m.t === 'next' && room.phase === 'end') return startRound(room);
    if (m.t === 'play' && Array.isArray(m.cards)) {
      const cards = m.cards.map(Number).filter(v => Number.isInteger(v) && v >= 0 && v < 52);
      if (!act(room, seat, cards)) send(ws, { t: 'err', msg: '這組牌不能出' });
      return;
    }
    if (m.t === 'pass') { if (!act(room, seat, null)) send(ws, { t: 'err', msg: '現在不能過' }); return; }
    if (m.t === 'leave') {
      if (room.phase === 'lobby') room.seats[seat] = null;
      else room.seats[seat] = { bot: true, name: room.seats[seat].name + '(電腦)', pid: 'bot' + seat };
      const h = humans(room);
      if (pid === room.hostPid) room.hostPid = h.length ? h[0].pid : null;
      const r = room; room = null;
      if (!h.length) { clearTimeout(r.timer); rooms.delete(r.code); } else { broadcast(r); schedule(r); }
    }
  });
  ws.on('close', () => { if (room) { broadcast(room); schedule(room); } });
});

// 清掉很久沒人的房間
setInterval(() => {
  for (const [code, r] of rooms) {
    const online = humans(r).some(s => s.ws && s.ws.readyState === 1);
    if (!online && Date.now() - r.touched > ROOM_IDLE) { clearTimeout(r.timer); rooms.delete(code); }
  }
}, 60e3);

server.listen(PORT, () => console.log('大老二伺服器啟動於 port ' + PORT));
