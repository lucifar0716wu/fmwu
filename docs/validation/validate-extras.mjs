/** Run in parallel with verify-match. All subprocesses read the same source identity.
 * Usage: node docs/validation/validate-extras.mjs cover-release [workers] [targets...] */
import {spawn} from 'node:child_process';
import {existsSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {join,relative} from 'node:path';
import {freemem} from 'node:os';
const [tag='cover-release',limit='3',...selected]=process.argv.slice(2);
assert.match(tag,/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/);
assert.ok(Number.isInteger(+limit)&&+limit>=1&&+limit<=12);
const dest=join('docs','validation',tag);
const read=f=>JSON.parse(readFileSync(f,'utf8'));
const manifest=join(dest,'independent-'+(selected.length?selected[0]:'all')+'.json');
const rev=read(join(dest,'quick-run.json')).revision;
const sources=d=>readdirSync(d,{recursive:true,encoding:'utf8'}).filter(k=>/\.(ts|tsx|css|mjs)$/.test(k)).map(k=>join(d,k));
const hash=files=>{
  const h=createHash('sha256');
  for(const f of files.sort())h.update(relative('.',f).replaceAll('\\','/')).update('\0').update(readFileSync(f)).update('\0');
  return h.digest('hex');
};
function verify(){
  assert.equal(rev.project,hash([...sources('src'),...sources('scripts'),'package.json',...(existsSync('package-lock.json')?['package-lock.json']:[])]),'source revision changed');
  assert.equal(rev.roster,hash(['public/data/radar.json']),'roster revision changed');
  assert.ok(!process.env.FM_SHARD&&!process.env.RADAR_PATH,'remove shard and roster overrides before running');
}
verify();
const list=[["keepers-demo",["scripts/goalkeeper-role-study.ts","64","20261224","@/keepers-demo.json","demo"],3],["keepers-real",["scripts/goalkeeper-role-study.ts","64","20261224","@/keepers-real.json","real"],3],["wing-study",["docs/validation/wing-recovery-study.mts","64","740433","@/wing-study.json"],3],["ratings-demo",["docs/validation/rating-sample.mts","200","demo","635817","@/ratings-demo.json"],3],["ratings-ui",["docs/validation/rating-sample.mts","200","ui","635817","@/ratings-ui.json"],3],["shape-independent-natural",["docs/validation/formation-isolation.mts","128","1743851","@/shape-independent-natural.json","natural"],4],["shape-independent-uniform",["docs/validation/formation-isolation.mts","128","1743851","@/shape-independent-uniform.json","uniform"],4],["mirror-independent",["scripts/mirror-check.ts","128","@/mirror-independent.json","6017143","off","934115"],5],["roles-demo",["scripts/role-study.ts","64","20261224","@/roles-demo.json","demo"],5],["roles-real",["scripts/role-study.ts","64","20261224","@/roles-real.json","real"],5]];
const entries=list.filter(([name])=>!selected.length||selected.includes(name)).map(([name,args,w])=>({name,args:args.map(arg=>arg.replace('@/',dest+'/')),workers:Math.min(+limit,w)}));
assert.ok(entries.length>0&&(!selected.length||entries.length===selected.length),'unknown or duplicate target');
const existing=existsSync(manifest)?read(manifest):null;
if(existing)assert.deepEqual(existing.revision,rev);
const results=[];
const status=state=>writeFileSync(manifest,JSON.stringify({state,tag,revision:rev,results},null,2)+'\n');
for(const entry of entries){
  const {name,args,workers}=entry,file=join(dest,name+'.json');
  const previous=existing?.results.find(r=>r.name===name);
  const codeHash=hash([args[0]]);
  if(previous?.ok&&existsSync(file)&&previous.codeHash===codeHash&&previous.outputHash===hash([file])&&JSON.stringify(previous.args)===JSON.stringify(args)){
    results.push(previous);
    console.log('已核对',name);continue;
  }
  verify();
  const start=Date.now();
  const record={name,args,workers,codeHash,ok:false};
  results.push(record);status('running');
  const log=join(dest,'study-'+name+'.log');
  console.log('开始',name,workers,'可用内存',Math.round(freemem()/1048576),'MB');
  const child=spawn(process.execPath,['--import','tsx',...args],{env:{...process.env,FM_WORKERS:String(workers)},windowsHide:true,stdio:['ignore','pipe','pipe']});
  let trace='';
  child.stdout.setEncoding('utf8').on('data',s=>{trace+=s});
  child.stderr.setEncoding('utf8').on('data',s=>{trace+=s;process.stderr.write(s)});
  const exit=await new Promise((ok,fail)=>{child.on('error',fail);child.on('close',ok)});
  writeFileSync(log,trace);
  record.seconds=+(0.001*(Date.now()-start)).toFixed(1);
  verify();assert.equal(codeHash,hash([args[0]]));
  if(exit!==0||!existsSync(file)){status('failed');throw Error(name+' failed '+trace.slice(-650))}
  const data=read(file);assert.ok(data.pairs||data.matches);
  record.ok=true;
  record.outputHash=hash([file]);
  status('running');console.log('通过',name,record.seconds);
}
status('passed');console.log('已验证 '+results.length+' 项');
