// 台灣 16 張麻將：規則核心（瀏覽器與 Node 共用）
// 牌的編號 t：0-8 萬、9-17 筒、18-26 條、27-30 東南西北、31-33 中發白、34-41 花（春夏秋冬梅蘭竹菊）
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MJ = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const isFlower = t => t >= 34;
  const isHonor = t => t >= 27 && t < 34;
  const isSuit = t => t < 27;
  const suitOf = t => Math.floor(t / 9);
  const NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
  const HON = ['東', '南', '西', '北', '中', '發', '白'];
  const FLO = ['春', '夏', '秋', '冬', '梅', '蘭', '竹', '菊'];
  const SUIT = ['萬', '筒', '條'];
  const WIND = ['東', '南', '西', '北'];
  function name(t) {
    if (t < 27) return NUM[t % 9] + SUIT[suitOf(t)];
    if (t < 34) return HON[t - 27];
    return FLO[t - 34];
  }

  function counts(arr) { const c = new Array(34).fill(0); for (const t of arr) if (t < 34) c[t]++; return c; }

  // ---------- 胡牌分解：need 組面子 + 1 對 ----------
  function decompose(cnt, need) {
    const out = [];
    const melds = [];
    function rec(i, pair) {
      while (i < 34 && cnt[i] === 0) i++;
      if (i === 34) { if (melds.length === need && pair >= 0) out.push({ melds: melds.slice(), pair }); return; }
      if (melds.length > need) return;
      if (cnt[i] >= 3) { cnt[i] -= 3; melds.push({ k: 'pung', t: i }); rec(i, pair); melds.pop(); cnt[i] += 3; }
      if (isSuit(i) && i % 9 <= 6 && cnt[i + 1] && cnt[i + 2]) {
        cnt[i]--; cnt[i + 1]--; cnt[i + 2]--; melds.push({ k: 'chow', t: i }); rec(i, pair); melds.pop(); cnt[i]++; cnt[i + 1]++; cnt[i + 2]++;
      }
      if (pair < 0 && cnt[i] >= 2) { cnt[i] -= 2; rec(i, i); cnt[i] += 2; }
    }
    rec(0, -1);
    return out;
  }
  function canWin(hand, exposed) {
    const need = 5 - exposed;
    if (hand.length !== need * 3 + 2) return false;
    return decompose(counts(hand), need).length > 0;
  }
  // 聽哪些牌（hand 為打完牌後的手牌，長度 3n+1）
  function waits(hand, exposed, seen) {
    const need = 5 - exposed, c = counts(hand), out = [];
    for (let t = 0; t < 34; t++) {
      if (c[t] >= 4) continue;
      c[t]++;
      if (decompose(c, need).length) out.push(t);
      c[t]--;
    }
    return out;
  }

  // ---------- 向聽數（電腦用） ----------
  const memo = new Map();
  function groupOpts(c, honor) {
    const key = (honor ? 'h' : 's') + c.join('');
    if (memo.has(key)) return memo.get(key);
    const res = new Set();
    const a = c.slice();
    function rec(i, m, t) {
      while (i < a.length && a[i] === 0) i++;
      if (i >= a.length) { res.add(m * 16 + t); return; }
      if (a[i] >= 3) { a[i] -= 3; rec(i, m + 1, t); a[i] += 3; }
      if (!honor && i <= 6 && a[i + 1] && a[i + 2]) { a[i]--; a[i + 1]--; a[i + 2]--; rec(i, m + 1, t); a[i]++; a[i + 1]++; a[i + 2]++; }
      if (a[i] >= 2) { a[i] -= 2; rec(i, m, t + 1); a[i] += 2; }
      if (!honor && i <= 7 && a[i + 1]) { a[i]--; a[i + 1]--; rec(i, m, t + 1); a[i]++; a[i + 1]++; }
      if (!honor && i <= 6 && a[i + 2]) { a[i]--; a[i + 2]--; rec(i, m, t + 1); a[i]++; a[i + 2]++; }
      a[i]--; rec(i, m, t); a[i]++;
    }
    rec(0, 0, 0);
    // 只留下不被支配的組合
    const arr = [...res].map(v => [v >> 4, v & 15]);
    const pruned = arr.filter(([m, t]) => !arr.some(([m2, t2]) => (m2 >= m && t2 >= t) && (m2 > m || t2 > t)));
    memo.set(key, pruned);
    if (memo.size > 20000) memo.clear();
    return pruned;
  }
  function bestMT(cnt, need) {
    const groups = [groupOpts(cnt.slice(0, 9)), groupOpts(cnt.slice(9, 18)), groupOpts(cnt.slice(18, 27))];
    let hm = 0, ht = 0;
    for (let i = 27; i < 34; i++) { if (cnt[i] >= 3) hm++; else if (cnt[i] === 2) ht++; }
    let best = 0;
    for (const [m1, t1] of groups[0]) for (const [m2, t2] of groups[1]) for (const [m3, t3] of groups[2]) {
      let m = m1 + m2 + m3 + hm, t = t1 + t2 + t3 + ht;
      if (m > need) m = need;
      if (m + t > need) t = need - m;
      const v = 2 * m + t;
      if (v > best) best = v;
    }
    return best;
  }
  function shanten(hand, exposed) {
    const need = 5 - exposed, cnt = counts(hand);
    let sh = 2 * need - bestMT(cnt, need);
    for (let i = 0; i < 34; i++) if (cnt[i] >= 2) {
      cnt[i] -= 2;
      const s = 2 * need - bestMT(cnt, need) - 1;
      if (s < sh) sh = s;
      cnt[i] += 2;
    }
    return sh;
  }

  // ---------- 算台 ----------
  // ctx: { hand(含胡的那張，只有門前牌), melds:[{k:'chi'|'pon'|'kan'|'ankan', t}], flowers, winTile, self(自摸),
  //        seatWind, roundWind, lastTile(海底/河底), kanFlower(槓上開花), robKan(搶槓), heaven(天胡) }
  function score(ctx) {
    const exposed = ctx.melds.length;
    const ds = decompose(counts(ctx.hand), 5 - exposed);
    if (!ds.length) return null;
    const before = ctx.hand.slice(); before.splice(before.indexOf(ctx.winTile), 1);
    const w = waits(before, exposed);
    const single = w.length === 1;
    let best = null;
    for (const d of ds) {
      const items = [];
      const add = (n, v) => items.push([n, v]);
      const open = ctx.melds.filter(m => m.k !== 'ankan');
      const menqing = open.length === 0;
      const all = ctx.melds.map(m => ({ k: m.k === 'chi' ? 'chow' : 'pung', t: m.t, open: m.k !== 'ankan' }))
        .concat(d.melds.map(m => ({ k: m.k, t: m.t, open: false })));
      // 胡別人打的牌時，用胡的那張湊成的刻子不算暗刻
      if (!ctx.self) {
        const inChowOrPair = d.pair === ctx.winTile || d.melds.some(m => m.k === 'chow' && ctx.winTile >= m.t && ctx.winTile <= m.t + 2);
        if (!inChowOrPair) { const p = all.find(m => !m.open && m.k === 'pung' && m.t === ctx.winTile); if (p) p.open = true; }
      }
      const pungs = all.filter(m => m.k === 'pung');
      const tiles = ctx.hand.concat(...ctx.melds.map(m => m.k === 'chi' ? [m.t, m.t + 1, m.t + 2] : [m.t]));
      if (ctx.heaven) add('天胡', 16);
      if (menqing && ctx.self) add('門清自摸', 3);
      else { if (menqing) add('門清', 1); if (ctx.self) add('自摸', 1); }
      if (open.length === 5 && !ctx.self) add('全求人', 2);
      const honors = tiles.some(isHonor), suits = new Set(tiles.filter(isSuit).map(suitOf));
      if (!honors && !ctx.flowers.length && all.every(m => m.k === 'chow') && !ctx.self && !single) add('平胡', 2);
      if (all.every(m => m.k === 'pung')) add('碰碰胡', 4);
      if (!suits.size) add('字一色', 16);
      else if (suits.size === 1) add(honors ? '混一色' : '清一色', honors ? 4 : 8);
      const dragons = pungs.filter(m => m.t >= 31).length, dragonPair = d.pair >= 31;
      if (dragons === 3) add('大三元', 8);
      else if (dragons === 2 && dragonPair) add('小三元', 4);
      else if (dragons) add('三元牌', dragons);
      const winds = pungs.filter(m => m.t >= 27 && m.t <= 30).length, windPair = d.pair >= 27 && d.pair <= 30;
      if (winds === 4) add('大四喜', 16);
      else if (winds === 3 && windPair) add('小四喜', 8);
      else {
        if (pungs.some(m => m.t === 27 + ctx.roundWind)) add(WIND[ctx.roundWind] + '風圈', 1);
        if (pungs.some(m => m.t === 27 + ctx.seatWind)) add(WIND[ctx.seatWind] + '風門', 1);
      }
      const an = pungs.filter(m => !m.open).length;
      if (an >= 5) add('五暗刻', 8); else if (an === 4) add('四暗刻', 5); else if (an === 3) add('三暗刻', 2);
      if (single && open.length < 5) add('獨聽', 1);
      const fl = ctx.flowers;
      if (fl.length === 8) add('八仙過海', 8);
      else {
        const setA = [34, 35, 36, 37].every(f => fl.includes(f)), setB = [38, 39, 40, 41].every(f => fl.includes(f));
        if (setA) add('春夏秋冬', 2);
        if (setB) add('梅蘭竹菊', 2);
        const own = fl.filter(f => (f - 34) % 4 === ctx.seatWind && !((f < 38 && setA) || (f >= 38 && setB))).length;
        if (own) add('正花', own);
      }
      if (ctx.kanFlower) add('槓上開花', 1);
      if (ctx.robKan) add('搶槓', 1);
      if (ctx.lastTile) add(ctx.self ? '海底撈月' : '河底撈魚', 1);
      const tai = items.reduce((a, b) => a + b[1], 0);
      if (!best || tai > best.tai) best = { tai, items };
    }
    return best;
  }

  // ---------- 電腦 ----------
  function aiDiscard(hand, exposed, seen) {
    const c = counts(hand);
    const cands = [...new Set(hand)];
    let bestT = cands[0], bestS = 99, bestU = -1, bestIso = -1;
    for (const t of cands) {
      const h = hand.slice(); h.splice(h.indexOf(t), 1);
      const s = shanten(h, exposed);
      if (s > bestS) continue;
      let u = 0;
      const hc = counts(h);
      for (let x = 0; x < 34; x++) {
        const left = 4 - hc[x] - (seen ? seen[x] : 0);
        if (left <= 0) continue;
        h.push(x);
        if (shanten(h, exposed) < s) u += left;
        h.pop();
      }
      // 越孤立的牌越先丟（字牌、邊張）
      const iso = isHonor(t) ? (c[t] === 1 ? 3 : 0) : (t % 9 === 0 || t % 9 === 8 ? 1 : 0);
      if (s < bestS || u > bestU || (u === bestU && iso > bestIso)) { bestT = t; bestS = s; bestU = u; bestIso = iso; }
    }
    return bestT;
  }
  // 要不要吃/碰：吃碰後向聽數有變好才要
  function aiWantsCall(hand, exposed, remove, seatWind, roundWind, t, kind) {
    const before = shanten(hand, exposed);
    const h = hand.slice(); for (const x of remove) h.splice(h.indexOf(x), 1);
    if (kind === 'pon' && (t >= 31 || t === 27 + seatWind || t === 27 + roundWind)) return true;
    let best = 99;
    for (const d of new Set(h)) { const h2 = h.slice(); h2.splice(h2.indexOf(d), 1); best = Math.min(best, shanten(h2, exposed + 1)); }
    if (kind === 'kan') return shanten(h, exposed + 1) <= before && Math.random() < 0.7;
    return best < before && Math.random() < (kind === 'chi' ? 0.5 : 0.8);
  }

  return { isFlower, isHonor, isSuit, suitOf, name, counts, decompose, canWin, waits, shanten, score, aiDiscard, aiWantsCall, WIND, NUM, HON, FLO, SUIT };
});
