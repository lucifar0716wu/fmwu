/** Run from the project root. A report is published only after all stages pass. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,relative} from 'node:path';

const [tag='match-release',option]=process.argv.slice(2);
assert.match(tag,/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/);
const root='docs/validation',dir=join(root,tag);
const json=f=>JSON.parse(readFileSync(f,'utf8'));
const get=(key,path=dir)=>json(join(path,key+'.json'));
const withSupplement=tag==='cover-release'||tag==='window-release';
const required=['quick','batch','experiments','samples','watch','browser'];
const fingerprint=files=>{
  const hash=createHash('sha256');
  for(const file of files.sort())hash.update(relative('.',file).replaceAll('\\','/')).update('\0').update(readFileSync(file)).update('\0');
  return hash.digest('hex');
};
const source=d=>readdirSync(d,{recursive:true,encoding:'utf8'}).filter(k=>/\.(ts|tsx|css|mjs)$/.test(k)).map(k=>join(d,k));
const revision={
  engine:fingerprint([...source('src/engine'),...source('src/data'),'src/ui/squads.ts','src/ui/teamCatalog.ts','scripts/lib/fixtures.ts']),
  roster:fingerprint(['public/data/radar.json']),
  project:fingerprint([...source('src'),...source('scripts'),'package.json',...(existsSync('package-lock.json')?['package-lock.json']:[])])
};
const stages=required.map(k=>existsSync(join(dir,k+'-run.json'))?get(k+'-run'):{stage:k,state:'pending',results:[]});
for(const [index,r] of stages.entries()){
  if(r.state==='pending')continue;
  assert.equal(r.stage,required[index]);
  assert.deepEqual(r.revision,revision,'工作树与报告版本不一致 '+r.stage);
  assert.equal(r.tag,tag);
  assert.ok(r.results.every(row=>row.ok),r.stage+' 存在失败项');
}
const n=(v,k=3)=>{assert.ok(Number.isFinite(v),'缺少数值');return v.toFixed(k)};
const pct=(v,k=1)=>n(100*v,k)+'%';
const signed=(v,k=3)=>(v>0?'+':'')+n(v,k);
const diff=(value,scale=1,k=3)=>signed(value.delta*scale,k)+' ['+value.ci95.map(z=>n(z*scale,k)).join(', ')+']';
const names={demo:'虚构队',real:'真实队',ui:'选队页'};
const lines=[];
const line=(...rows)=>lines.push(...rows);
const table=(labels,rows)=>{
  line('| '+labels.join(' | ')+' |','| '+labels.map((_,i)=>i?'---:':'---').join(' | ')+' |');
  for(const row of rows){assert.equal(row.length,labels.length);line('| '+row.join(' | ')+' |')}
  line('');
};
const keys=['goals','shots','onTarget','xg','corners','fouls','offsides','conversion'];
const ranges=[[2.4,3.2],[22,30],[7,11],[2.2,3.2],[8,13],[18,30],[2,6],[.08,.14]];
const data=[];
for(const seed of [2026,8675309])for(const mode of ['demo','real','ui']){
  const f=mode+'-'+seed+'-500';
  if(!existsSync(join(dir,f+'.json')))continue;
  const report=get(f);
  assert.equal(report.seed,seed);
  assert.equal(report.mode,mode);
  assert.equal(report.matches,500);
  assert.equal(report.aiMode,'on');
  for(const [i,k]of keys.entries()){
    const v=report.mean[k],[min,max]=ranges[i];
    assert.ok(v>=min&&v<=max,f+' '+k+' 超出约定区间 '+v);
  }
  assert.ok(Math.abs(report.mean.goals/report.mean.shots-report.mean.conversion)<.00002);
  const scores=Object.entries(report.scorelines);
  assert.equal(scores.reduce((s,[,c])=>s+c,0),500);
  for(const [key,calc]of [['goals',(h,a)=>h+a],['draws',(h,a)=>Number(h===a)],['homeWins',(h,a)=>Number(h>a)]]){
    const total=scores.reduce((sum,[score,c])=>sum+calc(...score.split('-').map(Number))*c,0);
    assert.ok(Math.abs(total/500-report.mean[key])<.00002,f+' '+key+' 与比分分布不符');
  }
  data.push(report);
}
if(option==='--status'){
  console.log(JSON.stringify({tag,project:revision.project.slice(0,12),stages:stages.map(s=>[s.stage,s.state,s.results.length]),checkedBatches:data.length,criteriaChecked:data.length*keys.length}));
  process.exit(0);
}
assert.equal(data.length,6);
for(const s of stages)assert.ok(s.state==='passed'&&s.results.length>0,'未完成 '+s.stage);
const distribution=get('distribution');
assert.ok(distribution.passed&&distribution.scenarios.length===6);
assert.deepEqual(distribution.groups.map(g=>g.matches),[1000,1000,1000]);
const previous=[get('before-demo',root),get('before-real',root),get('high-v5-ui-2026-500',root)];
for(const p of previous){assert.equal(p.matches,500);assert.equal(p.seed,2026)}
const row=(label,m)=>[label,...keys.map(k=>k==='conversion'?pct(m[k],2):n(m[k])),pct(m.draws)];
line('# 单场比赛验收报告','',
  '项目 '+revision.project.slice(0,12)+'，引擎 '+revision.engine.slice(0,12)+'，名单 '+revision.roster.slice(0,12)+'。每行 500 场，除比例外均为双方全场合计的均值。','',
  '## 比赛分布','',
  '三类阵容各用两个种子，共 3,000 场。原始基线沿用旧对阵安排。新版每两场交换主客场，并独立平衡开球权。前后对比用于观察整体变化，主客场差异另看镜像组。','');
table(['分组','进球','射门','射正','xG','角球','犯规','越位','转化率','平局'],[
  ['目标','2.4–3.2','22–30','7–11','2.2–3.2','8–13','18–30','2–6','8–14%','—'],
  ...previous.map(p=>row('旧版 '+names[p.mode]+' 2026',p.mean)),
  ...data.map(p=>row(names[p.mode]+' '+p.seed,p.mean))
]);
line('真实队使用历史轮换阵型，选队页使用游戏内默认首发和阵型。各组内部两批种子独立，不同阵容组可共享比赛种子。','');
table(['分组','主胜','平局','客胜','主队进球','客队进球','0 比 0','至少 3 球','净比赛分钟','满分人数'],
  distribution.groups.map(g=>{const v=g.values;return [names[g.mode],pct(v.homeWins),pct(v.draws),pct(1-v.homeWins-v.draws),n(v.homeGoals),n(v.awayGoals),pct((g.scorelines['0-0']??0)/g.matches),pct(v.over25),n(v.liveMin,2),n(v.tens)]}));
table(['分组','抢断成功','线路拦截','传球','传球成功率','易主','黄牌','红牌','终场体能'],
  distribution.groups.map(g=>{const v=g.values;return [names[g.mode],n(v.tackles,1),n(v.interceptions,1),n(v.passes,1),pct(v.accuracy),n(v.switches,1),n(v.yellows,2),n(v.reds,3),pct(v.endFitness)]}));
line('## 战术对照','',
  '每项使用相同阵容、对手和 120 对种子，双方教练关闭，主客与开球权均衡。每次只改一个变量。表中为右侧设置减左侧设置，方括号为配对差的近似 95% 置信区间。过程指标的变化不能直接推断胜率。','');
const tests=['demo','real'].map(mode=>get('tactics-'+mode));
const observations=[['directness','直接度','传球距离（米）',1],['pressing','逼抢','高位逼抢（秒）',.1],['progChannel','推进通道','传向边路（次）',1],['overlap','套边','边路前插（次）',1],['attackTransition','反击','夺回球后推进率（百分点）',1],['line','防线','防线纵深（米）',1]];
for(const [i,t] of tests.entries()){
  assert.equal(t.mode,['demo','real'][i]);
  assert.deepEqual(t.scenarios.map(v=>v.primaryMetric),['passLength','highPressTicks','widePasses','wideRuns','regainProgressRate','lineDepth']);
}
table(['设置','观察指标','虚构队','真实队'],observations.map(([key,name,label,scale])=>{
  const pair=tests.map(t=>{assert.equal(t.pairs,120);assert.equal(t.matchSeed,826120);assert.equal(t.ai,false);assert.ok(t.balancedSideAndKick);const m=t.scenarios.find(s=>s.changed===key);assert.ok(m?.primaryDirectionSupported,key);return m});
  assert.equal(pair[0].a,pair[1].a);assert.equal(pair[0].b,pair[1].b);
  return [name+' '+pair[0].a+' → '+pair[0].b,label,...pair.map(s=>diff(s.metrics[s.primaryMetric],scale,2))];
}));
if(withSupplement){
  line('以下同组比较同时给出机会成本。正负数为右侧战术减左侧，体能为终场场上球员均值之差。禁区内起脚包括点球，边路射门按起脚时球员的边锋、翼卫、边后卫位置统计。','');
  for(const t of tests){
    line('**'+names[t.mode]+'的战术取舍**','');
    table(['设置','本方 xG','对手 xG','净 xG 与 95% 区间','禁区射门','边路起脚','每次射门 xG','体能百分点'],t.scenarios.map(s=>{
      const m=s.metrics;
      return [observations.find(o=>o[0]===s.changed)[1],signed(m.xg.delta),signed(m.opponentXg.delta),diff(m.netXg),signed(m.boxShots.delta,2),signed(m.wideShots.delta,2),signed(m.shotQuality.delta),signed(m.endFitness.delta*100,1)];
    }));
  }
}
line('## 阵型、实力与初始方向','',
  '阵型组固定阵容与对手，每组遍历四种阵型，关闭教练和主场修正。净 xG 为本方减对手，表中比较同组内换阵相对 4-4-2 的变化。','');
const shapeTests=['demo','real'].map(m=>get('shapes-'+m));
for(const s of shapeTests){assert.equal(s.n,128);assert.equal(s.matches,512);assert.equal(s.overall.length,4)}
table(['阵型','虚构队净 xG 差','真实队净 xG 差'],shapeTests[0].overall.map(x=>[x.name,...shapeTests.map(s=>diff(s.overall.find(k=>k.name===x.name).vs442))]));
const independentShapes=['natural','uniform'].map(arm=>get('shape-independent-'+arm));
for(const [i,s] of independentShapes.entries()){
  assert.equal(s.arm,['natural','uniform'][i]);
  assert.equal(s.seed,1743851);
  assert.equal(s.n,128);
  assert.equal(s.matches,256);
  assert.equal(s.ai,false);
  assert.equal(s.homeAdv,0);
  assert.equal(s.homeShotK,0);
  assert.ok(Math.abs(s.overall.own.delta-s.overall.against.delta-s.overall.net.delta)<.00021);
}
line('独立复核使用另外 128 组虚构阵容。每组固定双方球员，比较 4-3-3 相对 4-4-2 的变化。第二组把同队外场球员的每项能力统一为该队均值并移除特性，保留位置与职责。对手为 3-5-2 的分组每组仅 32 对。','');
table(['观察指标','原始阵容','统一外场能力'],[
  ...[['shots','本方射门'],['oppShots','对手射门'],['own','本方 xG'],['against','对手 xG'],['net','净 xG'],['wide','本方边路球员 xG'],['oppSt','对方中锋 xG']].map(([k,label])=>[label,...independentShapes.map(s=>diff(s.overall[k]))]),
  ['仅对阵 3-5-2 的净 xG',...independentShapes.map(s=>diff(s.byRival['3-5-2'].net))]
]);
const strength=get('strength');
assert.equal(strength.matches,500);
line('真实队按开球前首发能力分组，强方胜 '+pct(strength.strongerWin)+'，平 '+pct(strength.draw)+'，负 '+pct(strength.strongerLoss)+'。首发能力差距最大的四分之一对局中，强方胜率为 '+pct(strength.quartiles.at(-1).strongerWin)+'。','');
const independent=tag==='match-release'?'../air-release/mirror-independent-candidate':'mirror-independent';
for(const [key,nGroup,seed,base,kind] of [['mirror',96,462001,292711,'正式'],[independent,128,6017143,934115,'独立']]){
  const m=get(key);
  assert.equal(m.matches,8*nGroup);assert.equal(m.pairs,nGroup);
  assert.equal(m.seed,seed);assert.equal(m.squadBase,base);
  assert.equal(m.independentSeeds,m.matches);assert.equal(m.cluster,'squad');
  assert.equal(m.ai,'off');assert.equal(m.homeAdv,0);assert.equal(m.homeShotK,0);
  line('['+kind+'镜像]('+key+'.json) 共 '+m.pairs+' 组、'+m.matches+' 场。每组使用同一阵容，交叉交换身份、先开球权和初始方向，每场独立种子。区间按阵容分组计算。','');
  table(['对照','进球差','射门差','xG 差'],[['side','主队 − 客队'],['firstKick','先开球 − 后开球'],['reversed','初始向右 − 向左'],['sourceSide','原阵容 − 镜像']].map(([key,label])=>[label,...['goals','shots','xg'].map(k=>diff(m.effects[key][k]))]));
}
line('## 球员行为与评分','');
const roleData=['demo','real'].map(m=>get('roles-'+m));
const keepers=['demo','real'].map(m=>get('keepers-'+m));
for(const set of [...roleData,...keepers]){
  assert.equal(set.pairs,64);assert.equal(set.ai,false);
  assert.ok(set.sideBalanced&&set.kickoffBalanced);
  assert.equal(set.matches,set.pairs*2*(set.selectedRoles?.length??1));
}
const roles=[['IWB','内收边后卫','离中轴距离（米）','meanAbsW',1],['WCB','宽中卫','离中轴距离（米）','meanAbsW',1],['WB','翼卫','离中轴距离（米）','meanAbsW',1],['CB_BALL','出球中卫','推进传球占比（百分点）','progressiveShare',100],['DLP','组织后腰','纵向位置（米）','meanU',1],['B2B','前插中场','进入禁区（次）','boxEntries',1],['B2B','前插中场','禁区接球（次）','boxReceives',1],['AP','组织核心','回撤（次）','drop',1],['IF','内切边锋','离中轴距离（米）','meanAbsW',1],['TM','支点中锋','回撤（次）','drop',1]];
line('各角色使用相同球员和对手，仅更换被测角色，每种阵容各 64 对。离中轴距离越小越靠中路，纵向位置越大越接近对方球门。','');
table(['角色','行为','虚构队变化','真实队变化'],[
 ...roles.map(([key,label,metric,property,scale])=>[label,metric,...roleData.map(t=>diff(t.roles[key].metrics[property],scale,2))]),
 ['清道夫门将','防守站位（米）',...keepers.map(t=>diff(t.metrics.meanKeeperU,1,2))]
]);
const sweepCount=(t,k)=>Math.round(t.metrics[k].sweeper*t.pairs);
table(['清道夫门将','禁区外追球目标','直接解围','尝试落空','对手 xG 差'],keepers.map(t=>[names[t.mode],...['outsideTargets','outsideClearances','outsideMisses'].map(k=>sweepCount(t,k)),diff(t.metrics.opponentXg)]));
line('禁区外追球只统计追向中路传球落点的情况。每组各用一支固定球队，少量出击无法说明该角色能否稳定减少失球。','');
if(withSupplement){
  const first=get('../match-release/wing-study-main');
  const wb=get('wing-study');
  const cm=get('midfield-study');
  for(const s of [first,wb,cm]){assert.equal(s.pairs,64);assert.equal(s.matches,128)}
  assert.equal(wb.seed,740433);assert.equal(first.seed,wb.seed);
  assert.equal(cm.seed,479105);assert.equal(cm.homeAdv+cm.homeShotK,0);assert.equal(cm.ai,false);
  line('### 边路失守时的实际回防位置','',
    '同一场比赛每半秒记录一次坐标，先算场均，再对各场等权平均。对手在距球门 32 米内、距中轴至少 12 米的边路控球，距丢球至少 4 秒。','',
    '3-5-2 对 4-3-3，排除上抢和协防中的弱侧翼卫。后点保护要求站在弱侧，距中轴不足 18 米，且纵向最多比三中卫平均线靠前 6 米。每版各 64 对、128 场，同时切换两侧球员的角色和职责。表内区间表示同版本支援翼卫减进攻边锋，跨版本列只作描述。','');
  table(['版本','指标','进攻边锋','支援翼卫','配对差与 95% 区间'],[first,wb].flatMap((s,i)=>[
    ['gap','相对中卫线（米）',1],['cover','后点保护率（%）',100],['attacking','本方推进时纵深（米）',1],['xga','对手 xG',1]
  ].map(([key,label,k])=>{
    const v=s.metrics[key];
    return [i?'当前':'改前',label,n(v.wide*k,2),n(v.wing*k,2),diff(v,k,2)];
  })));
  line('4-4-2 对 4-3-3，只开关中场保护逻辑。双中场至少一人距球门 16.5 至 25 米、横向距中轴至多 9 米计为覆盖。近点距离按两名中场中更靠近该区域中心的球员计算。双方 AI 与主场加成关闭。64 对比赛平衡主客、方向及开球权。','');
  table(['指标','关闭','开启','配对差与 95% 区间'],[
    ['coverage','前沿覆盖率（%）',100],['both','两人同时进入（%）',100],['distance','距区域中心（米）',1],
    ['attackDepth','本方推进时纵深（米）',1],['xg','本方 xG',1],['xga','对手 xG',1]
  ].map(([key,label,k])=>{const v=cm.metrics[key];return [label,n(v.base*k,2),n(v.trial*k,2),diff(v,k,2)]}));
  line('进攻位置只在己方持球推进到距本门 60 至 85 米时采样。站位变化能说明球员如何响应职责。失球风险还需结合对手 xG 区间判断。详见[翼卫原版](../match-release/wing-study-main.json)、[翼卫新版](wing-study.json)和[双中场](midfield-study.json)。','');
}
const keepStudy=['demo','real','ui'].map(mode=>get('keeper-'+mode));
for(const k of keepStudy){assert.equal(k.count,64);assert.equal(k.groups.all.far+k.groups.all.reversed,0)}
line('三类球队各 64 场，合计 '+keepStudy.reduce((a,k)=>a+k.groups.all.saves,0)+' 次扑救。未记录反向飞行或超出触球范围的扑救。清道夫门将的站位与禁区外出击效果需分开解读。','');
const ratings=['demo','ui'].map(m=>get('ratings-'+m));
for(const r of ratings){assert.equal(r.matches,200);assert.equal(r.overall.motm,r.matches);assert.equal(r.minutes.subUnder15.rated,r.minutes.subUnder15.briefDecisive)}
table(['阵容','门将均分','后卫均分','中场均分','前锋均分','有效评分','满分','不足 15 分钟获评 / 出场'],ratings.map(r=>[names[r.mode],...['GK','DEF','MID','FWD'].map(k=>n(r.role[k].mean,2)),r.overall.rated,r.overall.tens,r.minutes.subUnder15.rated+' / '+r.minutes.subUnder15.played]));
line('按离场或终场时实际位置分组。未获评者不计入均值。短时间出场仅在有进球、助攻、红牌或门将面对足够威胁的射门时获评。','');
const ui=get('browser-revision-check'),rosterUI=get('roster-ui-check'),roleUI=get('role-ui-check');
assert.equal(ui.consoleErrors.length+rosterUI.errors.length+roleUI.errors.length,0);
assert.ok(ui.retained&&ui.pauseResumePassed&&ui.manual.logged&&ui.manual.frozen&&ui.manual.process.count===12);
assert.ok(ui.compact.activity.attack.fit&&ui.compact.activity.defence.fit);
assert.ok(ui.matchLandscape.layoutSizes.every(r=>r.fits));
assert.ok(ui.compact.timeline.collisions===0&&!ui.fullTop.overflow&&!ui.landscapeFull.overflow);
const playback=get('playback'),ops=new Map();
for(const r of playback){
 const key=JSON.stringify([r.seed,r.operations]);
 if(!ops.has(key))ops.set(key,[]);
 ops.get(key).push(r);
}
assert.ok(ops.size>=10);
for(const rows of ops.values()){
 assert.equal(rows.length,5);
 assert.equal(new Set(rows.map(r=>JSON.stringify([r.score,r.events]))).size,1);
 assert.deepEqual([...new Set(rows.map(r=>r.mode))].sort(),['extended','full','goals','instant','key']);
}
const feedback=get('feedback-render');
assert.ok(feedback.ok&&feedback.cases.length>=5&&feedback.valuesVerified>=96);
line('## 观赛与移动界面','',
  '同种子同操作共 '+ops.size+' 组、'+playback.length+' 次播放，五种模式的比分和事件数一致。比赛状态与事件内容另由 watch-store-check 校验。临场与赛后战术表核对 '+feedback.valuesVerified+' 个显示值。','',
  '生产预览主流程使用 '+ui.browser.split(/[\\/]/).at(-1)+'，主流程、角色、选队脚本均未报告控制台错误。以下为桌面浏览器模拟触控视口。','');
table(['横屏视口','顶部栏高度（像素）','球场高度（像素）','适配'],ui.matchLandscape.layoutSizes.map(r=>[r.w+' × '+r.h,r.bar,r.field,r.fits?'通过':'失败']));
if(tag==='window-release'){
  const bridge=get('../cover-release/window-equivalence').summary;
  assert.equal(bridge.pairs,48);
  assert.equal(bridge.matches,96);
  assert.equal(bridge.pairsPerMode,16);
  assert.deepEqual(bridge.modes,['demo','real','ui']);
  const cases=get('samples-run');
  assert.equal(cases.state,'passed');
  for(const name of ['rebound-cases','aerial-replay-cases','browser-injury-cases']){
    assert.deepEqual(get(name),get(name,root),'默认镜头样本与当前版本不一致 '+name);
  }
  for(const r of ui.matchLandscape.layoutSizes){
    assert.ok(r.panel.topClear&&r.panel.bottomClear&&r.panel.travel>0&&r.panel.horizontal<=1);
    assert.equal(r.panel.formations.length,9);
    assert.ok(r.panel.formations.every(f=>f.lines===1&&f.visible));
  }
  const quick=stages.find(s=>s.stage==='quick');
  const checked=quick.results.findIndex(r=>r.command==='feedback-check');
  assert.ok(checked>=0&&quick.results[checked].ok);
  const log=readFileSync(join(dir,'quick-'+(checked+1)+'-feedback-check.log'),'utf8');
  const count=Number(log.match(/逐步核对双方战术数据\s+(\d+)\s+个区间/)?.[1]);
  assert.ok(count>=900);
  line('临场和赛后按 0.1 秒模拟步核对了 '+count+' 个区间。中场调阵曾让 45 分钟调整后的 12 分钟统计提前 2.5 秒结束，漏掉 1 次传球。现在按每项数据实际发生的时刻取值。','',
    '三种阵容各 '+bridge.pairsPerMode+' 对比赛，除统计存储外，完整比赛状态和 '+bridge.totalEvents+' 条事件一致。连续统计数组最大占用 '+n(bridge.maxTraceBytes/1048576,2)+' MiB，另有离散快照。见[新旧状态比对](../cover-release/window-equivalence.json)、[边界核查](quick-'+(checked+1)+'-feedback-check.log)和[实际播放](playback.json)。','',
    '四种横屏尺寸下，战术面板首尾可操作，9 个阵型按钮文字均为一行。','');
}
const pictures=[['进攻站位','ui-activity-attack'],['防守站位','ui-activity-defence'],['起脚时刻','ui-shot-context-compact'],['横屏比赛','ui-game-landscape-568'],['临场反馈','ui-live-feedback'],['赛后战术','ui-small-process'],['伤退换人','ui-revision-mobile-replaced']];
if(withSupplement)pictures.push(['翼卫职责','role-wing-recovery'],['补录依据','roster-supplement'],['补录球员首发','roster-supplement-ready']);
const links=pictures.filter(([,name])=>existsSync(join(dir,name+'.png'))).map(([label,name])=>'['+label+']('+name+'.png)');
assert.equal(links.length,pictures.length);
line(links.join(' · '),'','## 名单与证据','');
const audit=get('league-review-applied',root),roster=json('public/data/radar.json'),totals=audit.totals;
assert.equal(roster.players.length,totals.local);
assert.equal(audit.unresolved.reduce((v,r)=>v+r.unconfirmed.length,0),totals.local-totals.matched);
if(withSupplement){
  const supplement=get('league-supplement'),add=roster.leagueSupplement.players,cn=supplement.comparison;
  assert.equal(supplement.added,totals.official-totals.matched);
  assert.equal(supplement.original,totals.local);
  assert.equal(supplement.unconfirmed,totals.local-totals.matched);
  assert.equal(supplement.total,totals.local+add.length);
  assert.equal(new Set([...roster.players,...add].map(p=>p.id)).size,supplement.total);
  assert.equal(add.length,supplement.added);
  assert.ok(add.every(p=>p.source==='league-estimate'&&p.apps==null&&p.rating==null));
  assert.ok(roleUI.duties.every(r=>r.visible&&!r.overflow));
  assert.deepEqual(roleUI.duties.map(r=>r.role+'/'+r.duty),['WB/support','WB/attack','IF/attack']);
  assert.ok(rosterUI.supplement.fit&&add.some(p=>p.name===rosterUI.newStarter));
  const dates=Object.values(roster.rosterReview.teams).map(t=>t.date).sort();
  line('个人能力快照日期为 '+roster.built.slice(0,10)+'。'+dates[0]+' 至 '+dates.at(-1)+' 核对 '+supplement.teams+' 支球队的联赛名单。原有 '+totals.local+' 人，匹配 '+totals.matched+' 人，保留 '+supplement.unconfirmed+' 名待核球员。'+supplement.clubsWithAdditions+' 队补录 '+add.length+' 人，合计可选 '+supplement.total+' 人。'+totals.overlays+' 人使用核对后的选人位置。','',
    '补录球员仅有联赛身份与位置，个人出场数和外部评分留空。用同位置、出场 1 至 5 场的球员估算，外场结合联赛样本。可手动加入首发和替补。通过手机宽度实测搜索补录、查看估算依据、选择 '+rosterUI.newStarter+' 到确认开赛。','');
  table(['联赛','球队','原数据','联赛记录','已匹配','补录','原名单待核','位置调整'],Object.entries(audit.summary).map(([key,v])=>[key,v.teams,v.local,v.official,v.matched,v.official-v.matched,v.local-v.matched,v.overlays]));
  line('按球队留出验证。下表是 16 项能力相对现有换算值的平均绝对误差，单位为能力点。对同一批球员比较不同方案，不能用它衡量球员和现实水平的差距。','');
  table(['位置','人数','固定默认值','同位置中位数','结合联赛样本','实际采用'],[['G','门将'],['D','后卫'],['M','中场'],['F','前锋'],['all','合计']].map(([k,name])=>{
    const v=cn[k],chosen=k==='all'?['G','D','M','F'].reduce((t,p)=>t+cn[p].n*cn[p][p==='G'?'pooled':'regional'].mae,0)/v.n:v[k==='G'?'pooled':'regional'].mae;
    return [name,v.n,n(v.flat.mae,3),n(v.pooled.mae,3),n(v.regional.mae,3),n(chosen,3)];
  }));
  line('详见[能力验证](league-supplement.json)、[选人记录](roster-ui-check.json)、[职责切换](role-ui-check.json)、[本次合入清单](../match-release/cover-integration.json)。','');
}else{
line('能力数据快照 '+roster.built.slice(0,10)+'。本地 '+totals.local+' 人，按球队核对 '+totals.matched+' 人，'+(totals.local-totals.matched)+' 人待核，联赛页面另有 '+(totals.official-totals.matched)+' 条未匹配记录。'+totals.overlays+' 人使用核对后的选人位置。缺乏个人数据的能力仍含估算。','');
table(['联赛','球队','本地人数','联赛记录','已匹配','选人位置调整'],Object.entries(audit.summary).map(([key,v])=>[key,v.teams,v.local,v.official,v.matched,v.overlays]));
}
line('## 验收清单','');
table(['阶段','通过项数','运行记录'],stages.map(s=>[s.stage,s.results.length,'[查看]('+s.stage+'-run.json)']));
line('原始基线见 [虚构](../before-demo.json) 和 [真实](../before-real.json)。本次原始分布见 [分布报告](distribution.json)，[镜像](mirror.json)，[实力](strength.json)，[名单核对](../league-review-applied.json)，[移动端结果](browser-revision-check.json)。','',
  '这些实验检验游戏自身的真实性、角色差异、战术响应和交互稳定性。没有商业游戏在相同阵容和操作下的对照样本，无法据此计算精确相似百分比。','');
const doc=lines.join('\n');
for(const hit of doc.matchAll(/\]\(([^)]+)\)/g))assert.ok(existsSync(join(dir,hit[1])),'失效的报告链接 '+hit[1]);
assert.ok(!/\b(undefined|NaN|Infinity)\b/.test(doc));
writeFileSync(join(dir,'REPORT.md'),doc,'utf8');
console.log(JSON.stringify({tag,tests:stages.reduce((a,s)=>a+s.results.length,0),batches:data.length,checks:keys.length*data.length,groups:ops.size,links:links.length}));
