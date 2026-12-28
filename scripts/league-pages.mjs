/** Public squad pages only. Cache raw markup outside version control with its retrieval date. */
import { mkdirSync, writeFileSync, readFileSync, existsSync, statSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
const root='.shots/league-pages/';
mkdirSync(root,{recursive:true});
const urls={
  de:'https://www.bundesliga.com/en/bundesliga/player',
  itdir:'https://www.legaseriea.it/team/index',
  esdir:'https://www.laliga.com/en-GB/laliga-easports/clubs',
  psg:'https://www.psg.fr/en/mens-football/squad/season/2026-2027',
};
const log=[];
async function page(id,url) {
  const file=root+id+'.html';
  if (existsSync(file) && !process.argv.includes('--refresh')) {
    log.push({id,url,date:statSync(file).mtime.toISOString(),cached:true});
    return readFileSync(file,'utf8');
  }
  await delay(1200);
  const res=await fetch(url,{signal:AbortSignal.timeout(18000),headers:{'user-agent':'FM single match roster verification/1.0'}});
  if(!res.ok)throw Error(id+' HTTP '+res.status);
  const html=await res.text();
  if(html.length<12000 || !/<title/i.test(html))throw Error(id+' no squad page');
  writeFileSync(file,html);
  log.push({id,url:res.url,date:new Date().toISOString(),cached:false});
  return html;
}
async function league(code) {
  const single=code==='de'||code==='psg';
  const id=single?code:code+'dir';
  const source=await page(id,urls[id]);
  if(single)return;
  const re=code==='es'?/href="\/en-GB\/clubs\/([\w-]+)\/squad"/g:/href="https:\/\/www.legaseriea.it\/team\/([\w-]+)\/"/g;
  const slugs=[...new Set([...source.matchAll(re)].map(m=>m[1]))];
  if(slugs.length!==20)throw Error(code+' invalid directory size '+slugs.length);
  for(const slug of slugs) {
    const url=code==='es'?'https://www.laliga.com/en-GB/clubs/'+slug+'/squad':'https://www.legaseriea.it/team/'+slug+'/squad';
    const html=await page(code+'-'+slug,url);
    console.log(code,slug,html.length);
  }
}
const results=await Promise.allSettled(['de','it','es','psg'].map(league));
writeFileSync(root+'index.json',JSON.stringify(log.sort((a,b)=>a.id.localeCompare(b.id)),null,2));
for(const result of results)if(result.status==='rejected'){console.error(String(result.reason));process.exitCode=1;}
