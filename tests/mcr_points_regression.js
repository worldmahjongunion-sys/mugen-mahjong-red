// MCRの役判定(MCR_YAKU.evaluate)の回帰テスト(アプリ本体は変えない)。
// index.html の MCR_YAKU_MODULE_BEGIN〜END を切り出して node の vm で動かし、決まった手牌一式の役と点を記録・比較する。
// 手牌は種を決めた乱数で作る(標準形を色・数の偏りを変えて作るほか、七対・十三幺・全不靠・組合龍・役ごとのひな形)。
// 和了の形になったものだけを、役の組み合わせごとに最大 PER_SIG 件まで残す。
// 点数の上書き表を渡さない呼び方(＝複式MCRの経路)で、点数を変える前と後の結果が全件同じになることを確かめる。
// 使い方:
//   node tests/mcr_points_regression.js --out <記録.json>                  # 今の index.html で記録を作る
//   node tests/mcr_points_regression.js --compare <記録.json> [--points <上書き.json>]
//      記録の手牌を今の index.html で判定し直して突き合わせる(違いがあれば終了コード1)。
//      --points は今のモジュールの点を書き換えて試す時だけ(案の点数で何が変わるかを見る)
//   --html <ファイル> を足すと、作業フォルダの index.html の代わりにそのファイルを判定する(push前のチェックが使う)
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const PER_SIG = 2, ATTEMPTS = 300000;

function loadModule(pointsFile){
  const htmlFile = args.includes('--html') ? args[args.indexOf('--html') + 1] : path.join(ROOT, 'index.html');
  const src = fs.readFileSync(htmlFile, 'utf8');
  const a = src.indexOf('// ==== MCR_YAKU_MODULE_BEGIN ===='), b = src.indexOf('// ==== MCR_YAKU_MODULE_END ====');
  if(a < 0 || b < 0) throw new Error('MCR_YAKU_MODULE の印が見つからない');
  const ctx = {}; vm.runInNewContext(src.slice(a, b) + '\nthis.MCR_YAKU = MCR_YAKU;', ctx);
  if(pointsFile){
    const ov = JSON.parse(fs.readFileSync(pointsFile, 'utf8'));
    Object.keys(ov).forEach(n => { if(!ctx.MCR_YAKU.YAKU[n]) throw new Error('役名がない: ' + n); ctx.MCR_YAKU.YAKU[n].points = ov[n]; });
  }
  return ctx.MCR_YAKU;
}
const resultKey = r => r ? r.total + ' ' + r.shape + ' ' + r.yaku.map(y => y.name + (y.count > 1 ? '×' + y.count : '') + ':' + y.points).join(',') : 'null';

// ---- 手牌を作る ----
let seed = 20261213;
const rnd = () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const pick = a => a[Math.floor(rnd() * a.length)];
const SUITS = ['man', 'pin', 'sou'];
const tileOf = i => i < 27 ? { suit:SUITS[Math.floor(i / 9)], num:i % 9 + 1 } : i < 31 ? { suit:'wind', num:i - 26 } : { suit:'dragon', num:i - 30 };
const R = (a, b) => Array.from({ length:b - a + 1 }, (_, k) => a + k);
const NUMS = R(0, 26), HONORS = R(27, 33), ALL = R(0, 33);
const POOLS = {
  all: ALL, nums: NUMS, oneSuit: null, oneSuitHonor: null, honors: HONORS,
  terminalsHonors: [0, 8, 9, 17, 18, 26, ...HONORS], terminals: [0, 8, 9, 17, 18, 26],
  green: [19, 20, 21, 23, 25, 32], even: NUMS.filter(i => (i % 9 + 1) % 2 === 0),
  high: NUMS.filter(i => i % 9 >= 6), mid: NUMS.filter(i => i % 9 >= 3 && i % 9 <= 5), low: NUMS.filter(i => i % 9 <= 2),
  ge6: NUMS.filter(i => i % 9 >= 5), le4: NUMS.filter(i => i % 9 <= 3), simples: NUMS.filter(i => i % 9 >= 1 && i % 9 <= 7),
  reversible: [9, 10, 11, 12, 13, 16, 17, 19, 21, 22, 23, 25, 26, 31], windsDragons: HONORS, twoSuits: null
};
function poolFor(name){
  if(name === 'oneSuit'){ const s = Math.floor(rnd() * 3) * 9; return R(s, s + 8); }
  if(name === 'oneSuitHonor'){ const s = Math.floor(rnd() * 3) * 9; return [...R(s, s + 8), ...HONORS]; }
  if(name === 'twoSuits'){ const s = Math.floor(rnd() * 3); return NUMS.filter(i => Math.floor(i / 9) !== s); }
  return POOLS[name];
}
// 面子1つ：pool の中で作れる順子か刻子
function randomSet(pool, chowBias){
  for(let tries = 0; tries < 30; tries++){
    const i = pick(pool);
    if(rnd() < chowBias && i < 27 && i % 9 <= 6 && pool.includes(i + 1) && pool.includes(i + 2)) return { kind:'chow', tile:i };
    if(rnd() >= chowBias) return { kind:'pung', tile:i };
  }
  return { kind:'pung', tile:pick(pool) };
}
const setTiles = s => s.kind === 'chow' ? [s.tile, s.tile + 1, s.tile + 2] : s.kind === 'kong' ? [s.tile, s.tile, s.tile, s.tile] : [s.tile, s.tile, s.tile];
// ひな形：役ごとの面子の並び(色は回す)
function templateSets(){
  const s = Math.floor(rnd() * 3) * 9, s2 = (s + 9) % 27, s3 = (s + 18) % 27, r = Math.floor(rnd() * 7);
  const T = [
    () => ({ sets:[['chow', s], ['chow', s], ['chow', s + 6], ['chow', s + 6]], pair:s + 4 }), // 一色双龍会
    () => ({ sets:[['chow', s], ['chow', s + 6], ['chow', s2], ['chow', s2 + 6]], pair:s3 + 4 }), // 三色双龍会
    () => ({ sets:[['chow', s + r], ['chow', s + r], ['chow', s + r], ['chow', s + r]], pair:pick(ALL) }), // 一色四同順
    () => ({ sets:[['chow', s + r], ['chow', s + r], ['chow', s + r], ['pung', pick(ALL)]], pair:pick(ALL) }), // 一色三同順
    () => { const b = Math.min(r, 5); return { sets:[['pung', s + b], ['pung', s + b + 1], ['pung', s + b + 2], ['pung', s + Math.min(b + 3, 8)]], pair:pick(ALL) }; }, // 一色四節高
    () => { const b = Math.min(r, 3); return { sets:[['chow', s + b], ['chow', s + b + 1], ['chow', s + b + 2], ['chow', s + b + 3]], pair:pick(ALL) }; }, // 一色四歩高
    () => ({ sets:[['chow', s], ['chow', s + 2], ['chow', s + 4], ['chow', s + 6]], pair:pick(ALL) }), // 一色四歩高(2つ飛び)
    () => ({ sets:[['chow', s], ['chow', s + 3], ['chow', s + 6], ['pung', pick(ALL)]], pair:pick(ALL) }), // 清龍
    () => ({ sets:[['chow', s], ['chow', s2 + 3], ['chow', s3 + 6], ['pung', pick(ALL)]], pair:pick(ALL) }), // 花龍
    () => ({ sets:[['chow', s + r], ['chow', s2 + r], ['chow', s3 + r], ['pung', pick(ALL)]], pair:pick(ALL) }), // 三色三同順
    () => { const b = Math.min(r, 6); return { sets:[['pung', s + b], ['pung', s2 + b + 1], ['pung', s3 + Math.min(b + 2, 8)], ['pung', pick(ALL)]], pair:pick(ALL) }; }, // 三色三節高
    () => ({ sets:[['pung', s + r], ['pung', s2 + r], ['pung', s3 + r], ['chow', s + Math.min(r, 6)]], pair:pick(ALL) }), // 三同刻
    () => ({ sets:[['pung', 27], ['pung', 28], ['pung', 29], ['pung', 30]], pair:pick(ALL) }), // 大四喜
    () => ({ sets:[['pung', 27 + (r % 4)], ['pung', 27 + ((r + 1) % 4)], ['pung', 27 + ((r + 2) % 4)], ['pung', pick(NUMS)]], pair:27 + ((r + 3) % 4) }), // 小四喜
    () => ({ sets:[['pung', 27 + (r % 4)], ['pung', 27 + ((r + 1) % 4)], ['pung', 27 + ((r + 2) % 4)], ['chow', s + Math.min(r, 6)]], pair:pick(NUMS) }), // 三風刻
    () => ({ sets:[['pung', 31], ['pung', 32], ['pung', 33], ['chow', s + Math.min(r, 6)]], pair:pick(ALL) }), // 大三元
    () => ({ sets:[['pung', 31 + (r % 3)], ['pung', 31 + ((r + 1) % 3)], [pick(['chow', 'pung']), s + Math.min(r, 6)], ['chow', s2]], pair:31 + ((r + 2) % 3) }), // 小三元
    () => ({ sets:[['pung', 31 + (r % 3)], ['pung', 31 + ((r + 1) % 3)], ['chow', s + Math.min(r, 6)], ['chow', s2]], pair:pick(NUMS) }), // 双箭刻
    () => ({ sets:[['chow', s + 2], ['chow', s2 + 3], ['pung', s3 + 4], ['chow', s + 4]], pair:s2 + 4 }), // 全帯五
    () => ({ sets:[['chow', s], ['chow', s + 6], ['pung', pick([0, 8, 9, 17, 18, 26, ...HONORS])], ['chow', s2 + 6]], pair:pick([0, 8, 9, 17, 18, 26, ...HONORS]) }) // 全帯幺
  ];
  const t = pick(T)();
  return { sets:t.sets.map(([kind, tile]) => ({ kind, tile })), pair:t.pair };
}
function buildCase(){
  const style = rnd();
  const counts = new Array(34).fill(0);
  const add = list => list.forEach(i => counts[i]++);
  const ok = () => counts.every(c => c <= 4);
  let hand = [], melds = [];
  const flags = { isTsumo: rnd() < 0.4, seatWind: 1 + Math.floor(rnd() * 4), roundWind: 1 + Math.floor(rnd() * 4),
    isLastWall: rnd() < 0.05, isReplacement: false, isRobbingKong: false, isLastCopy: rnd() < 0.1 };
  if(style < 0.08){ // 七対
    const pool = poolFor(pick(['all', 'oneSuit', 'oneSuitHonor', 'honors', 'terminalsHonors', 'simples', 'green', 'nums']));
    for(let k = 0; k < 7; k++){ const i = pick(pool); add([i, i]); }
    if(rnd() < 0.15){ const s = Math.floor(rnd() * 3) * 9, b = Math.floor(rnd() * 3); counts.fill(0); for(let k = 0; k < 7; k++) add([s + b + k, s + b + k]); }
    if(!ok()) return null;
    counts.forEach((c, i) => { for(let k = 0; k < c; k++) hand.push(i); });
  } else if(style < 0.11){ // 十三幺
    const T13 = [0, 8, 9, 17, 18, 26, ...HONORS];
    hand = [...T13, pick(T13)];
  } else if(style < 0.16){ // 全不靠・七星不靠・全不靠＋組合龍
    const P = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
    const seq = pick(P).flatMap((suit, k) => [0, 3, 6].map(d => suit * 9 + k + d));
    const nNum = pick([7, 8, 9, 9]);
    const nums = seq.slice().sort(() => rnd() - 0.5).slice(0, nNum);
    const hons = HONORS.slice().sort(() => rnd() - 0.5).slice(0, 14 - nNum);
    if(hons.length !== 14 - nNum) return null;
    hand = [...nums, ...hons];
  } else if(style < 0.20){ // 組合龍＋面子1つ＋雀頭(副露0か1)
    const P = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
    const seq = pick(P).flatMap((suit, k) => [0, 3, 6].map(d => suit * 9 + k + d));
    add(seq);
    const set = randomSet(ALL, 0.5), pair = pick(ALL);
    add([pair, pair]);
    if(rnd() < 0.3){ add(setTiles(set)); melds.push({ ...set, open:true }); } else add(setTiles(set));
    if(!ok()) return null;
    counts.forEach((c, i) => { for(let k = 0; k < c; k++) hand.push(i); });
    melds.forEach(m => setTiles(m).forEach(i => hand.splice(hand.indexOf(i), 1)));
  } else { // 標準形
    let sets, pair;
    if(style < 0.40){ const t = templateSets(); sets = t.sets; pair = t.pair; }
    else {
      const pool = poolFor(pick(Object.keys(POOLS)));
      const bias = rnd();
      sets = [0, 1, 2, 3].map(() => randomSet(pool, bias));
      pair = pick(pool);
    }
    if(rnd() < 0.03){ // 九蓮宝燈
      const s = Math.floor(rnd() * 3) * 9;
      hand = [s, s, s, s + 1, s + 2, s + 3, s + 4, s + 5, s + 6, s + 7, s + 8, s + 8, s + 8, s + Math.floor(rnd() * 9)];
    } else {
      add([pair, pair]);
      // 副露にする面子(0〜4)。刻子はときどき槓子(明槓・暗槓)にする
      const nOpen = pick([0, 0, 0, 1, 1, 2, 2, 3, 4]);
      sets.forEach((s, k) => {
        if(s.kind === 'pung' && rnd() < 0.12) s.kind = 'kong';
        add(setTiles(s));
        if(k < nOpen || s.kind === 'kong') melds.push({ ...s, open: s.kind === 'kong' ? rnd() < 0.5 : true });
      });
      if(!ok()) return null;
      counts.forEach((c, i) => { for(let k = 0; k < c; k++) hand.push(i); });
      melds.forEach(m => setTiles(m).forEach(i => hand.splice(hand.indexOf(i), 1)));
      if(melds.some(m => m.kind === 'kong') && flags.isTsumo && rnd() < 0.3) flags.isReplacement = true;
    }
  }
  if(hand.length === 0) return null;
  const all = [...hand, ...melds.flatMap(setTiles)];
  if(countsOk(all) === false) return null;
  const winTile = pick(hand);
  if(!flags.isTsumo && rnd() < 0.03 && !melds.some(m => m.kind === 'kong')) flags.isRobbingKong = true, flags.isLastWall = false;
  return {
    concealed: hand.map(tileOf),
    melds: melds.map(m => ({ kind:m.kind, tiles:setTiles(m).map(tileOf), concealed: m.kind === 'kong' && !m.open })),
    winTile: tileOf(winTile), ...flags
  };
}
// 記録の手牌は短い文字で持つ：手の中|副露(種類1文字＋牌、伏せは x)|和了牌|ツモ・最終牌・嶺上・搶槓・絶張の0/1|自風|場風
const SC = { man:'m', pin:'p', sou:'s', wind:'w', dragon:'d' }, CS = { m:'man', p:'pin', s:'sou', w:'wind', d:'dragon' };
const enc = t => SC[t.suit] + t.num, decList = s => (s.match(/[mpswd]\d/g) || []).map(x => ({ suit:CS[x[0]], num:+x[1] }));
function encodeInput(c){
  return [c.concealed.map(enc).join(''), c.melds.map(m => m.kind[0] + (m.concealed ? 'x' : '') + m.tiles.map(enc).join('')).join(','), enc(c.winTile),
    [c.isTsumo, c.isLastWall, c.isReplacement, c.isRobbingKong, c.isLastCopy].map(b => b ? 1 : 0).join(''), c.seatWind, c.roundWind].join('|');
}
function decodeInput(code){
  const [h, ms, w, f, sw, rw] = code.split('|');
  const kinds = { c:'chow', p:'pung', k:'kong' };
  return { concealed:decList(h), melds: ms ? ms.split(',').map(m => ({ kind:kinds[m[0]], concealed:m[1] === 'x', tiles:decList(m) })) : [],
    winTile:decList(w)[0], isTsumo:f[0] === '1', isLastWall:f[1] === '1', isReplacement:f[2] === '1', isRobbingKong:f[3] === '1', isLastCopy:f[4] === '1', seatWind:+sw, roundWind:+rw };
}
function countsOk(list){ const c = new Array(34).fill(0); list.forEach(i => c[i]++); return c.every(x => x <= 4); }

if(args[0] === '--out'){
  const M = loadModule(null);
  const bySig = {}; const cases = [];
  for(let n = 0; n < ATTEMPTS; n++){
    const c = buildCase(); if(!c) continue;
    const r = M.evaluate(c); if(!r) continue;
    // 役の組み合わせ(2点以上の役だけで見る。1点の役の違いまで分けると件数が多くなりすぎる)
    const sig = r.shape + ':' + r.yaku.filter(y => y.points >= 2 || M.YAKU[y.name].points >= 2).map(y => y.name).sort().join(',');
    bySig[sig] = (bySig[sig] || 0) + 1;
    if(bySig[sig] > PER_SIG) continue;
    cases.push([encodeInput(c), resultKey(r)]);
  }
  const seen = new Set(); cases.forEach(c => c[1].split(' ').slice(2).join(' ').split(',').forEach(x => seen.add(x.split(/[×:]/)[0])));
  const missing = Object.keys(M.YAKU).filter(n => !seen.has(n));
  fs.writeFileSync(args[1], JSON.stringify({ made:new Date().toISOString(), count:cases.length, cases }));
  console.log(`記録 ${cases.length} 件（役の組み合わせ ${Object.keys(bySig).length} 通り）。出てきた役 ${Object.keys(M.YAKU).length - missing.length}/${Object.keys(M.YAKU).length}`);
  if(missing.length) console.log('出てこなかった役: ' + missing.join('、'));
} else if(args[0] === '--compare'){
  const pf = args.includes('--points') ? args[args.indexOf('--points') + 1] : null;
  const M = loadModule(pf);
  const rec = JSON.parse(fs.readFileSync(args[1], 'utf8'));
  let diffs = 0; const changedYaku = {};
  rec.cases.forEach(([code, expect], k) => {
    const now = resultKey(M.evaluate(decodeInput(code)));
    if(now !== expect){
      diffs++;
      if(diffs <= 15) console.log(`#${k} ${code}\n  前 ${expect}\n  今 ${now}`);
    }
  });
  console.log(diffs ? `違い ${diffs}/${rec.count} 件` : `同じ（${rec.count} 件）`);
  process.exit(diffs ? 1 : 0);
} else {
  console.error('使い方: --out <記録.json> ／ --compare <記録.json> [--points <上書き.json>]'); process.exit(1);
}
