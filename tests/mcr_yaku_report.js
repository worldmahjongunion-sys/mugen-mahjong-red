// mcr_yaku_stats.js の出力を、役ごとの点数・出現回数・出現率の表(Markdown)にする。
// 役の一覧と点数は index.html の MCR_YAKU_MODULE_BEGIN〜END を切り出して読む(アプリ本体は変えない)。
// 使い方: node tests/mcr_yaku_report.js <mcr_yaku_stats の出力.json>
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.resolve(__dirname, '..');
const src = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const mod = src.slice(src.indexOf('// ==== MCR_YAKU_MODULE_BEGIN ===='), src.indexOf('// ==== MCR_YAKU_MODULE_END ===='));
const ctx = {}; vm.runInNewContext(mod + '\nthis.MCR_YAKU = MCR_YAKU;', ctx);
const YAKU = ctx.MCR_YAKU.YAKU;
// 公式(中国麻将竞赛规则)の81番種。実装の表に無いものを「未実装」として出す
const OFFICIAL_EXTRA = [{ name:'花牌', points:1, note:'花牌を使わないため対象外' }];

const data = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const W = data.wins.length;
const stat = {};
Object.keys(YAKU).forEach(n => { stat[n] = { wins:0, times:0 }; });
data.wins.forEach(w => w.yaku.forEach(y => { stat[y.name].wins++; stat[y.name].times += y.count; }));
const pct = (a, b) => b ? (100 * a / b).toFixed(2) + '%' : '-';

console.log(`ルール ${data.rule}  半荘 ${data.finished}/${data.matches}  局 ${data.kyoku}  和了 ${W}  流局 ${data.draws}  止まり ${data.stuck}  エラー ${data.errors.length}`);
const tsumo = data.wins.filter(w => w.isTsumo).length;
const avg = data.wins.reduce((a, w) => a + w.points, 0) / W;
const capped = data.wins.filter(w => w.rawPoints > w.points).length;
console.log(`ツモ ${tsumo}(${pct(tsumo, W)})  鳴きあり ${data.wins.filter(w => w.melds > 0).length}(${pct(data.wins.filter(w => w.melds > 0).length, W)})  平均点 ${avg.toFixed(1)}  88点で切った和了 ${capped}`);
// 和了点の分布
const bins = [[8, 8], [9, 11], [12, 15], [16, 23], [24, 31], [32, 47], [48, 63], [64, 87], [88, 999]];
console.log('\n| 和了点 | 回数 | 割合 |\n|---|---:|---:|');
bins.forEach(([a, b]) => { const n = data.wins.filter(w => w.points >= a && w.points <= b).length; console.log(`| ${a === b ? a : b >= 999 ? a + '〜' : a + '〜' + b} | ${n} | ${pct(n, W)} |`); });

console.log('\n| 点 | 役 | 和了回数 | 和了のうち | 全局のうち | 付いた数(重複込み) |\n|---:|---|---:|---:|---:|---:|');
Object.keys(YAKU).sort((a, b) => YAKU[b].points - YAKU[a].points).forEach(n => {
  const s = stat[n];
  console.log(`| ${YAKU[n].points} | ${n} | ${s.wins} | ${pct(s.wins, W)} | ${pct(s.wins, data.kyoku)} | ${s.times} |`);
});
OFFICIAL_EXTRA.forEach(x => console.log(`| ${x.points} | ${x.name}（未実装：${x.note}） | - | - | - | - |`));

// 「その役がなければ8点に届かなかった和了」の数(8点縛りの決め手になった回数)
console.log('\n| 役 | 点 | 決め手になった和了(役を抜くと8点未満) | その役が付いた和了のうち |\n|---|---:|---:|---:|');
const key = {};
data.wins.forEach(w => w.yaku.forEach(y => { if(w.points - y.points < 8) key[y.name] = (key[y.name] || 0) + 1; }));
Object.keys(key).sort((a, b) => key[b] - key[a]).forEach(n => console.log(`| ${n} | ${YAKU[n].points} | ${key[n]} | ${pct(key[n], stat[n].wins)} |`));
