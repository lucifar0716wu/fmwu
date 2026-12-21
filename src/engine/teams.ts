import { FORMATIONS } from './formations';
import { clamp } from './geom';
import type { RNG } from './rng';
import { defaultRoleFields, defaultRoleFieldsForLine } from './roles';
import { deriveTraits } from './traits';
import type { Attributes, PlayerDef, Role, RoleGroupId, Team } from './types';
import { zoneCenter } from './zones';

const GIVEN = [
  '亚当', '亚历克斯', '安德里亚', '本', '布鲁诺', '卡洛斯', '查理', '大卫', '迭戈', '埃杜',
  '埃米尔', '费利佩', '弗兰克', '加布里埃尔', '乔治', '古斯塔沃', '哈里', '雨果', '伊万', '杰克',
  '詹姆斯', '杰米', '乔', '若昂', '约翰', '何塞', '胡安', '凯文', '利亚姆', '卢卡斯',
  '路易斯', '马可', '马库斯', '马特奥', '马克斯', '迈克尔', '米格尔', '内森', '尼科', '奥利弗',
  '奥斯卡', '保罗', '佩德罗', '彼得', '菲利普', '拉斐尔', '瑞安', '罗伯托', '罗曼', '山姆',
  '圣地亚哥', '塞尔吉奥', '西蒙', '斯蒂芬', '蒂亚戈', '托马斯', '蒂姆', '汤姆', '维克多', '文森特',
  '威尔', '泽维尔', '尤里',
];

const FAMILY = [
  '阿尔维斯', '安德烈', '贝克', '本内特', '卡瓦略', '科斯塔', '克鲁兹', '迪亚斯', '杜邦', '埃里克森',
  '费尔南德斯', '费雷拉', '加西亚', '戈麦斯', '冈萨雷斯', '格雷', '哈里森', '埃尔南德斯', '霍华德', '伊万诺夫',
  '杰克逊', '雅各布', '詹金斯', '科瓦奇', '拉尔森', '洛佩斯', '马丁', '马丁内斯', '门德斯', '米勒',
  '莫雷蒂', '穆勒', '纳瓦罗', '尼尔森', '诺瓦克', '奥利维拉', '奥尔森', '佩雷斯', '佩特罗夫', '皮尔森',
  '里贝罗', '罗德里格斯', '罗西', '桑托斯', '席尔瓦', '施密特', '索萨', '斯文森', '田中', '泰勒',
  '托马斯', '特纳', '沃克', '沃德', '怀特', '威廉姆斯', '威尔逊', '杨', '扎哈维', '齐默尔曼',
];

const BENCH: Role[] = ['GK', 'DEF', 'DEF', 'MID', 'MID', 'FWD', 'FWD'];

function attrFor(rng: RNG, role: Role, strength: number): Attributes {
  const base = 7 + strength * 8;
  const v = (delta: number): number => clamp(Math.round(base + delta + rng.gauss() * 1.5), 1, 20);
  switch (role) {
    case 'GK':
      return {
        pace: v(-2), passing: v(-4), finishing: v(-10), dribbling: v(-8),
        defending: v(-6), keeping: v(3), stamina: v(0), strength: v(1),
        offBall: v(-3), firstTouch: v(-2), crossing: v(-8), aerial: v(1),
        composure: v(0), vision: v(-2), workRate: v(-2), anticipation: v(3),
      };
    case 'DEF':
      return {
        pace: v(0), passing: v(-1), finishing: v(-6), dribbling: v(-3),
        defending: v(3), keeping: v(-12), stamina: v(1), strength: v(3),
        offBall: v(-2), firstTouch: v(-1), crossing: v(-2), aerial: v(3),
        composure: v(0), vision: v(-1), workRate: v(1), anticipation: v(3),
      };
    case 'MID':
      return {
        pace: v(0), passing: v(3), finishing: v(-1), dribbling: v(2),
        defending: v(-1), keeping: v(-12), stamina: v(3), strength: v(0),
        offBall: v(1), firstTouch: v(1), crossing: v(1), aerial: v(-2),
        composure: v(0), vision: v(2), workRate: v(2), anticipation: v(1),
      };
    case 'FWD':
      return {
        pace: v(2), passing: v(0), finishing: v(3), dribbling: v(2),
        defending: v(-6), keeping: v(-12), stamina: v(0), strength: v(1),
        offBall: v(2), firstTouch: v(1), crossing: v(0), aerial: v(1),
        composure: v(1), vision: v(0), workRate: v(0), anticipation: v(-1),
      };
  }
}

export interface TeamOpts {
  name: string;
  short: string;
  color: string;
  color2: string;
  formation: string;
  /** 0..1 */
  strength: number;
}

export function makeTeam(o: TeamOpts, rng: RNG): Team {
  const slots = FORMATIONS[o.formation] ?? FORMATIONS['4-4-2'];
  const used = new Set<string>();
  const mkName = (): string => {
    for (let i = 0; i < 50; i++) {
      const n = `${rng.pick(GIVEN)}·${rng.pick(FAMILY)}`;
      if (!used.has(n)) {
        used.add(n);
        return n;
      }
    }
    return `${rng.pick(GIVEN)}·${rng.pick(FAMILY)}`;
  };
  const mk = (role: Role, number: number, u: number, w: number, group?: RoleGroupId): PlayerDef => {
    const attr = attrFor(rng, role, o.strength);
    return {
      name: mkName(),
      number,
      role,
      attr,
      slotU: u,
      slotW: w,
      ...(group ? defaultRoleFields(group) : defaultRoleFieldsForLine(role)),
      traits: deriveTraits(attr, role),
    };
  };
  const players = slots.map((sl, i) => mk(sl.role, i + 1, sl.u, sl.w, sl.group));
  const benchCol: Record<Role, number> = { GK: 0, DEF: 1, MID: 2, FWD: 3 };
  const subs = BENCH.map((role, i) => {
    const [bu, bw] = zoneCenter(benchCol[role], 2);
    return mk(role, 12 + i, bu, bw);
  });
  return {
    name: o.name,
    short: o.short,
    color: o.color,
    color2: o.color2,
    formation: slots === FORMATIONS[o.formation] ? o.formation : '4-4-2',
    strength: o.strength,
    players,
    subs,
  };
}

/** 演示用的两支虚构球队 */
export function demoTeams(rng: RNG): [Team, Team] {
  return [
    makeTeam({ name: '海港竞技', short: 'HAR', color: '#d6453d', color2: '#ffffff', formation: '4-3-3', strength: 0.62 }, rng),
    makeTeam({ name: '北岸联', short: 'NOR', color: '#2f6fd6', color2: '#ffffff', formation: '4-4-2', strength: 0.55 }, rng),
  ];
}
