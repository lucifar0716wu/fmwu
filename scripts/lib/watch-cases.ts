import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';

type Sample = {seed:number;first:number;outcome:string;separate:boolean;key:boolean;secondKey:boolean};
type Report = {rows:Sample[];injuries:{seed:number;time:number}[]};

function report():Report {
  return JSON.parse(readFileSync(process.env.FM_WATCH_CASES??'docs/validation/rebound-cases.json','utf8'));
}

/** Select by observed football events only. Playback is tested separately. */
export function selectRebounds(){
  const used=new Set<number>();
  const rows=report().rows;
  const required=[['separate',true],['block',false],['goal',false],['miss',false]] as const;
  return required.map(([outcome,separate])=>{
    const row=rows.find(r=>r.key&&r.separate===separate&&(separate||r.outcome===outcome)&&
      (!separate||r.secondKey)&&!used.has(r.seed));
    assert.ok(row,'缺少 '+outcome+' / '+(separate?'中途易手':'同次进攻')+'，请扩大 probe-rebounds 的样本');
    used.add(row.seed);
    return row;
  });
}
export function selectInjury(){
  const row=report().injuries.find(r=>r.time>12&&r.time<70*60);
  assert.ok(row,'缺少可换人的重伤样本');
  return row.seed;
}
