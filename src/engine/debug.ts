/**
 * 引擎内部计数器：只增不改，只给诊断脚本看，不参与任何随机数或状态。
 * 正式比赛里读它的代价是几次自增，可以忽略。
 */
export interface EngineCounters {
  tackleAttempts: number;
  tackleWins: number;
  tackleClean: number;
  tackleLost: number;
  tackleFouls: number;
  decideShots: number;
  decidePasses: number;
  decideDribbles: number;
  decideClears: number;
  arriveReceive: number;
  arriveIntercept: number;
  arriveLoose: number;
  arriveOffside: number;
  arriveMiscontrol: number;
  arriveHeaderShot: number;
  arriveHeaderClear: number;
  laneCuts: number;
  laneCutRolls: number;
  /** 飞行中落入拦截半径的步数，以及同一防守者在同一传球上的重复曝光步数 */
  laneContactFrames: number;
  laneRepeatFrames: number;
  airCuts: number;
  takeBall: number;
  /** 反击窗口出现次数（在本方半场/中场抢回球权） */
  counterStarts: number;
  /** 反击窗口内完成的射门数 */
  counterShots: number;
  /** 前锋/中场前插、边后卫套上、中场后插上的跑动次数 */
  runForward: number;
  runWide: number;
  runBox: number;
  /** 中锋回撤、第三人前插、远端后点插上的跑动次数 */
  runDrop: number;
  runThird: number;
  runFar: number;
  crosses: number;
  /** 传球实际找到了上述跑动球员的次数（含回撤/第三人/远端） */
  passToDrop: number;
  passToThird: number;
  passToFar: number;
}

export const DBG: EngineCounters = {
  tackleAttempts: 0,
  tackleWins: 0,
  tackleClean: 0,
  tackleLost: 0,
  tackleFouls: 0,
  decideShots: 0,
  decidePasses: 0,
  decideDribbles: 0,
  decideClears: 0,
  arriveReceive: 0,
  arriveIntercept: 0,
  arriveLoose: 0,
  arriveOffside: 0,
  arriveMiscontrol: 0,
  arriveHeaderShot: 0,
  arriveHeaderClear: 0,
  laneCuts: 0,
  laneCutRolls: 0,
  laneContactFrames: 0,
  laneRepeatFrames: 0,
  airCuts: 0,
  takeBall: 0,
  counterStarts: 0,
  counterShots: 0,
  runForward: 0,
  runWide: 0,
  runBox: 0,
  runDrop: 0,
  runThird: 0,
  runFar: 0,
  crosses: 0,
  passToDrop: 0,
  passToThird: 0,
  passToFar: 0,
};

export function resetDbg(): void {
  for (const k of Object.keys(DBG) as (keyof EngineCounters)[]) DBG[k] = 0;
}
