/** Compare the HTML actually rendered during a match to the retrospective view of the same intervention. */
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createMatch, advance, demoTeams, RNG, setTactics, startMatch, runToEnd} from '../../src/engine/engine.ts';
import {TICK} from '../../src/engine/consts.ts';
import {TacticFeedback} from '../../src/ui/TacticFeedback.tsx';
import {MatchAnalysis} from '../../src/ui/MatchAnalysis.tsx';
const out=process.argv[2];
const rows=(html:string)=>[...html.matchAll(/<tr[^>]*><th scope="row">([^<]+)<\/th><td>([^<]+)<\/td><td>([^<]+)<\/td><\/tr>/g)].map(r=>r.slice(1));
const cases=[];
for (const [i,at] of ['early','regular','break','second','late'].entries()) {
  const s=createMatch(demoTeams(new RNG(7382+i)),125922+i);
  s.aiSides=[false,false];
  startMatch(s);
  const side=(i%2) as 0|1;
  const playUntil=(when:number)=>{while(!s.done&&s.matchTicks*TICK<when-1e-6)advance(s,TICK)};
  if(at==='break'){
    while(!s.done&&s.phase!=='half')advance(s,TICK);
    assert.ok(!s.done);
    for(let j=0;j<5;j++)advance(s,TICK);
  }else playUntil(({early:302,regular:1514,second:3857,late:5340} as Record<string,number>)[at]);
  setTactics(s,side,{directness:.83});
  const change=s.events.at(-1)!;
  assert.equal(change.type,'tactic');
  const tick=s.matchTicks;
  const beforeHtml=renderToStaticMarkup(createElement(TacticFeedback,{s,side}));
  assert.equal(rows(beforeHtml).length,0);
  if(at==='regular')setTactics(s,side===1?0:1,{pressing:.92});
  playUntil(tick*TICK+725);
  const liveHtml=renderToStaticMarkup(createElement(TacticFeedback,{s,side}));
  const live=rows(liveHtml);
  runToEnd(s);
  const full=renderToStaticMarkup(createElement(MatchAnalysis,{s}));
  const group=full.split('class="analysis-adjustment"').find(b=>b.split('</div>')[0].includes('直接度'));
  assert.ok(group,'调整应在终场面板可见');
  const post=rows(group.split('</details>')[0]);
  assert.equal(live.length,at==='late'&&s.matchTicks-tick<240/TICK?0:12,at+' 调整前后记录数量');
  assert.deepEqual(live,post,at+' 同一时段临场与终场不一致');
  assert.ok(!/NaN|Infinity|undefined/.test(liveHtml));
  cases.push({at,side,adjustmentTick:tick,comparisons:live.length,rows:live});
}
const result={ok:true,cases,valuesVerified:cases.reduce((n,r)=>n+r.comparisons*2,0)};
console.log(JSON.stringify({cases:cases.map(c=>[c.at,c.comparisons]),valuesVerified:result.valuesVerified}));
if(out)writeFileSync(out,JSON.stringify(result,null,2)+'\n');
