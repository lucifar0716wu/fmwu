import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {selectRebounds,selectInjury} from './lib/watch-cases';

const [replayPath,browserPath,aerialPath]=process.argv.slice(2);
if(replayPath)process.env.FM_WATCH_CASES=replayPath;
const reb=selectRebounds();
const injury=selectInjury();
const candidates=JSON.parse(readFileSync(browserPath??process.env.FM_INJURY_CASES??'docs/validation/browser-injury-cases.json','utf8')) as {t:number;seed:number;goalBefore:boolean}[];
const browser=candidates.find(row=>row.t>12&&row.t<70*60&&!row.goalBefore);
assert.ok(browser,'缺少开局可操作且此前无进球的伤退样本');
const headers=JSON.parse(readFileSync(aerialPath??process.env.FM_AERIAL_CASES??'docs/validation/aerial-replay-cases.json','utf8')) as {seed:number;runner:number;marker:number;keeper:number;beforeEnd:number;z:number}[];
const header=headers.find(row=>row.keeper>=0);
assert.ok(header && header.beforeEnd>.2 && header.beforeEnd<10 && header.z>1 && new Set([header.runner,header.marker,header.keeper]).size===3,'缺少三人参与的门前争顶样本');
console.log('争顶进球',header.seed);
console.log('样本检查通过',reb.map(r=>r.seed),injury,browser.seed);
