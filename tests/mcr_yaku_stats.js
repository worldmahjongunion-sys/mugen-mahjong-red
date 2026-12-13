// MCR(国標)の役の出現回数を数える調査用の道具(アプリ本体は変えない。index.html を読んで、配る時だけ計測用の
// スクリプトを前後に足す)。MCR-NEO を裏卓モード(4人ともCPUのAI・待ち時間なし)で打たせ、和了ごとの役を記録する。
// 乱数(Math.random)は (半荘, 局の通し番号) から決まる種で毎回作り直すので、同じ引数なら同じ結果になる。
// 使い方: node tests/mcr_yaku_stats.js <出力.json> [半荘の数=70] [ルールID=mcrNeo] [点数の上書き.json]
//   出力 JSON の wins に和了ごとの役(名前・点・回数)、draws に流局の数が入る。表にするのは mcr_yaku_report.js
const fs = require('fs'), path = require('path'), http = require('http');
const ROOT = path.resolve(__dirname, '..');
const { chromium } = require(path.join(ROOT, 'node_modules', 'playwright'));
const [outFile, matchesArg, ruleArg] = process.argv.slice(2);
if(!outFile){ console.error('使い方: node tests/mcr_yaku_stats.js <出力.json> [半荘の数] [ルールID]'); process.exit(1); }
const MATCHES = +(matchesArg || 70);
const RULE = ruleArg || 'mcrNeo';

const head = `(function(){const cfg=JSON.parse(decodeURIComponent(location.hash.slice(5)));
let s=cfg.seed>>>0;Math.random=function(){s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};
window.__DUP_SIM__={token:'h',table:0,ruleId:cfg.ruleId,matchState:cfg.matchState};window.__H={wins:[],done:null,errors:[]};
window.addEventListener('error',e=>window.__H.errors.push(String(e.message||e)));})();`;
// 4つ目の引数に {"役名":点, ...} の JSON ファイルを渡すと、その点数で数える(調整案の試し。配る時だけ書き換え、本体は変えない)
const pointsFile = process.argv[5];
const override = pointsFile ? fs.readFileSync(pointsFile, 'utf8') : 'null';
const tail = `(function(){const H=window.__H;
const OV=${override};if(OV)Object.keys(OV).forEach(n=>{if(!MCR_YAKU.YAKU[n])throw new Error('役名がない:'+n);MCR_YAKU.YAKU[n].points=OV[n];});
const oR=showResult;showResult=function(seat,result,loserSeat){
  try{H.wins.push({seat,isTsumo:!!result.isTsumo,loser:loserSeat||null,points:result.points,rawPoints:result.rawPoints,
    melds:meldsToSets(seat).filter(m=>m.open).length,yaku:(result.yaku||[]).map(y=>({name:y.name,points:y.points,count:y.count||1}))});}catch(e){H.errors.push('hook:'+e.message);}
  return oR.apply(this,arguments);};
const oS=showNormalResultActions;showNormalResultActions=function(next){
  if(!H.done)H.done={ended:false,next:buildNextMatchState(next,scores,riichiSticks,chips)};return oS.apply(this,arguments);};
const oE=endMatchWith;endMatchWith=function(){if(!H.done)H.done={ended:true};return oE.apply(this,arguments);};
})();`;

function serve(){
  let html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  html = html.replace('<head>', '<head><script>' + head + '</script>');
  html = html.replace(/<\/body>(?![\s\S]*<\/body>)/, '<script>' + tail + '</script></body>');
  const MIME = { '.png':'image/png', '.svg':'image/svg+xml', '.ogg':'audio/ogg', '.mp3':'audio/mpeg', '.json':'application/json' };
  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(req.url.split('?')[0].split('#')[0]);
    if(p === '/' || p === '/index.html'){ res.writeHead(200, { 'Content-Type':'text/html; charset=utf-8' }); return res.end(html); }
    const f = path.join(ROOT, p);
    if(!f.startsWith(ROOT)){ res.writeHead(403); return res.end(); }
    fs.readFile(f, (e, d) => { if(e){ res.writeHead(404); return res.end(); } res.writeHead(200, { 'Content-Type':MIME[path.extname(f)] || 'application/octet-stream' }); res.end(d); });
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r({ server, url:`http://127.0.0.1:${server.address().port}/index.html` })));
}

(async () => {
  const t0 = Date.now();
  const { server, url } = await serve();
  const browser = await chromium.launch(); const page = await (await browser.newContext()).newPage();
  const out = { rule:RULE, matches:MATCHES, kyoku:0, draws:0, finished:0, stuck:0, wins:[], errors:[] };
  for(let m = 0; m < MATCHES; m++){
    let state = null;
    for(let k = 0; k < 40; k++){
      const seed = 7777777 + (m + 1) * 10007 + k * 101;
      await page.goto('about:blank');
      await page.goto(url + '#cfg=' + encodeURIComponent(JSON.stringify({ seed, ruleId:RULE, matchState:state })));
      let res;
      try { await page.waitForFunction(() => window.__H && window.__H.done, null, { timeout:90000 }); res = await page.evaluate(() => window.__H); }
      catch(e){ out.stuck++; console.error('止まった', m, k); break; }
      out.kyoku++; out.errors.push(...res.errors);
      if(res.wins.length === 0) out.draws++;
      res.wins.forEach(w => out.wins.push({ ...w, m, k }));
      if(res.done.ended){ out.finished++; break; }
      state = res.done.next;
    }
    if((m + 1) % 5 === 0) console.log(`半荘 ${m + 1}/${MATCHES}  局 ${out.kyoku}  和了 ${out.wins.length}  流局 ${out.draws}  ${Math.round((Date.now() - t0) / 1000)}秒`);
  }
  out.seconds = Math.round((Date.now() - t0) / 1000);
  fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
  console.log('完了', out.kyoku, '局', out.wins.length, '和了', out.draws, '流局', 'エラー', out.errors.length, '止まり', out.stuck, out.seconds + '秒');
  await browser.close(); server.close();
})();
