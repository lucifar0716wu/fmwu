/** Reproduce single-match validation against the current working tree. */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { join, relative } from 'node:path';
import assert from 'node:assert/strict';

const [stage='quick',tag='local']=process.argv.slice(2);
const stages=['quick','batch','experiments','samples','watch','browser','all'];
if (!stages.includes(stage)||!/^[a-z0-9][a-z0-9_-]*$/i.test(tag)) throw Error('verify-match [quick|batch|experiments|samples|watch|browser|all] [报告名]');
const dest=join('docs','validation',tag);
mkdirSync(dest,{recursive:true});
const report=(id:string)=>join(dest,id+'.json');
const read=(file:string)=>JSON.parse(readFileSync(file,'utf8'));
const workers=Number(process.env.FM_WORKERS??Math.min(18,availableParallelism()));
assert.ok(Number.isInteger(workers)&&workers>0);
const roster=process.env.RADAR_PATH??'public/data/radar.json';
const fingerprint=(files:string[])=>{
  const h=createHash('sha256');
  for(const file of files.sort())h.update(relative('.',file).replaceAll('\\','/')).update('\0').update(readFileSync(file)).update('\0');
  return h.digest('hex');
};
const source=(dir:string)=>readdirSync(dir,{recursive:true,encoding:'utf8'}).filter(k=>/\.(ts|tsx|css|mjs)$/.test(k)).map(k=>join(dir,k));
const identity=()=>({engine:fingerprint([...source('src/engine'),...source('src/data'),'src/ui/squads.ts','src/ui/teamCatalog.ts','scripts/lib/fixtures.ts']),roster:fingerprint([roster]),project:fingerprint([...source('src'),...source('scripts'),'package.json',...(existsSync('package-lock.json')?['package-lock.json']:[])])});
const revision=identity();
const results:{command:string;args:string[];ok:boolean;seconds:number;detail?:string}[]=[];
const manifest=report(stage+'-run');
function save(state:'running'|'failed'|'passed'){
  writeFileSync(manifest,JSON.stringify({stage,tag,state,revision,node:process.version,workers,results},null,2)+'\n');
}
const scripts=read('package.json').scripts as Record<string,string>;
const run=async(name:string,args:(string|number)[]=[],env:Record<string,string>={})=>{
  const script=scripts[name];
  if(!script)throw Error('缺少检查 '+name);
  const [runtime,entry]=script.split(' ');
  const cmd=runtime==='tsx'?['--import','tsx',entry]:runtime==='node'?[entry]:name==='typecheck'?['node_modules/typescript/bin/tsc','--noEmit']:null;
  if(!cmd)throw Error('检查命令无法识别 '+name);
  console.log('开始',name,...args);
  const started=Date.now();
  const parts=args.map(String);
  const log=join(dest,stage+'-'+String(results.length+1)+'-'+name+'.log');
  const child=spawn(process.execPath,[...cmd,...parts],{windowsHide:true,env:{...process.env,FM_WORKERS:String(workers),...env},stdio:['ignore','pipe','pipe']});
  let output='';
  child.stdout.on('data',chunk=>{output+=chunk.toString();});
  child.stderr.on('data',chunk=>{output+=chunk.toString();process.stderr.write(chunk);});
  const status=await new Promise<number|null>((resolve,reject)=>{child.once('error',reject);child.once('close',resolve);});
  writeFileSync(log,output);
  const ok=status===0;
  results.push({command:name,args:parts,ok,seconds:+((Date.now()-started)/1000).toFixed(2),...(ok?{}:{detail:log})});
  save('running');
  console.log(ok?'通过':'失败',name,ok?'':output.slice(-660));
  return ok;
};
const resumeFor=(stage:string, tag:string, rev:typeof revision, workers:number)=>{
  assert.ok(['batch','experiments'].includes(stage));
  const saved=read(manifest) as {stage:string;tag:string;node:string;revision:typeof revision;workers:number;state:string;results:typeof results};
  assert.equal(saved.tag,tag);
  assert.equal(saved.stage,stage);
  assert.equal(saved.state,'running');
  assert.equal(saved.node,process.version);
  assert.equal(saved.workers,workers);
  assert.deepEqual(saved.revision,rev);
  assert.ok(saved.results.every(x=>x.ok));
  return saved.results;
};
const previous=resumeFor(stage,tag,revision,workers);
const resumeRun=async(name:string,args:(string|number)[]=[],env:Record<string,string>={})=>{
  const i=results.length;
  if(i>=previous.length)return run(name,args,env);
  const row=previous[i];
  assert.equal(row.command,name);
  assert.deepEqual(row.args,args.map(String));
  assert.ok(existsSync(join(dest,stage+'-'+(i+1)+'-'+name+'.log')));
  for(const f of row.args.filter(a=>a.endsWith('.json')))assert.ok(read(f));
  results.push(row);
  return true;
};
const include=(k:string)=>stage===k||stage==='all';

try{
  if(include('quick')){
    for(const name of ['typecheck','smoke','ai-check','offside-check','aerial-check','keeper-contact-check','formation-grid-check','dual-formation-check','first-touch-check','triangle-check','late-arrival-check','receiver-check','finish-choice-check','wide-support-check','far-post-check','sweep-contest-check','combination-check','role-behavior-check','role-fit-check','roster-pool-check','fixture-check','transition-check','feedback-check','replacement-check','camera-check','activity-check','report-check','minute-format-check','timeline-check','physical-profile-check','anticipation-check','marking-check','positioning-check','watch-invariance-check','tactics-options-check'])await resumeRun(name);
  }
  if(include('quick')){
    for(const [name,n] of [['corner-check',20],['ratings-check',40],['shooting-check',100],['tactics-check',20]] as const)await resumeRun(name,[n]);
  }
  if(include('batch')){
    const files:string[]=[];
    for(const seed of [2026,8675309])for(const mode of ['demo','real','ui']){
      const file=report(mode+'-'+seed+'-500');
      if(await resumeRun('batch',[500,mode,seed,file]))files.push(file);
    }
    if(files.length===6)await resumeRun('distribution-check',[report('distribution'),...files]);
    for(const mode of ['demo','real','ui']){
      await resumeRun('save-study',[64,mode,550033,report('keeper-'+mode),'--verify']);
      await resumeRun('keeper-exposure-study',[64,mode,550033,report('coverage-'+mode)]);
    }
  }
  if(include('experiments')){
    for(const mode of ['demo','real']){
      const output=report('tactics-'+mode);
      if(await resumeRun('tactics-experiment',[120,mode,826120,output,'moderate'])){
        const scenarios=read(output).scenarios as {changed:string;primaryDirectionSupported:boolean}[];
        const unsupported=scenarios.filter(s=>!s.primaryDirectionSupported);
        if(scenarios.length!==6||new Set(scenarios.map(s=>s.changed)).size!==6||unsupported.length){
          results.at(-1)!.ok=false;
          results.at(-1)!.detail='未通过的战术主指标 '+unsupported.map(s=>s.changed).join(',')+' '+output;
        }
      }
      await resumeRun('formation-matrix',[128,620913,report('shapes-'+mode),mode]);
    }
    await resumeRun('mirror-check',[96,report('mirror'),462001,'off',292711]);
    await resumeRun('strength-check',[500,'real',2026,report('strength')]);
  }
  const reboundFile=report('rebound-cases');
  const aerialFile=report('aerial-replay-cases');
  const injuryFile=report('browser-injury-cases');
  if(include('samples')){
    await resumeRun('probe-rebounds',[448,reboundFile,11100]);
    await resumeRun('probe-aerial-replay',[17100,192,aerialFile]);
    await resumeRun('probe-browser-injury',[1,96,injuryFile]);
    await resumeRun('watch-cases-check',[reboundFile,injuryFile,aerialFile]);
  }
  const cases:Record<string,string>={};
  if(existsSync(reboundFile))cases.FM_WATCH_CASES=reboundFile;
  if(existsSync(aerialFile))cases.FM_AERIAL_CASES=aerialFile;
  if(existsSync(injuryFile))cases.FM_INJURY_CASES=injuryFile;
  if(include('watch')){
    await resumeRun('watch-store-check',[report('playback')],cases);
    await resumeRun('watch-injury-check',[],cases);
  }
  if(include('browser')){
    const origin=process.env.FM_PREVIEW_URL??'http://127.0.0.1:5173';
    const env={...cases,FM_PREVIEW_URL:origin,FM_ROLE_UI_URL:origin,FM_BROWSER_OUTPUT:dest};
    for(const name of ['browser-check','role-ui-check','roster-ui-check'])await resumeRun(name,[],env);
  }
  assert.deepEqual(identity(),revision,'运行期间代码或阵容发生变化，需重新验证');
  const failed=results.filter(r=>!r.ok);
  save(failed.length?'failed':'passed');
  console.log(manifest,results.length,'项，失败',failed.map(r=>r.command));
  if(failed.length)process.exitCode=1;
}catch(err){if(results.length>=previous.length)save('failed');throw err;}
