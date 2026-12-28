import type {MatchState,Side,TeamStats} from './types';
import { TICK } from './consts';

export const processKeys=['passes','widePasses','passMetres','pressTicks','highPressTicks','highWins','lineSamples','lineSum','overlapRuns','overlapReceives','cutbacks','crosses','counters','regainsInBuildUp','counterShots'] as const;
export type ProcessTotals=Pick<TeamStats,(typeof processKeys)[number]>;
export interface ProcessSample { at:number; sides:[ProcessTotals,ProcessTotals] }

function snapshot(stats:TeamStats):ProcessTotals{
  const {passes,widePasses,passMetres,pressTicks,highPressTicks,highWins,lineSamples,lineSum,overlapRuns,overlapReceives,cutbacks,crosses,counters,regainsInBuildUp,counterShots}=stats;
  return {passes,widePasses,passMetres,pressTicks,highPressTicks,highWins,lineSamples,lineSum,overlapRuns,overlapReceives,cutbacks,crosses,counters,regainsInBuildUp,counterShots};
}

/** 按比赛有效时钟采样，记录调整前后相同长度区间的分母。中场休息不计入。 */
export function recordProcess(s:MatchState,force=false) {
  if(s.phase==='half'&&!force)return;
  const at=s.matchTicks*TICK;
  const prev=s.processSamples.at(-1);
  // Anchor regular samples to the match-tick grid. A forced halftime snapshot
  // must not shift later report boundaries by up to half a sample interval.
  if(prev && !force && s.matchTicks%50!==0)return;
  const sample:ProcessSample={at,sides:[snapshot(s.stats[0]),snapshot(s.stats[1])]};
  if(prev&&Math.abs(at-prev.at)<1e-6)s.processSamples[s.processSamples.length-1]=sample;
  else if(!prev||at>prev.at)s.processSamples.push(sample);
}

export function processWindow(s:MatchState,side:Side,lo:number,hi:number){
  const samples=s.processSamples;
  if(!samples.length||hi<=lo)return null;
  const closest=(time:number)=>{
    let l=0,r=samples.length-1;
    while(l<r){const mid=(l+r)>>>1;if(samples[mid].at<time)l=mid+1;else r=mid;}
    if(l>0&&time-samples[l-1].at<samples[l].at-time)l--;
    return samples[l];
  };
  const start=closest(lo),end=closest(hi);
  if(start.at>=end.at)return null;
  const delta=(k:typeof processKeys[number])=>end.sides[side][k]-start.sides[side][k];
  const ratio=(a:typeof processKeys[number],b:typeof processKeys[number])=>delta(b)>0?delta(a)/delta(b):null;
  return {from:start.at,to:end.at,passes:delta('passes'),passLength:ratio('passMetres','passes'),
    wideShare:ratio('widePasses','passes'),pressure:ratio('highPressTicks','pressTicks'),
    line:ratio('lineSum','lineSamples'),highWins:delta('highWins'),overlaps:delta('overlapRuns'),
    overlapReceives:delta('overlapReceives'),cutbacks:delta('cutbacks'),crosses:delta('crosses'),counters:delta('counters'),regainsInBuildUp:delta('regainsInBuildUp'),
    counterShots:delta('counterShots'),pressTicks:delta('pressTicks')};
}
