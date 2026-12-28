/** Run from the project root. Paired ablation of the off-ball midfield screen,
 * holding the wing-back logic and every other engine file constant. */
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,readdirSync,writeFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import * as current from '../../src/engine/engine.ts';
import {toLocal} from '../../src/engine/geom.ts';
import {TICK} from '../../src/engine/consts.ts';
import {parallel} from '../../scripts/lib/parallel.ts';
import {compareRows} from '../../scripts/lib/study.ts';
import type {Side,Team} from '../../src/engine/types.ts';

const [rawN='64',rawSeed='479105',out]=process.argv.slice(2);
const n=Number(rawN), seed=Number(rawSeed);
assert.ok(n>=16&&n%16===0&&Number.isSafeInteger(seed));
const src='src/engine';
const files=readdirSync(src).filter(f=>f.endsWith('.ts')).sort();
const hash=createHash('sha256');
const values=files.map(f=>{
  const source=readFileSync(join(src,f),'utf8');
  hash.update(f).update('\0').update(source).update('\0');
  if(f!=='movement.ts')return [f,source] as const;
  const trigger="if (pl.roleGroup==='CM' && screenCutback(s,pl,bu,bw)) {";
  assert.equal(source.split(trigger).length,2,'expected exactly one midfield screen');
  return [f,source.replace(trigger,'if (false) {')] as const;
});
const engineHash=hash.digest('hex');
const controlDir=resolve('.shots2','no-midfield-screen-'+engineHash.slice(0,16));
if(!existsSync(controlDir)&&process.env.FM_SHARD===undefined)mkdirSync(controlDir);
for(const [f,content] of values){
  const file=join(controlDir,f);
  if(!existsSync(file)&&process.env.FM_SHARD===undefined)writeFileSync(file,content,{flag:'wx'});
  assert.equal(readFileSync(file,'utf8'),content,'unexpected control source '+file);
}
const control=await import(pathToFileURL(join(controlDir,'engine.ts')).href) as typeof current;
const results=await parallel(import.meta.url,n,i=>{
  const template=current.demoTeams(new current.RNG(seed*41+i))[i%2];
  const side=(i>>1&1) as Side,first=(i>>2&1) as Side;
  function trial(engine:typeof current){
    const pair:[Team,Team]=[structuredClone(template),structuredClone(template)];
    const s=engine.createMatch(pair,seed*4079+i,{...engine.DEFAULT_PARAMS,homeAdv:0,homeShotK:0},first);
    s.aiSides=[false,false];
    if(i>>3&1)s.dir=[-1,1];
    for(const k of [0,1] as const)assert.ok(engine.setFormation(s,k,k===side?'4-4-2':'4-3-3'));
    const mids=s.players.filter(p=>p.onPitch&&p.side===side&&p.roleGroup==='CM');
    assert.equal(mids.length,2);
    engine.startMatch(s);
    let samples=0,guarded=0,nearest=0,double=0,central=0,attack=0,advance=0,steps=0;
    while(!s.done&&steps++<90000){
      engine.advance(s,TICK);
      if(steps%5||s.phase!=='play'||s.ball.mode!=='held'||mids.some(p=>!p.onPitch))continue;
      const [u,w]=toLocal(s,side,s.ball.x,s.ball.y);
      const positions=mids.map(p=>toLocal(s,side,p.x,p.y));
      if(s.possSide===side){
        if(u>60&&u<85){attack++;advance+=(positions[0][0]+positions[1][0])/2}
        continue;
      }
      if(u>32||Math.abs(w-34)<12||s.t-s.lostAt[side]<4)continue;
      samples++;
      const inLane=positions.filter(([x,y])=>x>=16.5&&x<=25&&Math.abs(y-34)<=9).length;
      if(inLane)guarded++;
      if(inLane===2)double++;
      nearest+=Math.min(...positions.map(([x,y])=>Math.hypot(x-20.75,y-34)));
      central+=positions.filter(([,y])=>Math.abs(y-34)<12).length;
    }
    assert.ok(s.done&&samples>0&&attack>0,'missing observations for pair '+i);
    return {samples,coverage:guarded/samples,both:double/samples,distance:nearest/samples,central:central/samples,
      attackDepth:advance/attack,xg:s.stats[side].xg,xga:s.stats[1-side].xg};
  }
  return {base:trial(control),variant:trial(current)};
});
if(results){
  const metrics=compareRows(results.map(x=>x.base),results.map(x=>x.variant));
  const result={seed,pairs:n,matches:n*2,engineHash,ai:false,homeAdv:0,homeShotK:0,
    method:'4-4-2 defending 4-3-3. Paired seeds, same mirrored players, balanced side, direction and first kick. All other engine code held constant. Every 0.5 s of held wide opposition possession within 32m, >=12m from center after 4s out of possession. Coverage is at least one CM 16.5-25m from goal and within 9m of centre. Equal weights per match.',metrics};
  if(out)writeFileSync(out,JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify(result));
}
