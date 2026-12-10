// 連線版台灣麻將：房間管理。牌局規則在 public/mahjong/mj-engine.js（單機版也用同一份）。
// 所有判斷都在伺服器上做，每個人只收到自己看得到的資訊。
const { WebSocketServer } = require('ws');
const MJTable = require('./public/mahjong/mj-engine.js');

const rooms = new Map();
const BOT_NAMES = ['電腦阿土', '電腦小美', '電腦阿財'];
const BOT_DELAY = 800;        // 電腦打牌前等一下
const CLAIM_BOT = 350;        // 電腦決定吃碰的時間
const CLAIM_HUMAN = 15000;    // 真人決定吃碰胡的時間，超過自動「過」
const AWAY = 20000;           // 斷線的人輪到時，等多久由電腦代打
const ROOM_IDLE = 30 * 60e3;

const clean = (s, n) => String(s || '').replace(/[<>&"'`\s]/g, '').slice(0, n);
const send = (ws, m) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); };
const online = s => s && !s.bot && s.ws && s.ws.readyState === 1;
function newCode() { let c; do { c = String(Math.floor(1000 + Math.random() * 9000)); } while (rooms.has(c)); return c; }

function makeRoom(code) {
  return { code, seats: [null, null, null, null], hostPid: null, phase: 'lobby', table: null, timers: [], ready: new Set(), readyTimer: null, touched: Date.now() };
}
const seatOf = (room, pid) => room.seats.findIndex(s => s && s.pid === pid);
const humans = room => room.seats.filter(s => s && !s.bot);

function state(room, seat) {
  return {
    t: 'state', code: room.code, you: seat, phase: room.phase,
    seats: room.seats.map((s, i) => s && { name: s.name, bot: !!s.bot, online: s.bot || online(s), host: s.pid === room.hostPid, voice: !!s.voice, ready: room.ready.has(i) }),
    game: room.table ? room.table.view(seat) : null, readyLeft: room.ready.size && room.readyAt ? Math.max(0, Math.round((room.readyAt - Date.now()) / 1000)) : null,
  };
}
function broadcast(room) {
  room.touched = Date.now();
  room.seats.forEach((s, i) => { if (s && !s.bot) send(s.ws, state(room, i)); });
}

function clearTimers(room) { room.timers.forEach(clearTimeout); room.timers = []; }
function later(room, ms, fn) { room.timers.push(setTimeout(() => { try { fn(); } catch (e) { console.error(e); } }, ms)); }

// 每次牌局有變化：通知大家，並安排電腦／逾時的動作
function onChange(room) {
  broadcast(room);
  clearTimers(room);
  const T = room.table;
  if (!T || T.phase === 'end') return;
  if (T.phase === 'turn') {
    const p = T.turn, s = room.seats[p];
    if (s.bot) later(room, BOT_DELAY, () => T.phase === 'turn' && T.turn === p && T.act(p, T.bot(p)));
    else if (!online(s)) later(room, AWAY, () => T.phase === 'turn' && T.turn === p && T.act(p, T.bot(p)));
    return;
  }
  if (T.phase === 'claim') {
    const cl = T.claim;
    for (const q of Object.keys(cl.opts).map(Number)) {
      if (q in cl.resp) continue;
      const s = room.seats[q];
      const go = () => { if (T.claim === cl && !(q in cl.resp)) T.act(q, s.bot ? T.bot(q) : (online(s) ? { type: 'pass' } : T.bot(q))); };
      later(room, s.bot ? CLAIM_BOT : online(s) ? CLAIM_HUMAN : 3000, go);
    }
  }
}

function startGame(room) {
  const used = new Set(room.seats.filter(Boolean).map(s => s.name));
  const free = BOT_NAMES.filter(n => !used.has(n));
  for (let i = 0; i < 4; i++) if (!room.seats[i]) room.seats[i] = { bot: true, name: free.shift() || '電腦' + (i + 1), pid: 'bot' + i };
  room.ready.clear();
  const T = new MJTable({ names: room.seats.map(s => s.name), onChange: () => onChange(room) });
  T.dealer = T.firstDealer = Math.floor(Math.random() * 4);
  room.table = T; room.phase = 'play';
  T.newHand();
}

function attach(server) {
  const wss = new WebSocketServer({ noServer: true });
  wss.on('connection', ws => {
    let room = null, pid = null;
    ws.on('message', raw => {
      let m; try { m = JSON.parse(raw); } catch { return; }
      if (m.t === 'ping') return send(ws, { t: 'pong' });
      if (m.t === 'create' || m.t === 'join') {
        pid = clean(m.pid, 40) || Math.random().toString(36).slice(2);
        const name = clean(m.name, 8) || '玩家';
        if (m.t === 'create') { room = makeRoom(newCode()); rooms.set(room.code, room); room.hostPid = pid; }
        else {
          room = rooms.get(clean(m.code, 4));
          if (!room) { room = null; return send(ws, { t: 'err', msg: '找不到這個房號，可能打錯或房間已經關閉了' }); }
        }
        let seat = seatOf(room, pid);
        if (seat < 0) seat = room.seats.findIndex(s => !s);
        if (seat < 0) seat = room.seats.findIndex(s => s && s.bot);
        if (seat < 0) { const r = room; room = null; return send(ws, { t: 'err', msg: `房間 ${r.code} 已經坐滿了` }); }
        const old = room.seats[seat];
        if (old && old.ws && old.ws !== ws) { try { old.ws.close(); } catch {} }
        room.seats[seat] = { pid, name, ws, bot: false, voice: false };
        if (room.table) room.table.names[seat] = name;
        if (!room.hostPid || !humans(room).some(s => s.pid === room.hostPid)) room.hostPid = pid;
        return room.table ? onChange(room) : broadcast(room);
      }
      if (!room) return;
      const seat = seatOf(room, pid);
      if (seat < 0) return;
      const T = room.table;
      switch (m.t) {
        case 'start': if (room.phase === 'lobby' && pid === room.hostPid) startGame(room); return;
        case 'act': if (T && m.a && typeof m.a.type === 'string') { if (!T.act(seat, { type: m.a.type, t: Number.isInteger(m.a.t) ? m.a.t : undefined })) send(ws, { t: 'err', msg: '現在不能這樣做' }); } return;
        case 'next':
          // 每個人都按「下一局」才開始；有人按了之後 2 分鐘也會自動開始（避免有人離開座位卡住）
          if (T && T.phase === 'end') {
            room.ready.add(seat);
            const go = () => {
              clearTimeout(room.readyTimer); room.ready.clear();
              if (room.table !== T || T.phase !== 'end') return;
              if (T.over) { room.table = null; startGame(room); } else T.newHand();
            };
            if (room.seats.every((s, i) => s.bot || !online(s) || room.ready.has(i))) return go();
            if (!room.readyTimer || room.ready.size === 1) { clearTimeout(room.readyTimer); room.readyTimer = setTimeout(go, 120000); room.readyAt = Date.now() + 120000; }
            broadcast(room);
          }
          return;
        case 'voice': room.seats[seat].voice = !!m.on; return broadcast(room);
        case 'rtc': {
          // 語音聊天的連線資訊，只負責轉給對方
          const to = room.seats[m.to];
          if (to && !to.bot) send(to.ws, { t: 'rtc', from: seat, data: m.data });
          return;
        }
        case 'leave': {
          if (room.phase === 'lobby') room.seats[seat] = null;
          else { room.seats[seat] = { bot: true, name: room.seats[seat].name + '(電腦)', pid: 'bot' + seat }; if (T) T.names[seat] = room.seats[seat].name; }
          const h = humans(room);
          if (pid === room.hostPid) room.hostPid = h.length ? h[0].pid : null;
          const r = room; room = null;
          if (!h.length) { clearTimers(r); rooms.delete(r.code); }
          else r.table ? onChange(r) : broadcast(r);
          return;
        }
      }
    });
    ws.on('close', () => { if (room) { const s = room.seats[seatOf(room, pid)]; if (s) s.voice = false; room.table ? onChange(room) : broadcast(room); } });
  });
  setInterval(() => {
    for (const [code, r] of rooms) {
      if (!humans(r).some(online) && Date.now() - r.touched > ROOM_IDLE) { clearTimers(r); rooms.delete(code); }
    }
  }, 60e3);
  return wss;
}

module.exports = { attach };
