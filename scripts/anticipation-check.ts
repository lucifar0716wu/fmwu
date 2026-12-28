/** Position-specific estimates must reflect relevant decisions, with a preserved keeper scale. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {toAttributes,scaleAttr} from '../src/data/sofascore';
import {axisValue,type RadarProfile,type RadarPos} from '../src/data/radar';

const data=JSON.parse(readFileSync(process.env.RADAR_PATH??'public/data/radar.json','utf8')) as {players:RadarProfile[]};
const make=(pos:RadarPos,k:string,v:number)=>{
  const sample=data.players.find(p=>p.pos===pos&&p.axes.some(x=>x.key===k))!;
  const axes=sample.axes.map(a=>({...a,value:a.key===k?v:50}));
  return toAttributes({...sample,axes}).anticipation;
};
const gain=(pos:RadarPos,key:string)=>make(pos,key,85)-make(pos,key,25);
assert.ok(gain('F','attacking')>gain('F','defending'),'前锋判断进攻落点不应由防守轴主导');
assert.ok(gain('M','creativity')>0&&gain('M','tactical')>gain('M','defending'),'中场应参考组织和战术');
assert.ok(gain('D','defending')>gain('D','attacking'),'后卫应重视防守预判');
const rows=(['G','D','M','F'] as const).map(pos=>{
  const players=data.players.filter(p=>p.pos===pos);
  const pairs=players.map(p=>{
    const a=(key:string)=>axisValue(p,key,50);
    const old=pos==='G'?scaleAttr(a('anticipation')*.55+a('tactical')*.3+a('saves')*.15):
      scaleAttr(a('anticipation')*.3+a('defending')*.35+a('tactical')*.35);
    const current=toAttributes(p).anticipation;
    assert.ok(Number.isInteger(current)&&current>=1&&current<=20);
    if(pos==='G')assert.equal(old,current);
    return {old,current};
  });
  const average=(values:number[])=>+(values.reduce((s,v)=>s+v,0)/values.length).toFixed(3);
  const b=pairs.map(p=>p.current).sort((a,b)=>a-b);
  return {pos,players:pairs.length,recorded:players.filter(p=>p.axes.some(a=>a.key==='anticipation')).length,
    oldMean:average(pairs.map(p=>p.old)),mean:average(b),p10:b[Math.floor(.1*b.length)],p90:b[Math.floor(.9*b.length)],
    unchanged:pairs.filter(p=>p.old===p.current).length};
});
assert.equal(rows.reduce((n,r)=>n+r.players,0),data.players.length);
console.table(rows);
if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify(rows,null,2)+'\n');
