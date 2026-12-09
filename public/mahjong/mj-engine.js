// 台灣 16 張麻將：牌局流程（摸牌、補花、吃碰槓胡、流局、連莊、算錢）
// 單機版在瀏覽器裡跑，連線版在伺服器上跑，兩邊共用這份。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./mj-core'));
  else root.MJTable = factory(root.MJ);
})(typeof self !== 'undefined' ? self : this, function (MJ) {
  'use strict';
  const KEEP = 16; // 留 16 張不摸（海底）

  class Table {
    constructor(opt = {}) {
      this.base = opt.base || 100;
      this.perTai = opt.perTai || 20;
      this.names = opt.names || ['東家', '南家', '西家', '北家'];
      this.onChange = opt.onChange || (() => {});
      this.rand = opt.rand || Math.random;
      this.scores = [0, 0, 0, 0];
      this.dealer = 0; this.streak = 0; this.roundWind = 0; this.handNo = 0; this.over = false;
      this.log = [];
    }
    seatWind(p) { return (p - this.dealer + 4) % 4; }
    say(msg) { this.log.push(msg); this.logSeq = (this.logSeq || 0) + 1; if (this.log.length > 30) this.log.shift(); }

    newHand() {
      const wall = [];
      for (let t = 0; t < 34; t++) for (let k = 0; k < 4; k++) wall.push(t);
      for (let f = 34; f < 42; f++) wall.push(f);
      for (let i = wall.length - 1; i > 0; i--) { const j = Math.floor(this.rand() * (i + 1)); [wall[i], wall[j]] = [wall[j], wall[i]]; }
      this.wall = wall;
      this.players = [0, 1, 2, 3].map(() => ({ hand: [], melds: [], flowers: [], discards: [] }));
      this.handNo++; this.result = null; this.claim = null; this.turnInfo = null; this.lastDiscard = null;
      this.firstRound = true; this.log = [];
      for (let r = 0; r < 4; r++) for (let i = 0; i < 4; i++) { const p = (this.dealer + i) % 4; for (let k = 0; k < 4; k++) this.players[p].hand.push(this.wall.shift()); }
      // 開局補花
      for (let i = 0; i < 4; i++) {
        const p = (this.dealer + i) % 4, pl = this.players[p];
        let f;
        while ((f = pl.hand.findIndex(MJ.isFlower)) >= 0) { pl.flowers.push(pl.hand.splice(f, 1)[0]); pl.hand.push(this.wall.pop()); }
      }
      this.players.forEach(pl => pl.hand.sort((a, b) => a - b));
      this.say(`第 ${this.handNo} 局開始，${MJ.WIND[this.roundWind]}風圈，${this.names[this.dealer]}當莊${this.streak ? '（連 ' + this.streak + '）' : ''}`);
      this.drawFor(this.dealer, false);
    }

    left() { return this.wall.length - KEEP; }

    drawFor(p, fromBack) {
      const pl = this.players[p];
      let replaced = fromBack;
      if (this.left() <= 0) return this.endHand(null);
      let t = fromBack ? this.wall.pop() : this.wall.shift();
      while (MJ.isFlower(t)) {
        pl.flowers.push(t); this.say(`${this.names[p]} 補花 ${MJ.name(t)}`);
        if (this.left() <= 0) return this.endHand(null);
        t = this.wall.pop(); replaced = true;
      }
      pl.hand.push(t);
      this.turn = p; this.phase = 'turn';
      const c = MJ.counts(pl.hand);
      this.turnInfo = {
        p, drawn: t, kanFlower: replaced, mustDiscardOnly: false,
        canTsumo: MJ.canWin(pl.hand, pl.melds.length),
        ankans: [...new Set(pl.hand)].filter(x => c[x] === 4),
        kakans: pl.melds.filter(m => m.k === 'pon' && pl.hand.includes(m.t)).map(m => m.t),
      };
      if (this.left() <= 0) { this.turnInfo.ankans = []; this.turnInfo.kakans = []; }
      this.onChange();
    }

    // 玩家在自己回合的動作
    act(p, a) {
      if (this.phase === 'turn' && p === this.turn) return this.turnAct(p, a);
      if (this.phase === 'claim' && this.claim && this.claim.opts[p] && !(p in this.claim.resp)) return this.claimAct(p, a);
      return false;
    }

    turnAct(p, a) {
      const pl = this.players[p], ti = this.turnInfo;
      if (a.type === 'tsumo' && ti.canTsumo && !ti.mustDiscardOnly) {
        return this.endHand(p, null, { self: true, winTile: ti.drawn, kanFlower: ti.kanFlower,
          lastTile: this.left() <= 0, heaven: p === this.dealer && this.firstRound && !this.players.some(x => x.discards.length || x.melds.length) });
      }
      if (a.type === 'ankan' && ti.ankans.includes(a.t) && !ti.mustDiscardOnly) {
        for (let k = 0; k < 4; k++) pl.hand.splice(pl.hand.indexOf(a.t), 1);
        pl.melds.push({ k: 'ankan', t: a.t });
        this.say(`${this.names[p]} 暗槓`);
        return this.drawFor(p, true), true;
      }
      if (a.type === 'kakan' && ti.kakans.includes(a.t) && !ti.mustDiscardOnly) {
        // 先看有沒有人搶槓
        const opts = {};
        for (let q = 0; q < 4; q++) if (q !== p && MJ.canWin(this.players[q].hand.concat(a.t), this.players[q].melds.length)) opts[q] = { win: true };
        if (Object.keys(opts).length) {
          this.phase = 'claim';
          this.claim = { tile: a.t, by: p, opts, resp: {}, rob: true };
          this.onChange(); return true;
        }
        return this.doKakan(p, a.t), true;
      }
      if (a.type === 'discard' && pl.hand.includes(a.t)) return this.discard(p, a.t), true;
      return false;
    }

    doKakan(p, t) {
      const pl = this.players[p];
      pl.hand.splice(pl.hand.indexOf(t), 1);
      pl.melds.find(m => m.k === 'pon' && m.t === t).k = 'kan';
      this.say(`${this.names[p]} 加槓 ${MJ.name(t)}`);
      this.drawFor(p, true);
    }

    discard(p, t) {
      const pl = this.players[p];
      pl.hand.splice(pl.hand.indexOf(t), 1); pl.hand.sort((a, b) => a - b);
      pl.discards.push(t);
      this.lastDiscard = { t, by: p };
      this.turnInfo = null;
      if (p === (this.dealer + 3) % 4) this.firstRound = false;
      const opts = {};
      const canDraw = this.left() > 0;
      for (let q = 0; q < 4; q++) {
        if (q === p) continue;
        const h = this.players[q].hand, c = MJ.counts(h), o = {};
        if (MJ.canWin(h.concat(t), this.players[q].melds.length)) o.win = true;
        if (canDraw && c[t] >= 2) o.pon = true;
        if (canDraw && c[t] === 3 && q !== (p + 1) % 4) o.kan = true; // 台灣規矩：上家打的牌不能槓
        if (canDraw && q === (p + 1) % 4 && MJ.isSuit(t)) {
          const n = t % 9, chis = [];
          if (n >= 2 && c[t - 2] && c[t - 1]) chis.push(t - 2);
          if (n >= 1 && n <= 7 && c[t - 1] && c[t + 1]) chis.push(t - 1);
          if (n <= 6 && c[t + 1] && c[t + 2]) chis.push(t);
          if (chis.length) o.chi = chis; // 存順子的第一張
        }
        if (Object.keys(o).length) opts[q] = o;
      }
      if (!Object.keys(opts).length) return this.next(p);
      this.phase = 'claim';
      this.claim = { tile: t, by: p, opts, resp: {} };
      this.onChange();
    }

    next(p) {
      if (this.left() <= 0) return this.endHand(null);
      this.drawFor((p + 1) % 4, false);
    }

    claimAct(q, a) {
      const o = this.claim.opts[q];
      const ok = a.type === 'pass' || (a.type === 'win' && o.win) || (a.type === 'pon' && o.pon) || (a.type === 'kan' && o.kan) ||
        (a.type === 'chi' && o.chi && o.chi.includes(a.t));
      if (!ok) return false;
      this.claim.resp[q] = a;
      if (Object.keys(this.claim.opts).every(x => x in this.claim.resp)) this.resolve();
      else this.onChange();
      return true;
    }

    resolve() {
      const cl = this.claim, by = cl.by, t = cl.tile;
      const order = [1, 2, 3].map(i => (by + i) % 4);
      const winner = order.find(q => cl.resp[q] && cl.resp[q].type === 'win');
      this.claim = null;
      if (winner !== undefined) {
        return this.endHand(winner, by, { self: false, winTile: t, robKan: !!cl.rob, lastTile: !cl.rob && this.left() <= 0 });
      }
      if (cl.rob) return this.doKakan(by, t);
      const take = order.find(q => cl.resp[q] && (cl.resp[q].type === 'pon' || cl.resp[q].type === 'kan')) ??
        order.find(q => cl.resp[q] && cl.resp[q].type === 'chi');
      if (take === undefined) return this.next(by);
      const a = cl.resp[take], pl = this.players[take];
      this.players[by].discards.pop();
      this.firstRound = false;
      const rm = x => pl.hand.splice(pl.hand.indexOf(x), 1);
      if (a.type === 'chi') {
        for (const x of [a.t, a.t + 1, a.t + 2]) if (x !== t) rm(x);
        pl.melds.push({ k: 'chi', t: a.t, got: t });
        this.say(`${this.names[take]} 吃`);
      } else if (a.type === 'pon') {
        rm(t); rm(t); pl.melds.push({ k: 'pon', t });
        this.say(`${this.names[take]} 碰 ${MJ.name(t)}`);
      } else {
        rm(t); rm(t); rm(t); pl.melds.push({ k: 'kan', t });
        this.say(`${this.names[take]} 槓 ${MJ.name(t)}`);
        return this.drawFor(take, true);
      }
      this.turn = take; this.phase = 'turn';
      const c = MJ.counts(pl.hand);
      this.turnInfo = { p: take, drawn: null, mustDiscardOnly: true, canTsumo: false, ankans: [], kakans: [] };
      this.onChange();
    }

    endHand(w, loser, f = {}) {
      this.phase = 'end'; this.claim = null; this.turnInfo = null;
      const res = { winner: w, loser, self: !!f.self, pay: [0, 0, 0, 0], hands: this.players.map(p => p.hand.slice()) };
      if (w === null) {
        res.draw = true; this.say('流局');
        this.streak++;
      } else {
        const pl = this.players[w];
        const hand = f.self ? pl.hand.slice() : pl.hand.concat(f.winTile);
        const sc = MJ.score({ hand, melds: pl.melds, flowers: pl.flowers, winTile: f.winTile, self: f.self,
          seatWind: this.seatWind(w), roundWind: this.roundWind, lastTile: f.lastTile, kanFlower: f.self && f.kanFlower, robKan: f.robKan, heaven: f.heaven });
        res.tai = sc.tai; res.items = sc.items; res.winTile = f.winTile; res.hands[w] = hand;
        res.dealerTai = 1 + 2 * this.streak; res.dealerStreak = this.streak; res.dealer = this.dealer;
        const payers = f.self ? [0, 1, 2, 3].filter(q => q !== w) : [loser];
        for (const q of payers) {
          const dt = (w === this.dealer || q === this.dealer) ? res.dealerTai : 0;
          const amt = this.base + (sc.tai + dt) * this.perTai;
          res.pay[q] -= amt; res.pay[w] += amt;
        }
        for (let q = 0; q < 4; q++) this.scores[q] += res.pay[q];
        this.say(f.self ? `${this.names[w]} 自摸！` : `${this.names[w]} 胡了 ${this.names[loser]} 的 ${MJ.name(f.winTile)}`);
        if (w === this.dealer) this.streak++;
        else { this.dealer = (this.dealer + 1) % 4; this.streak = 0; if (this.dealer === (this.firstDealer || 0)) this.roundWind++; }
      }
      if (this.roundWind >= 4) this.over = true;
      res.over = this.over;
      this.result = res;
      this.onChange();
      return true;
    }

    // 所有人看得到的牌（電腦判斷剩幾張用）
    seenFor(p) {
      const s = new Array(34).fill(0);
      for (const pl of this.players) {
        for (const t of pl.discards) s[t]++;
        for (const m of pl.melds) {
          if (m.k === 'chi') { s[m.t]++; s[m.t + 1]++; s[m.t + 2]++; if (m.got !== undefined) s[m.got]--; }
          else if (m.k === 'pon') s[m.t] += 3;
          else if (m.k === 'kan' || pl === this.players[p]) s[m.t] += 4;
        }
      }
      return s;
    }

    // 電腦決策
    bot(p) {
      const pl = this.players[p];
      if (this.phase === 'turn' && this.turn === p) {
        const ti = this.turnInfo;
        if (ti.canTsumo) return { type: 'tsumo' };
        if (ti.ankans.length && this.rand() < 0.8) return { type: 'ankan', t: ti.ankans[0] };
        if (ti.kakans.length && this.rand() < 0.8) return { type: 'kakan', t: ti.kakans[0] };
        return { type: 'discard', t: MJ.aiDiscard(pl.hand, pl.melds.length, this.seenFor(p)) };
      }
      if (this.phase === 'claim' && this.claim && this.claim.opts[p]) {
        const o = this.claim.opts[p], t = this.claim.tile, sw = this.seatWind(p), n = pl.melds.length;
        if (o.win) return { type: 'win' };
        if (o.kan && MJ.aiWantsCall(pl.hand, n, [t, t, t], sw, this.roundWind, t, 'kan')) return { type: 'kan' };
        if (o.pon && MJ.aiWantsCall(pl.hand, n, [t, t], sw, this.roundWind, t, 'pon')) return { type: 'pon' };
        if (o.chi) for (const s of o.chi) {
          const rm = [s, s + 1, s + 2].filter(x => x !== t);
          if (MJ.aiWantsCall(pl.hand, n, rm, sw, this.roundWind, t, 'chi')) return { type: 'chi', t: s };
        }
        return { type: 'pass' };
      }
      return null;
    }

    // 某位玩家看得到的資訊（連線版用，藏住別人的手牌）
    view(p) {
      return {
        you: p, dealer: this.dealer, streak: this.streak, roundWind: this.roundWind, handNo: this.handNo, left: Math.max(0, this.left()),
        phase: this.phase, turn: this.turn, scores: this.scores, over: this.over, log: this.log.slice(-6), logSeq: this.logSeq || 0,
        players: this.players.map((pl, i) => ({ hand: i === p || this.phase === 'end' ? pl.hand : null, count: pl.hand.length,
          melds: i === p || this.phase === 'end' ? pl.melds : pl.melds.map(m => m.k === 'ankan' ? { k: 'ankan', t: null } : m), flowers: pl.flowers, discards: pl.discards, wind: this.seatWind(i) })),
        lastDiscard: this.lastDiscard,
        turnInfo: this.turnInfo && this.turnInfo.p === p ? this.turnInfo : (this.turnInfo ? { p: this.turnInfo.p } : null),
        claim: this.claim ? { tile: this.claim.tile, by: this.claim.by, rob: !!this.claim.rob, mine: this.claim.opts[p] && !(p in this.claim.resp) ? this.claim.opts[p] : null } : null,
        result: this.result,
      };
    }
  }
  return Table;
});
