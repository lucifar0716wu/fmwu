/** AI 自动换人/变阵回归：AI 控制的球队应该有换人，玩家控制的球队不应被干预。 */
import { readFileSync } from 'node:fs';
import { advance, createMatch, startMatch, runToEnd, RNG, DEFAULT_PARAMS, setFormation, setTactics } from '../src/engine/engine';
import { TICK } from '../src/engine/consts';
import { MemoryRadarSource } from '../src/data/radar';
import { buildSquad, extraFromSource, type ExtraAttr } from '../src/data/sofascore';
import { updateAI } from '../src/engine/ai';
import type { Team } from '../src/engine/types';
const raw = JSON.parse(readFileSync('public/data/radar.json', 'utf8'));
const src = new MemoryRadarSource(raw.players, raw.source, raw.extras);
const names = src.teams();
const teams: Team[] = names.map((name, i) => {
  const profiles = src.byTeam(name);
  const extras: Record<string, ExtraAttr> = {};
  for (const p of profiles) { const e = extraFromSource(src, p.id); if (e) extras[p.id] = e; }
  return buildSquad(profiles, { name, short:`T${i}`, color:'#fff', color2:'#000', formation: i%2?'4-3-3':'4-4-2', extras }).team;
});
let fail = 0;
const ok = (c:boolean,m:string,d='')=>{ console.log(`${c?'PASS':'FAIL'} ${m}${d?' — '+d:''}`); if(!c)fail++; };

const N = 30;
let aiSubs=0, humanSubs=0, shifts=0, humanStaminaSubs=0, humanTactics=0, allFive=0, rapidChanges=0, tacticChanges=0, formationEvents=0, emergencyChanges=0;
const aiSubMinutes:number[]=[];
const aiSubStamina:number[]=[];
const aiSubReasons:Record<string,number>={};
for (let i=0;i<N;i++) {
  const rng=new RNG(1*1000003+i);
  const h=teams[Math.floor(rng.next()*teams.length)];
  let aw=teams[Math.floor(rng.next()*teams.length)];
  if(aw===h)aw=teams[(teams.indexOf(h)+1)%teams.length];
  const s=createMatch([h,aw],1*7919+i,{...DEFAULT_PARAMS},(i%2) as 0|1);
  // side0 = 玩家手控, side1 = AI
  s.aiSides = [false, true];
  startMatch(s);
  runToEnd(s);
  if(!s.done || !s.events.some(e=>e.type==='kickoff') || !s.stats[0].passes) throw Error('未正常开赛');
  humanSubs += s.subsUsed[0];
  aiSubs += s.subsUsed[1];
  if (s.subsUsed[1] === 5) allFive++;
  shifts += s.aiFormationShifted[1] ? 1 : 0;
  for(const e of s.events.filter(e=>e.type==='sub'&&e.side===1)) {
    aiSubMinutes.push(e.clock/60);
    const replaced=s.players.find(p=>p.id===e.second);
    if(replaced)aiSubStamina.push(replaced.stamina);
    const reason=e.detail.match(/（(.+)）/)?.[1]??'未注明';
    aiSubReasons[reason]=(aiSubReasons[reason]??0)+1;
  }
  // 玩家队伤退后保留待补位资格，由玩家选人。
  humanStaminaSubs += s.events.filter(e => e.type === 'sub' && e.side === 0 && /体能/.test(e.detail||'')).length;
  humanTactics += s.events.filter(e => e.type === 'tactic' && e.side === 0).length;
  const tacticEvents=s.events.filter(e=>e.type==='tactic'&&e.side===1&&e.changes?.length);
  formationEvents+=s.events.filter(e=>e.type==='tactic'&&e.side===1&&!e.changes?.length).length;
  tacticChanges+=tacticEvents.length;
  for(let j=1;j<tacticEvents.length;j++)if(tacticEvents[j].t-tacticEvents[j-1].t<6*60-1e-6) {
    const emergencyEvent=s.events.slice(tacticEvents[j-1].id+1,tacticEvents[j].id).some(e=>
      e.type==='injury'||(e.type==='card'&&e.card==='red')||(e.type==='sub'&&/伤退|保护伤员/.test(e.detail)));
    if(emergencyEvent)emergencyChanges++;else rapidChanges++;
  }
}
console.log(`${N}场: AI队换人=${aiSubs}(场均${(aiSubs/N).toFixed(2)}) 玩家队自动换人=${humanSubs} AI变阵=${shifts}次`);
console.log(`AI换人分钟均值=${(aiSubMinutes.reduce((a,b)=>a+b,0)/Math.max(1,aiSubMinutes.length)).toFixed(1)}′ 原因=${JSON.stringify(aiSubReasons)}`);
console.log(`AI被换下时平均体能=${(aiSubStamina.reduce((a,b)=>a+b,0)/Math.max(1,aiSubStamina.length)).toFixed(2)}，低于 0.40 的换人=${aiSubStamina.filter(v=>v<0.4).length}/${aiSubStamina.length}`);
console.log(`场均 AI 换人 ${(aiSubs/N).toFixed(2)}，用满 5 人的比赛 ${allFive}/${N}；战术调整 ${tacticChanges} 次，阵型调整 ${formationEvents} 次，急事插队 ${emergencyChanges} 次`);
ok(aiSubs > 0, 'AI 球队会自动换人', `总换人=${aiSubs}`);
ok(allFive < N, '换人决策会按比赛需要变化', `用满名额=${allFive}/${N}`);
ok(humanStaminaSubs === 0, '玩家手控球队无自动体能换人', `体能换人=${humanStaminaSubs}`);
ok(humanSubs===0,'玩家队伤退由玩家选择替补',`所有自动换人=${humanSubs}`);
ok(humanTactics === 0, '玩家手控球队无 AI 战术改动', `AI 改动=${humanTactics}`);
ok(rapidChanges === 0, 'AI 战术调整符合冷却时间', `不足 6 分钟间隔=${rapidChanges}`);
ok(tacticChanges > 0, 'AI 会根据比赛改变战术', `调整=${tacticChanges}`);

const attacking=teams.find(t=>t.formation==='4-3-3');
if(!attacking)throw Error('缺少 4-3-3 测试阵容');
const attackingTeam:Team=attacking;
const opponentTeam:Team=teams.find(t=>t!==attackingTeam)!;
const emergency=createMatch([attackingTeam,opponentTeam],88111,{...DEFAULT_PARAMS},0);
emergency.aiSides=[true,false];
if(!setFormation(emergency,0,'4-3-3'))throw Error('设置测试阵型失败');
startMatch(emergency);
const sent=emergency.players.find(p=>p.side===0&&p.onPitch&&p.role!=='GK');
if(!sent)throw Error('缺少可测试球员');
sent.sentOff=true;sent.onPitch=false;
advance(emergency,TICK);
ok(emergency.aiFormationShifted[0]&&emergency.formation[0]==='4-4-1', 'AI 少打一人后调整阵型', `阵型=${emergency.formation[0]}`);

function testTrap(progChannel:number,width:number,expected:number,expectedTeamWidth:number,label:string):void {
  const s=createMatch([attackingTeam,opponentTeam],90100+Math.round(progChannel*100),{...DEFAULT_PARAMS},0);
  s.aiSides=[true,false];
  startMatch(s);
  setTactics(s,1,{progChannel,width},'针对性测试');
  s.clock=30*60;
  s.t=30*60;
  updateAI(s);
  ok(Math.abs(s.tactics[0].pressingTrap-expected)<1e-9,label,`逼抢陷阱=${s.tactics[0].pressingTrap.toFixed(2)}`);
  ok(Math.abs(s.tactics[0].width-expectedTeamWidth)<1e-9,'AI 防守宽度匹配对手通道',`防守宽度=${s.tactics[0].width.toFixed(2)}`);
}
testTrap(0.85,0.5,0.5,0.65,'AI 对边路进攻保持陷阱中性');
testTrap(0.15,0.35,0.45,0.5,'AI 对中路进攻设置轻度赶边陷阱');
{
  const s=createMatch([attackingTeam,opponentTeam],90199,{...DEFAULT_PARAMS},0);
  startMatch(s);
  s.aiSides=[true,false];
  const human=JSON.stringify(s.tactics[1]);
  const plan=(minute:number,home:number,away:number)=>{
    s.clock=s.t=minute*60;
    s.stats[0].goals=home;
    s.stats[1].goals=away;
    updateAI(s);
    return s.tactics[0].mentality;
  };
  const attack=plan(56,0,1), cooldown=plan(59,2,1), hold=plan(64,2,1), level=plan(71,2,2), late=plan(79,2,3);
  ok(attack>0 && cooldown===attack && hold<0 && level===0 && late>attack,'同一场内追分、冷却、守成、扳平与末段加压',[attack,cooldown,hold,level,late].join(' / '));
  ok(human===JSON.stringify(s.tactics[1]),'多次比分变化不干预玩家战术');
  const changes=s.events.flatMap(e=>e.changes??[]).filter(v=>v.startsWith('心态'));
  ok(changes.length===4 && changes.every(v=>!v.includes('均衡→均衡')),'教练小幅心态变化在战术记录中可见',changes.join(' / '));
}
console.log(fail===0?'\nALL PASS':`\n${fail} FAILED`);
if(fail>0) process.exit(1);
