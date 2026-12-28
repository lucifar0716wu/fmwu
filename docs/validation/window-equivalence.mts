/** Compare the full football state between two project directories, except
 * the internal representation of process statistics. No changes to the inputs. */
import assert from 'node:assert/strict';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {parallel} from '../../scripts/lib/parallel.ts';
import type {MatchState} from '../../src/engine/types.ts';
const [base='.',trial,output,rawN='16',seedArg='95188']=process.argv.slice(2);
const n=Number(rawN),seed=Number(seedArg);
assert.ok(trial&&resolve(base)!==resolve(trial)&&n%4===0&&n>=4&&Number.isSafeInteger(seed));
async function version(dir:string){
  const source=(f:string)=>pathToFileURL(resolve(dir,f)).href;
  const engine=await import(source('src/engine/engine.ts')) as typeof import('../../src/engine/engine.ts');
  const fi=await import(source('scripts/lib/fixtures.ts')) as typeof import('../../scripts/lib/fixtures.ts');
  const teams=[null,fi.realTeams(null),fi.realTeams(null,'ui')];
  assert.ok(teams[1]?.length&&teams[2]?.length);
  return {engine,fi,teams};
}
assert.ok(existsSync(join(trial,'src/engine/process.ts')));
assert.deepEqual(readFileSync(join(base,'public/data/radar.json')),readFileSync(join(trial,'public/data/radar.json')));
const before=await version(base),after=await version(trial);
function play(v:Awaited<ReturnType<typeof version>>,i:number,mode:number){
  const s=v.fi.fixture(i,seed,v.teams[mode]);
  s.aiSides=[i%2===0,true];
  v.engine.startMatch(s);
  if(i%2===1){
    while(s.matchTicks<23813)v.engine.advance(s,.1);
    v.engine.setTactics(s,0,{pressing:.9,tempo:.7});
    while(s.phase!=='half'&&!s.done)v.engine.advance(s,.1);
    v.engine.setTactics(s,0,{directness:.32});
    while(s.matchTicks<40927)v.engine.advance(s,.1);
    v.engine.setTactics(s,0,{line:.65});
  }
  v.engine.runToEnd(s);
  assert.ok(s.done);
  const trace=(s as MatchState&{processTrace?:{depth:Float64Array;counts:Uint32Array}[]}).processTrace;
  const bytes=trace?.reduce((z,b)=>z+b.counts.byteLength+b.depth.byteLength,0)??0;
  const state=Object.fromEntries(Object.entries(s).filter(([key])=>key!=='processSamples'&&key!=='processTrace'));
  return {hash:createHash('sha256').update(JSON.stringify(state)).digest('hex'),bytes,samples:s.processSamples.length,events:s.events.length};
}
const rows=await parallel(import.meta.url,n*3,index=>{
  const mode=Math.floor(index/n),i=index%n;
  const a=play(before,i,mode),b=play(after,i,mode);
  assert.equal(a.hash,b.hash,'simulation state changed at mode '+mode+' pair '+i);
  return {mode,i,hash:a.hash,bytes:b.bytes,old:a.samples,current:b.samples,events:b.events};
});
if(rows){
  const summary={pairs:rows.length,matches:2*rows.length,seed,modes:['demo','real','ui'],pairsPerMode:n,
    totalEvents:rows.reduce((a,r)=>a+r.events,0),maxTraceBytes:Math.max(...rows.map(r=>r.bytes)),maxSnapshots:Math.max(...rows.map(r=>r.current))};
  if(output)writeFileSync(output,JSON.stringify({summary,rows},null,2)+'\n');
  console.log(JSON.stringify(summary));
}
