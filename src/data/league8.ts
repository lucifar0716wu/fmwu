/**
 * 8 队联赛本地账号与球队状态模型。
 *
 * 选人规则（预算、蛇形或自由选）尚未确认，因此 `roster` 与 `draft` 保持可插拔：
 * 已实现的账号登录/权限、阵型/首发/战术编辑、导入导出、赛程积分榜均不依赖具体选人规则。
 */
/** 纯 JS SHA-256 哈希，浏览器与 Node 共用；不引入 node:crypto。 */
export async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export interface League8Account {
  id: string;
  name: string;
  teamId: string;
  passcodeHash: string;
}

export interface League8TeamConfig {
  id: string;
  name: string;
  short: string;
  color: string;
  color2: string;
  ownerAccountId: string;
  budgetEur: number;
  formation: string;
  formationOff: string;
  /** 赛前编辑出的 18 人（11 首发 + 7 替补），按选人结果填充 */
  playerIds: string[];
  /** 每个球员对应的阵型槽位角色，键为球员 ID */
  roles: Record<string, string>;
  /** 战术参数（仅使用引擎合法范围） */
  tactics: Record<string, number>;
}

export interface League8State {
  schemaVersion: 1;
  season: string;
  poolVersion: string;
  accounts: League8Account[];
  teams: League8TeamConfig[];
  /** 每队已选入的球员 ID 列表，选人规则确认后由对应流程填充 */
  rosters: Record<string, string[]>;
  fixtures: Array<{
    matchday: number;
    homeId: string;
    awayId: string;
    seed: number;
    played: boolean;
    homeGoals?: number;
    awayGoals?: number;
  }>;
  standings: Array<{
    teamId: string;
    played: number;
    won: number;
    drawn: number;
    lost: number;
    goalsFor: number;
    goalsAgainst: number;
    points: number;
  }>;
  transfers: Array<{
    at: string;
    playerId: string;
    fromTeamId: string;
    toTeamId: string;
    feeEur: number;
  }>;
  updatedAt: string;
}

export const LEAGUE8_IDS = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8'] as const;

export const LEAGUE8_CLUBS: Array<{ id: string; name: string; short: string; color: string; color2: string }> = [
  { id: 'T1', name: '星辰联队', short: 'STR', color: '#2f6fed', color2: '#ffffff' },
  { id: 'T2', name: '赤焰竞技', short: 'FLM', color: '#d6453d', color2: '#ffffff' },
  { id: 'T3', name: '翡翠城', short: 'EMR', color: '#189b68', color2: '#ffffff' },
  { id: 'T4', name: '金盾军团', short: 'GLD', color: '#c99a2e', color2: '#1b2433' },
  { id: 'T5', name: '紫电FC', short: 'VLT', color: '#7b4fd1', color2: '#ffffff' },
  { id: 'T6', name: '北境铁卫', short: 'NRD', color: '#2b6a8a', color2: '#ffffff' },
  { id: 'T7', name: '海港风暴', short: 'HBR', color: '#0e9aa7', color2: '#ffffff' },
  { id: 'T8', name: '苍穹漫游者', short: 'SKY', color: '#5b6472', color2: '#ffffff' },
];

/** 本地口令哈希：SHA-256(salt + ':' + passcode)，不存明文。 */
export async function hashPasscode(salt: string, passcode: string): Promise<string> {
  return sha256Hex(`${salt}:${passcode}`);
}

export async function createLeague8(passcodes: Record<string, string>, salt = 'fm-league8-v1'): Promise<League8State> {
  const accounts = await Promise.all(LEAGUE8_IDS.map(async (id, i) => ({
    id,
    name: `账号 ${id}`,
    teamId: LEAGUE8_CLUBS[i].id,
    passcodeHash: await hashPasscode(salt, passcodes[id] ?? ''),
  })));
  const teams = LEAGUE8_CLUBS.map((c, i) => ({
    ...c,
    ownerAccountId: accounts[i].id,
    budgetEur: 100_000_000,
    formation: '4-3-3',
    formationOff: '',
    playerIds: [],
    roles: {},
    tactics: {},
  }));
  return {
    schemaVersion: 1,
    season: '2026/27',
    poolVersion: 'radar-2026-12-17+fc27-legends',
    accounts,
    teams,
    rosters: Object.fromEntries(LEAGUE8_CLUBS.map((c) => [c.id, []])),
    fixtures: [],
    standings: LEAGUE8_CLUBS.map((c) => ({
      teamId: c.id, played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0, points: 0,
    })),
    transfers: [],
    updatedAt: new Date().toISOString(),
  };
}

/** 生成 8 队双循环赛程（14 轮，每轮 4 场，每队恰好一场，主客平衡）。 */
export function buildDoubleRoundRobin(teamIds: string[], seed = 2026): League8State['fixtures'] {
  if (teamIds.length !== 8 || new Set(teamIds).size !== 8) throw new Error('need 8 unique teams');
  const arr = teamIds.slice();
  // 固定轮转法：首轮 0-7,1-6,2-5,3-4；之后除 0 外顺时针轮转。
  const first = arr.slice();
  const fixtures: League8State['fixtures'] = [];
  for (let round = 0; round < 14; round++) {
    const half = round % 7;
    const order = [first[0], ...first.slice(1).map((_, i) => first[1 + ((i + half) % 7)])];
    for (let i = 0; i < 4; i++) {
      const a = order[i], b = order[7 - i];
      const swap = (round + i + seed) % 2 === 0;
      fixtures.push({
        matchday: round + 1,
        homeId: swap ? a : b,
        awayId: swap ? b : a,
        seed: seed + round * 17 + i,
        played: false,
      });
    }
  }
  return fixtures;
}
