// 大老二遊戲規則（台灣玩法）：伺服器用來判斷出牌是否合法，以及讓電腦出牌。
// 牌用一個數字表示：v = 點數 * 4 + 花色
// 點數 r：0=3, 1=4, ... 7=10, 8=J, 9=Q, 10=K, 11=A, 12=2
// 花色 s：0=梅花 ♣, 1=方塊 ♦, 2=紅心 ♥, 3=黑桃 ♠

const R = v => Math.floor(v / 4);
const S = v => v % 4;
const CLUB3 = 0;
const TYPE_NAME = { single: '單張', pair: '對子', straight: '順子', full: '葫蘆', four: '鐵支', sf: '同花順' };

// 判斷一組牌是什麼牌型；不合法回傳 null。
// 五張只承認：順子 < 葫蘆 < 鐵支 < 同花順（不連號的同花不算）。
function classify(cards) {
  const c = [...cards].sort((a, b) => a - b), n = c.length;
  if (n === 1) return { type: 'single', n, key: c[0] };
  if (n === 2) return R(c[0]) === R(c[1]) ? { type: 'pair', n, key: c[1] } : null;
  if (n !== 5) return null;
  const cnt = {};
  for (const v of c) cnt[R(v)] = (cnt[R(v)] || 0) + 1;
  const groups = Object.entries(cnt).sort((a, b) => b[1] - a[1]);
  const flush = c.every(v => S(v) === S(c[0]));
  const straight = c.every((v, i) => i === 0 || R(v) === R(c[i - 1]) + 1);
  if (straight && flush) return { type: 'sf', n, lv: 4, key: c[4] };
  if (groups[0][1] === 4) return { type: 'four', n, lv: 3, key: +groups[0][0] };
  if (groups[0][1] === 3 && groups[1][1] === 2) return { type: 'full', n, lv: 2, key: +groups[0][0] };
  if (straight) return { type: 'straight', n, lv: 1, key: c[4] };
  return null;
}

function beats(a, b) {
  if (!b) return true;
  if (a.n !== b.n) return false;
  if (a.n === 5 && a.lv !== b.lv) return a.lv > b.lv;
  return a.key > b.key;
}

function legal(cards, last, first) {
  const k = classify(cards);
  if (!k) return false;
  if (!beats(k, last && last.k)) return false;
  if (first && !cards.includes(CLUB3)) return false;
  return true;
}

function allCombos(hand) {
  const s = [...hand].sort((a, b) => a - b), out = [];
  for (const v of s) out.push([v]);
  for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) if (R(s[i]) === R(s[j])) out.push([s[i], s[j]]);
  const n = s.length;
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) for (let d = c + 1; d < n; d++) for (let e = d + 1; e < n; e++) {
    const k = [s[a], s[b], s[c], s[d], s[e]];
    if (classify(k)) out.push(k);
  }
  return out.map(cs => ({ cs, k: classify(cs) }));
}

// 電腦出牌：回傳要出的牌（陣列），或 null 代表「過」。
function choose(hands, p, last, first) {
  const h = hands[p];
  const opts = allCombos(h).filter(o => legal(o.cs, last, first));
  if (!opts.length) return null;
  const others = [0, 1, 2, 3].filter(q => q !== p).map(q => hands[q].length);
  const danger = Math.min(...others) <= 2;
  if (!last) {
    const low = Math.min(...h);
    let pool = opts.filter(o => o.cs.includes(low));
    if (!pool.length) pool = opts;
    if (danger) {
      const multi = opts.filter(o => o.k.n > 1).sort((a, b) => b.k.n - a.k.n || a.k.key - b.k.key);
      if (multi.length) return multi[0].cs;
      return opts.sort((a, b) => b.k.key - a.k.key)[0].cs;
    }
    pool.sort((a, b) => b.k.n - a.k.n || (a.k.lv || 0) - (b.k.lv || 0) || a.k.key - b.k.key);
    return pool[0].cs;
  }
  opts.sort((a, b) => (a.k.lv || 0) - (b.k.lv || 0) || a.k.key - b.k.key);
  if (danger && hands[last.by].length <= 2) return opts[opts.length - 1].cs;
  const pick = opts[0];
  const usesTwo = pick.cs.some(v => R(v) === 12);
  if (usesTwo && Math.min(...others) > 6 && h.length > 4 && Math.random() < 0.6) return null;
  if (pick.k.n === 5 && pick.k.lv >= 3 && Math.min(...others) > 5 && Math.random() < 0.5) return null;
  return pick.cs;
}

function deal() {
  const d = [...Array(52).keys()];
  for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; }
  return [0, 1, 2, 3].map(p => d.slice(p * 13, p * 13 + 13).sort((a, b) => a - b));
}

// 剩 10 張以上扣分加倍、13 張三倍，手上還有 2 再加倍
function penalty(hand) {
  const n = hand.length;
  return n * (n === 13 ? 3 : n >= 10 ? 2 : 1) * (hand.some(v => R(v) === 12) ? 2 : 1);
}

module.exports = { classify, beats, legal, choose, deal, penalty, TYPE_NAME, CLUB3 };
