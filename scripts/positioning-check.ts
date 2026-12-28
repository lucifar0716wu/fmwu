/** Compare deterministic role targets plus live movement in a frozen possession. */
import { createMatch, DEFAULT_PARAMS, demoTeams, formationTarget, RNG, setFormation, setTactics, startMatch } from '../src/engine/engine';
import { offsideLineU } from '../src/engine/actions';
import { toLocal, toWorld } from '../src/engine/geom';
import { updateMovement } from '../src/engine/movement';
import { tacMods } from '../src/engine/tactics';
import type { MatchState } from '../src/engine/types';
import { TICK } from '../src/engine/consts';

function setup(overrides: Partial<typeof DEFAULT_PARAMS>): MatchState {
  const s=createMatch(demoTeams(new RNG(710)),711,{...DEFAULT_PARAMS,...overrides});
  setFormation(s,0,'4-4-2');
  setFormation(s,1,'4-4-2');
  startMatch(s);
  s.restart=null;s.phase='play';s.possSide=1;s.ball.mode='held';
  s.ball.owner=s.players.find(p=>p.side===1&&p.slotRole==='FWD')!.id;
  s.ball.x=82;s.ball.y=7;
  for(const p of s.players) if(p.side===1&&p.role!=='GK') {
    const [u,w]=toLocal(s,p.side,p.x,p.y);
    p.x=105-u;p.y=68-w;
  }
  return s;
}
const target=(s:MatchState,pid:number) => formationTarget(s,s.players[pid],offsideLineU(s,0),tacMods(s,0));
const ok=(v:boolean,label:string,value:string)=>{console.log(`${v?'PASS':'FAIL'} ${label} · ${value}`);if(!v) failures++;};
let failures=0;

const tuckOn=setup({weakSideTuck:4}), tuckOff=setup({weakSideTuck:0,lineCompactK:0,cbCoverK:0});
const right=(s:MatchState)=>s.players.find(p=>p.side===0&&p.slotRole==='MID'&&p.slotW>50)!;
const [_,onW]=(()=>{const [u,w]=target(tuckOn,right(tuckOn).id);return [u,w] as const})();
const [__,offW]=(()=>{const [u,w]=target(tuckOff,right(tuckOff).id);return [u,w] as const})();
ok(onW<offW-1,'弱侧中场内收','目标 '+onW.toFixed(1)+'m / '+offW.toFixed(1)+'m');
// 球在中线附近横向挪动时，防守人不能瞬间横跳数米。只比较内收一项。
for(const dir of [1,-1] as const) {
  const base=setup({weakSideTuck:0}), tuck=setup({weakSideTuck:4});
  for (const s of [base,tuck]) s.dir=[dir,dir===1?-1:1];
  const targetWidth=(s:MatchState, ballW:number, wing:number)=>{
    [s.ball.x,s.ball.y]=toWorld(s,0,35,ballW);
    const p=s.players.find(p=>p.side===0&&p.onPitch&&p.slotRole==='MID'&&(p.slotW-34)*wing>16)!;
    const [x,y]=target(s,p.id);
    return toLocal(s,0,x,y)[1];
  };
  for(const wing of [-1,1]){
    const shift=(w:number)=>wing*(targetWidth(base,w,wing)-targetWidth(tuck,w,wing));
    const wide=shift(34-wing*24),middle=shift(34),edge=shift(34-wing*.1),near=shift(34+wing*24);
    ok(Math.abs(wide-4)<1e-6 && Math.abs(middle)<1e-6 && Math.abs(edge)<.1 && Math.abs(near)<1e-6,
      '内收只计算一次，球在中路或同侧时不额外收缩', [dir,wing,wide,middle,edge,near].join(' / '));
  }
}

const lineOn=setup({weakSideTuck:0,lineCompactK:1,cbCoverK:0});
const lineOff=setup({weakSideTuck:0,lineCompactK:0,cbCoverK:0});
for (const s of [lineOn,lineOff]) {
  const defender=s.players.find(p=>p.side===0&&p.slotRole==='DEF')!;
  [defender.x,defender.y]=toWorld(s,0,12,defender.slotW);
}
const defs=(s:MatchState)=>s.players.filter(p=>p.side===0&&p.slotRole==='DEF').map(p=>target(s,p.id)[0]);
const meanDepth=(s:MatchState)=>defs(s).reduce((sum,u)=>sum+u,0)/defs(s).length;
ok(meanDepth(lineOn)<meanDepth(lineOff)-1,'防线整体向同一深度移动','平均目标 '+meanDepth(lineOn).toFixed(1)+'m / '+meanDepth(lineOff).toFixed(1)+'m');

const coverOn=setup({weakSideTuck:0,lineCompactK:0,cbCoverK:1});
const coverOff=setup({weakSideTuck:0,lineCompactK:0,cbCoverK:0});
const cbs=(s:MatchState)=>s.players.filter(p=>p.side===0&&p.roleGroup==='CB');
const partner=cbs(coverOn)[0];
partner.x+=0;partner.y+=17;
const coverDistance=(s:MatchState)=>cbs(s).map(p=>Math.abs(target(s,p.id)[1]-34)).reduce((a,b)=>a+b,0);
ok(coverDistance(coverOn)<coverDistance(coverOff)-1.5,'中卫补位覆盖搭档身后的中路','横向空当 '+coverDistance(coverOn).toFixed(1)+'m / '+coverDistance(coverOff).toFixed(1)+'m');

const pressOn=setup({}),pressOff=setup({});
setTactics(pressOn,0,{pressing:1});
setTactics(pressOff,0,{pressing:0});
for(const s of [pressOn,pressOff]) {
  const carrier=s.players[s.ball.owner];
  carrier.x=74;carrier.y=34;s.ball.x=74;s.ball.y=34;
}
for(let i=0;i<120;i++) {
  pressOn.t+=TICK;pressOff.t+=TICK;
  updateMovement(pressOn);updateMovement(pressOff);
}
ok(pressOn.stats[0].pressTicks>pressOff.stats[0].pressTicks+10,'高压迫主动前压','压迫步数 '+pressOn.stats[0].pressTicks+' / '+pressOff.stats[0].pressTicks);
ok(pressOn.presser>=0,'高压迫场景存在第一逼抢人','球员 '+pressOn.presser);

if(failures)process.exit(1);
console.log('ALL PASS · 站位在进行中的对抗态测量');
