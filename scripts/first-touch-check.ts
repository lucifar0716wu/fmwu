import assert from 'node:assert/strict';
import {createMatch,demoTeams,RNG,startMatch,setFormation} from '../src/engine/engine';
import {toWorld} from '../src/engine/geom';
import {onArrive} from '../src/engine/resolve';
import type {Flight,Player} from '../src/engine/types';

let count=0;
for(const side of [0,1] as const)for(const half of [1,2] as const)for(const wing of [-1,1]){
  function receive(kind:'square'|'loft'|'back'|'lost'|'mid'|'crowded'|'weak'|'mark'|'closed'|'short'){
    const s=createMatch(demoTeams(new RNG(3332)),48005);
    setFormation(s,side,'4-2-3-1');
    startMatch(s);
    s.dir=half===1?[1,-1]:[-1,1];s.phase='play';s.half=half;s.possSide=side;s.restart=null;s.t=230;
    const team=s.players.filter(q=>q.onPitch&&q.side===side);
    const set=(p:Player,u:number,w:number)=>{[p.x,p.y]=toWorld(s,side,u,w);p.vx=0;p.vy=0;p.stun=0;p.noBallUntil=0;};
    for(const q of s.players)if(q.onPitch)set(q,q.side===side?40:66,10);
    const q=team.find(p=>p.roleGroup==='AM')!;
    const from=team.find(p=>p.roleGroup==='WIDE')!;
    const opp=s.players.filter(p=>p.onPitch&&p.side!==side&&p.role!=='GK');
    set(q,kind==='mid'?68:94,34+wing*2);
    set(from,kind==='back'?72:99,kind==='back'?34:34+wing*(kind==='short'?7:17));
    if(kind==='closed')set(opp[0],97,34+wing);
    if(kind==='crowded'){set(opp[0],97,34+wing);set(opp[1],99,34+wing*2);}
    if(kind==='mark')set(opp[0],91.4,34+wing*2);
    q.attr={...q.attr,firstTouch:kind==='weak'?4:17,anticipation:kind==='weak'?4:17,composure:kind==='weak'?4:17};
    const f:Flight={t0:s.t-1.1,T:1.1,x0:from.x,y0:from.y,z0:0,x1:q.x,y1:q.y,z1:0,
      apex:kind==='loft'?3:.25,passKind:kind==='loft'?'lofted':'ground',kind:kind==='loft'?'air':'ground',
      action:'control',from:from.id,to:q.id,actor:-1,flagged:false,miscontrol:kind==='lost',corner:false,shot:null};
    Object.assign(s.ball,{x:q.x,y:q.y,z:0,mode:'flight',flight:f,owner:-1});
    onArrive(s,f);
    if(kind==='lost'){assert.notEqual(s.ball.mode,'held');return 0;}
    assert.equal(s.ball.owner,q.id);
    assert.equal(s.stats[side].passesOk,1);
    assert.equal(s.stats[side].shots,0,'接球不可强制射门');
    return s.decideAt-s.t;
  }
  const first=receive('square');
  assert.ok(first>=.15&&first<.6,'预判倒三角后应迅速处理 '+first);
  assert.ok(receive('weak')>first+.2,'基本功影响准备时间');
  assert.ok(receive('loft')>first+.3);
  assert.ok(receive('back')>first+.3);
  assert.ok(receive('mid')>first+.3);
  assert.ok(receive('crowded')>first+.25,'没有射门通道时不强制抢射');
  assert.ok(receive('mark')<.65,'身后盯防不应关闭正面通道');
  assert.ok(receive('closed')>first+.35,'正面近距离封堵时先调整');
  assert.ok(receive('short')>first+.35,'短距离对传无法提前准备');
  receive('lost');
  count+=10;
}
console.log('PASS',count,'接倒三角、身体方向、出脚空间、失误和属性');
