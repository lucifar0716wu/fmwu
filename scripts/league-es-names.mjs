/** Read public player titles when the Spanish club page uses shirt names. */
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
const dir='.shots/league-pages/';
const cache=dir+'es-player-titles.json';
const titles=existsSync(cache)?JSON.parse(readFileSync(cache,'utf8')):{};
const pages=JSON.parse(readFileSync(dir+'index.json','utf8')).filter(q=>q.id.startsWith('es-'));
for (const page of pages) {
  const path=dir+page.id+'.public.json';
  if(!existsSync(path))continue;
  const {rows}=JSON.parse(readFileSync(path,'utf8'));
  const paths=new Set(rows.filter(q=>/^\/en-GB\/player\/[\w-]+$/.test(q.path)&&!q.card?.includes('COACH')).map(q=>q.path));
  for(const link of paths){
    if(titles[link]?.name)continue;
    await wait(1100);
    try {
      const url=new URL(link,'https://www.laliga.com');
      const reply=await fetch(url,{signal:AbortSignal.timeout(14000)});
      if(reply.status===429||reply.status===403)throw Error('server requested stop');
      if(!reply.ok||reply.url!==url.href){console.warn(link,reply.status);continue;}
      const html=await reply.text();
      const match=html.match(/<title[^>]*>([^<]+?)\s+LALIGA EA SPORTS\s*\|\s*LALIGA/i);
      if(!match||!html.includes('2026/27')){console.warn('title unavailable',link);continue;}
      titles[link]={url:reply.url,name:match[1].trim(),date:new Date().toISOString()};
      writeFileSync(cache,JSON.stringify(titles,null,2));
    } catch(error){
      if(error.message==='server requested stop')throw error;
      console.warn(link,error.message);
    }
  }
  console.log(page.id,Object.keys(titles).length);
}
