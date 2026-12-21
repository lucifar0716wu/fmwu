import type { Params } from './types';

/** 初值来自经验估计，之后用 scripts/sim.ts 对着真实英超数据校准。 */
export const DEFAULT_PARAMS: Params = {
  // 移动
  speedBase: 5.8,
  speedPerPace: 0.12,
  accel: 9,
  arriveGain: 1.6,
  ballSpeedFactor: 0.86,
  fatigueFloor: 0.78,
  staminaDrain: 0.00002,
  // 恢复率原本是消耗率的5倍，导致死球/半场期过度恢复，下半场体能降幅反而小于上半场。
  // 降到与消耗相当，让体能持续下降、下半场出现真实疲软。
  staminaRecover: 0.00002,
  looseDecel: 5,
  controlRadius: 0.9,

  // 阵型
  kDef: 0.5,
  kMid: 0.5,
  kFwd: 0.5,
  pushAtt: 5,
  dropDef: 3,
  compact: 0.82,
  ballSideShift: 0.45,
  markDist: 13,
  markPull: 0.7,
  weakSideTuck: 2.5,
  cbCoverK: 0.6,
  lineCompactK: 0.5,
  runRate: 0.01,
  counterDur: 2,
  counterRunK: 2,
  counterProgK: 1,
  counterThinkK: 1,
  runWideRate: 0.004,
  runBoxRate: 0.003,
  dropRate: 0.005,
  runThirdRate: 0.002,
  runFarRate: 0.002,
  cutInsideRate: 0.35,
  injuryRate: 0.012,
  injurySevereRate: 0.45,
  offsideDelay: 1.1,
  advantageRate: 0.1,
  lowCrossRate: 0.35,
  gkLongRate: 0.38,

  // 传球
  passBase: 0.93,
  passDistSlope: 0.0035,
  passSkill: 0.1,
  recvSkill: 0.05,
  passPressClose: 0.12,
  passPressNear: 0.05,
  recvTight: 0.15,
  recvNear: 0.06,
  laneTight: 0.22,
  laneNear: 0.08,
  loftPenalty: 0.1,
  fatigueErr: 0.08,
  passSpeed: 13,
  passTemp: 0.04,
  wideErr: 0.25,
  recvStretch: 1.4,
  arriveMateBase: 0.72,
  laneCutBase: 0.22,
  airCutBase: 0.12,
  progW: 1.0,
  xgW: 1.2,
  engageDist: 15,
  offsideAvoid: 0.90,
  crossBoost: 0.15,
  thinkMin: 0.7,
  thinkMax: 2.0,
  dribbleW: 0.65,
  dribbleProg: 0.11,
  dribbleSkillK: 0.6,
  dribbleRoleK: 0.18,
  // 生效值为 1 时"接近禁区少带球"机制恒不生效（zoneF 恒为1），球员会带球贴门线。
  // 0.85 让该机制真正生效，同时保持射门/进球平衡（实测进球1.28、射门13.5）。
  dribbleZoneK: 0.85,
  clearProb: 0.5,
  pressureDist: 4.5,
  miscontrolRate: 0.05,

  // 射门
  shootRange: 30,
  // 射门门槛必须低于 xG 的实际可达范围：原 0.245 高于禁区正面 xG 上限(~0.19)，
  // 导致运动战几乎不射门，球员只会带球贴到门线才起脚。
  // 门槛 0.10 + 极平缓的距离衰减(0.005)让射门点前移到 8–16m（<6m 占比从 63% 降到 44%）；
  // conversionK 配合对抗重标定（0.95）、otClose/otMid/otFar 提高射正让门将真实扑救；
  // crowd/pressure 仍抑制勉强射门。
  shootThresh: 0.10,
  shootPressBonus: 0.5,
  longShotRange: 30,
  longShotRate: 0.012,
  shootCrowd: 0.4,
  sightDist: 12,
  sightLane: 1.5,
  xgFree: 0.165,
  xgDecay: 0.005,
  xgAngleNorm: 0.643,
  xgAngleMax: 1.15,
  xgPressured: 0.75,
  xgHeader: 0.35,
  xgFkBase: 0.09,
  xgFkSlope: 0.0045,
  xgPenalty: 0.78,
  xgFinishing: 0.12,
  conversionK: 0.95,
  blockRadius: 1.7,
  blockBase: 0.16,
  blockPer: 0.12,
  blockMax: 0.6,
  // 提高射正率：近距离射门更多打在门框内，门将才有真实扑救表现（不是把球打飞）
  otClose: 0.50,
  otMid: 0.38,
  otFar: 0.24,
  shotSpeed: 27,
  parryRate: 0.55,
  blockOut: 0.6,
  deflectOut: 0.32,

  // 对抗
  // 抢断原本 152 次/队/场（真实 20-30），根源是 tackleTry 过高。
  // 降到 0.12 并略提单次成功率(tackleBase 0.58)保持防守强度，抢断降到约 100；
  // 犯规派生自抢断，foulRate 相应提高补偿到真实水平。彻底降到 20-30 会让
  // 防守崩塌、进球暴涨，故取"大幅改善且比赛平衡"的折中值。
  tackleRange: 1.5,
  tackleCooldown: 1.8,
  tackleBase: 0.58,
  tackleSkill: 0.35,
  tackleBehind: 0.15,
  tackleFront: 0.05,
  tackleClean: 0.75,
  tackleTry: 0.12,
  tackleBox: 0.06,
  foulRate: 0.035,
  foulBehindBonus: 0.8,
  yellowRate: 0.13,
  secondYellowK: 0.06,
  redRate: 0.0028,
  penFoulRate: 0.11,

  // 定位球
  cornerHeader: 0.35,
  crossHeader: 0.55,
  boxMarkGap: 1.7,
  fkShoot: 0.45,
  fkCross: 0.55,
  clearOut: 0.3,

  // 节奏
  goalPause: 7,
  halfPause: 5,
  // 死球恢复时长：真实足球界外球15-25s/角球25-35s，但那是手机游戏，
  // 取真实下限的约1/3作平衡——让净比赛占比从90%降到约75%，又不过度拖慢节奏。
  throwinPause: 6,
  cornerPause: 10,
  goalkickPause: 8,
  freekickPause: 9,
  penaltyPause: 12,
  kickoffPause: 5,
  logPasses: false,

  // 比分自适应
  gameStateK: 0,
  drawHoldMin: 10,
  drawHoldK: 3,
  homeAdv: 0.22,
  /** 主队射门门槛的折扣：0.1 表示主队更容易起脚（真实数据里主队射门也多） */
  homeShotK: 0,
};
