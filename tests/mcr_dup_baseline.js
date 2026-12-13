// 複式MCRの通しの記録(点数・役・IMP・順位)を取り、変更の前と後で同じかを比べる道具(アプリ本体は変えない)。
// 親の画面は使わず、1局ごとに4卓を裏卓モード(4人ともCPUのAI・待ち時間なし)で1つずつ開く：
//   1卓目は並びを渡さずにふつうにシャッフル(乱数は種で固定)→ その136枚の並び(DUPLICATE_DEAL)を2〜4卓目に渡す。
//   4卓の局の記録を親と同じ形(entry.tables)にまとめ、IMP・順位はページの関数(duplicateKyokuImps・duplicateStandings)で出す。
// 使い方:
//   node tests/mcr_dup_baseline.js --out <記録.json> [半荘の数=10]      # 記録を取る
//   node tests/mcr_dup_baseline.js --compare <前.json> <後.json>        # 2つの記録を突き合わせる(違いがあれば終了コード1)
const fs = require('fs'), path = require('path'), http = require('http');
const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);

if(args[0] === '--compare'){
  const a = JSON.parse(fs.readFileSync(args[1], 'utf8')), b = JSON.parse(fs.readFileSync(args[2], 'utf8'));
  let diffs = 0;
  const n = Math.max(a.matches.length, b.matches.length);
  for(let m = 0; m < n; m++){
    const x = a.matches[m], y = b.matches[m];
    if(!x || !y){ console.log(`半荘${m + 1}: 片方にしかない`); diffs++; continue; }
    const kn = Math.max(x.kyoku.length, y.kyoku.length);
    for(let k = 0; k < kn; k++){
      const s1 = JSON.stringify(x.kyoku[k]), s2 = JSON.stringify(y.kyoku[k]);
      if(s1 !== s2){ diffs++; if(diffs <= 20) console.log(`半荘${m + 1} 局${k + 1}: 違う\n  前 ${s1}\n  後 ${s2}`); }
    }
    if(JSON.stringify(x.standings) !== JSON.stringify(y.standings)){ diffs++; console.log(`半荘${m + 1}: 最終順位が違う`); }
  }
  const kyoku = a.matches.reduce((s, m) => s + m.kyoku.length, 0);
  console.log(diffs ? `違い ${diffs} か所` : `同じ（${a.matches.length}半荘・${kyoku}局・4卓）`);
  process.exit(diffs ? 1 : 0);
}

const outFile = args[0] === '--out' ? args[1] : null;
if(!outFile){ console.error('使い方: --out <記録.json> [半荘の数] ／ --compare <前.json> <後.json>'); process.exit(1); }
const MATCHES = +(args[2] || 10);
const { chromium } = require(path.join(ROOT, 'node_modules', 'playwright'));

const head = `(function(){const cfg=JSON.parse(decodeURIComponent(location.hash.slice(5)));
let s=cfg.seed>>>0;Math.random=function(){s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};
window.__DUP_SIM__={token:'h'+cfg.table,table:cfg.table,ruleId:'mcrFukushiki',matchState:cfg.matchState,deal:cfg.deal||undefined};
window.__H={wins:[],entry:null,done:null,errors:[]};
window.addEventListener('error',e=>window.__H.errors.push(String(e.message||e)));})();`;
const tail = `(function(){const H=window.__H;
const oR=showResult;showResult=function(seat,result,loserSeat){
  try{H.wins.push({seat,isTsumo:!!result.isTsumo,loser:loserSeat||null,points:result.points,rawPoints:result.rawPoints,yaku:(result.yaku||[]).map(y=>[y.name,y.points,y.count||1])});}catch(e){H.errors.push('hook:'+e.message);}
  return oR.apply(this,arguments);};
const oK=recordDuplicateKyoku;recordDuplicateKyoku=function(){const r=oK.apply(this,arguments);
  const e=duplicateKyokuLog[duplicateKyokuLog.length-1];H.entry=JSON.parse(JSON.stringify({kyoku:e.kyoku,deltas:e.deltas,winds:e.winds,byWind:e.byWind,outcome:e.outcome,melded:e.melded}));
  H.deal=DUPLICATE_DEAL.map(t=>t.suit[0]+t.num).join('');return r;};
const oS=showNormalResultActions;showNormalResultActions=function(next){
  if(!H.done)H.done={ended:false,next:buildNextMatchState(next,scores,riichiSticks,chips)};return oS.apply(this,arguments);};
const oE=endMatchWith;endMatchWith=function(){if(!H.done)H.done={ended:true};return oE.apply(this,arguments);};
})();`;

function serve(){
  let html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  html = html.replace('<head>', '<head><script>' + head + '</script>');
  html = html.replace(/<\/body>(?![\s\S]*<\/body>)/, '<script>' + tail + '</script></body>');
  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(req.url.split('?')[0].split('#')[0]);
    if(p === '/' || p === '/index.html'){ res.writeHead(200, { 'Content-Type':'text/html; charset=utf-8' }); return res.end(html); }
    const f = path.join(ROOT, p);
    if(!f.startsWith(ROOT)){ res.writeHead(403); return res.end(); }
    fs.readFile(f, (e, d) => { if(e){ res.writeHead(404); return res.end(); } res.writeHead(200); res.end(d); });
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r({ server, url:`http://127.0.0.1:${server.address().port}/index.html` })));
}

(async () => {
  const t0 = Date.now();
  const { server, url } = await serve();
  const browser = await chromium.launch(); const page = await (await browser.newContext()).newPage();
  const out = { matches:[], errors:[], stuck:0 };
  const open = async (cfg) => {
    await page.goto('about:blank');
    await page.goto(url + '#cfg=' + encodeURIComponent(JSON.stringify(cfg)));
    await page.waitForFunction(() => window.__H && window.__H.entry && window.__H.done, null, { timeout:90000 });
    return page.evaluate(() => window.__H);
  };
  for(let m = 0; m < MATCHES; m++){
    let state = null; const log = []; const kyoku = [];
    let stuck = false;
    for(let k = 0; k < 20; k++){
      const seed = 4242421 + (m + 1) * 10007 + k * 101;
      let r0;
      try { r0 = await open({ seed, table:0, matchState:state }); } catch(e){ out.stuck++; stuck = true; console.error('止まった', m, k, 0); break; }
      // 2〜4卓目には、1卓目の局の始めの状態(state)と136枚の並びを渡す
      const deal = r0.deal.match(/[mpswd]\d/g).map(x => ({ suit:{ m:'man', p:'pin', s:'sou', w:'wind', d:'dragon' }[x[0]], num:+x[1] }));
      const entry = r0.entry; entry.tables = {};
      const rec = { kyoku:entry.kyoku, deal:r0.deal, tables:[{ byWind:entry.byWind, outcome:entry.outcome, wins:r0.wins }] };
      out.errors.push(...r0.errors);
      for(let t = 1; t < 4; t++){
        let r;
        try { r = await open({ seed: seed + t, table:t, matchState:state, deal }); } catch(e){ out.stuck++; stuck = true; console.error('止まった', m, k, t); break; }
        out.errors.push(...r.errors);
        if(r.deal !== r0.deal) out.errors.push(`並びが違う 半荘${m + 1} 局${k + 1} 卓${t + 1}`);
        entry.tables[t] = { deltas:r.entry.deltas, winds:r.entry.winds, byWind:r.entry.byWind, outcome:r.entry.outcome, melded:r.entry.melded };
        rec.tables.push({ byWind:r.entry.byWind, outcome:r.entry.outcome, wins:r.wins });
      }
      if(stuck) break;
      log.push(entry);
      rec.imps = await page.evaluate(e => duplicateKyokuImps(e), entry);
      kyoku.push(rec);
      if(r0.done.ended) break;
      state = r0.done.next; state.duplicateLog = log.slice();
    }
    const standings = await page.evaluate(l => { const st = duplicateStandings(l); return { kyokuCount: st.kyokuCount, players: st.players.map(p => [p.id, p.team, p.total, p.rank]), teams: st.teams }; }, log).catch(e => ({ error:String(e) }));
    out.matches.push({ kyoku, standings });
    console.log(`半荘 ${m + 1}/${MATCHES}  局 ${kyoku.length}  ${Math.round((Date.now() - t0) / 1000)}秒`);
  }
  fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
  console.log('完了', out.matches.length, '半荘', 'エラー', out.errors.length, '止まり', out.stuck, Math.round((Date.now() - t0) / 1000) + '秒');
  await browser.close(); server.close();
})();
