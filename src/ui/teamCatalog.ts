/** 2026/27 五大联赛 96 支球队：中文名、简称、配色和默认阵型。key 对应 radar.json 里的 team 字段。 */
export type LeagueId = 'EPL' | 'LALIGA' | 'SERIEA' | 'BUNDESLIGA' | 'LIGUE1';
export type TeamLeague = LeagueId | 'OTHER' | 'ICON' | 'DEMO';

export interface TeamInfo {
  key: string;
  name: string;
  short: string;
  color: string;
  color2: string;
  formation: string;
  league: TeamLeague;
}

export const DEMO_KEY = '__demo__';
export const DEFAULT_HOME = 'Arsenal';
export const DEFAULT_AWAY = 'Chelsea';
export const SEASON_LABEL = '2026/27';

export const LEAGUE_ORDER: LeagueId[] = ['EPL', 'LALIGA', 'SERIEA', 'BUNDESLIGA', 'LIGUE1'];

export const LEAGUE_LABEL: Record<TeamLeague, string> = {
  EPL: '英超',
  LALIGA: '西甲',
  SERIEA: '意甲',
  BUNDESLIGA: '德甲',
  LIGUE1: '法甲',
  OTHER: '其他',
  ICON: '传奇/英雄',
  DEMO: '演示',
};

const T = (
  league: LeagueId,
  key: string,
  name: string,
  short: string,
  color: string,
  color2: string,
  formation: string,
): TeamInfo => ({ key, name, short, color, color2, formation, league });

export const REAL_TEAMS: TeamInfo[] = [
  // ── 英超 ──
  T('EPL', 'Arsenal', '阿森纳', 'ARS', '#ef0107', '#ffffff', '4-3-3'),
  T('EPL', 'Aston Villa', '阿斯顿维拉', 'AVL', '#670e36', '#95bfe5', '4-2-3-1'),
  T('EPL', 'Bournemouth', '伯恩茅斯', 'BOU', '#da291c', '#111827', '4-2-3-1'),
  T('EPL', 'Brentford', '布伦特福德', 'BRE', '#e30613', '#ffffff', '4-3-3'),
  T('EPL', 'Brighton & Hove Albion', '布莱顿', 'BHA', '#0057b8', '#ffffff', '4-2-3-1'),
  T('EPL', 'Chelsea', '切尔西', 'CHE', '#034694', '#ffffff', '4-3-3'),
  T('EPL', 'Coventry City', '考文垂', 'COV', '#5b8fdb', '#ffffff', '4-2-3-1'),
  T('EPL', 'Crystal Palace', '水晶宫', 'CRY', '#1b458f', '#c4122e', '3-5-2'),
  T('EPL', 'Everton', '埃弗顿', 'EVE', '#003399', '#ffffff', '4-4-2'),
  T('EPL', 'Fulham', '富勒姆', 'FUL', '#ffffff', '#111827', '4-2-3-1'),
  T('EPL', 'Hull City', '赫尔城', 'HUL', '#f6a800', '#000000', '4-2-3-1'),
  T('EPL', 'Ipswich Town', '伊普斯维奇', 'IPS', '#2776aa', '#ffffff', '4-2-3-1'),
  T('EPL', 'Leeds United', '利兹联', 'LEE', '#ffffff', '#1d428a', '4-3-3'),
  T('EPL', 'Liverpool FC', '利物浦', 'LIV', '#c8102e', '#ffffff', '4-3-3'),
  T('EPL', 'Manchester City', '曼城', 'MCI', '#6caddf', '#1c2c5b', '4-2-3-1'),
  T('EPL', 'Manchester United', '曼联', 'MUN', '#da291c', '#ffffff', '4-2-3-1'),
  T('EPL', 'Newcastle United', '纽卡斯尔联', 'NEW', '#241f20', '#ffffff', '4-3-3'),
  T('EPL', 'Nottingham Forest', '诺丁汉森林', 'NFO', '#dd0000', '#ffffff', '4-2-3-1'),
  T('EPL', 'Sunderland', '桑德兰', 'SUN', '#eb172b', '#ffffff', '4-3-3'),
  T('EPL', 'Tottenham Hotspur', '托特纳姆热刺', 'TOT', '#ffffff', '#132257', '4-2-3-1'),

  // ── 西甲 ──
  T('LALIGA', 'Athletic Club', '毕尔巴鄂竞技', 'ATH', '#e41c2f', '#ffffff', '4-2-3-1'),
  T('LALIGA', 'Atlético Madrid', '马德里竞技', 'ATM', '#cb3524', '#1d2b53', '4-4-2'),
  T('LALIGA', 'Celta Vigo', '塞尔塔', 'CEL', '#8ac3ee', '#ffffff', '4-2-3-1'),
  T('LALIGA', 'Deportivo Alavés', '阿拉维斯', 'ALA', '#1356a1', '#ffffff', '4-4-2'),
  T('LALIGA', 'Deportivo de A Coruña', '拉科鲁尼亚', 'DEP', '#1e5ba8', '#ffffff', '4-2-3-1'),
  T('LALIGA', 'Elche', '埃尔切', 'ELC', '#00964e', '#ffffff', '4-4-2'),
  T('LALIGA', 'Espanyol', '西班牙人', 'ESP', '#1a5cab', '#ffffff', '4-4-2'),
  T('LALIGA', 'FC Barcelona', '巴塞罗那', 'BAR', '#a50044', '#004d98', '4-3-3'),
  T('LALIGA', 'Getafe', '赫塔费', 'GET', '#0b5ca8', '#e4002b', '4-4-2'),
  T('LALIGA', 'Levante UD', '莱万特', 'LEV', '#0b5fa8', '#b71c1c', '4-2-3-1'),
  T('LALIGA', 'Málaga CF', '马拉加', 'MAL', '#75aadb', '#ffffff', '4-2-3-1'),
  T('LALIGA', 'Osasuna', '奥萨苏纳', 'OSA', '#d91a2a', '#0b2b6b', '4-4-2'),
  T('LALIGA', 'Rayo Vallecano', '巴列卡诺', 'RAY', '#ffffff', '#e4002b', '4-2-3-1'),
  T('LALIGA', 'Real Betis', '皇家贝蒂斯', 'BET', '#0bb363', '#ffffff', '4-2-3-1'),
  T('LALIGA', 'Real Madrid', '皇家马德里', 'RMA', '#ffffff', '#febe10', '4-3-3'),
  T('LALIGA', 'Real Racing Club', '桑坦德竞技', 'RAC', '#0a7b3e', '#ffffff', '4-2-3-1'),
  T('LALIGA', 'Real Sociedad', '皇家社会', 'RSO', '#0067b1', '#ffffff', '4-3-3'),
  T('LALIGA', 'Sevilla', '塞维利亚', 'SEV', '#f43333', '#ffffff', '4-2-3-1'),
  T('LALIGA', 'Valencia', '瓦伦西亚', 'VAL', '#ff6b00', '#ffffff', '4-4-2'),
  T('LALIGA', 'Villarreal', '比利亚雷亚尔', 'VIL', '#ffe500', '#0056a4', '4-2-3-1'),

  // ── 意甲 ──
  T('SERIEA', 'AC Milan', 'AC米兰', 'MIL', '#fb090b', '#000000', '4-2-3-1'),
  T('SERIEA', 'AS Roma', '罗马', 'ROM', '#8e1f2f', '#f0bc42', '4-2-3-1'),
  T('SERIEA', 'Atalanta', '亚特兰大', 'ATA', '#1d428a', '#ffffff', '3-5-2'),
  T('SERIEA', 'Bologna', '博洛尼亚', 'BOL', '#1a2f48', '#a51c30', '4-2-3-1'),
  T('SERIEA', 'Cagliari', '卡利亚里', 'CAG', '#a51c30', '#1d4e9e', '4-4-2'),
  T('SERIEA', 'Como', '科莫', 'COM', '#0e4d92', '#ffffff', '4-2-3-1'),
  T('SERIEA', 'Fiorentina', '佛罗伦萨', 'FIO', '#4b2187', '#ffffff', '4-2-3-1'),
  T('SERIEA', 'Frosinone', '弗罗西诺内', 'FRO', '#f6c800', '#003b7a', '4-3-3'),
  T('SERIEA', 'Genoa', '热那亚', 'GEN', '#a51c30', '#1b3f8f', '4-4-2'),
  T('SERIEA', 'Inter', '国际米兰', 'INT', '#0b1f3a', '#0d6fb8', '3-5-2'),
  T('SERIEA', 'Juventus', '尤文图斯', 'JUV', '#000000', '#ffffff', '4-2-3-1'),
  T('SERIEA', 'Lazio', '拉齐奥', 'LAZ', '#87d8f7', '#ffffff', '4-2-3-1'),
  T('SERIEA', 'Lecce', '莱切', 'LEC', '#f1c500', '#c8102e', '4-4-2'),
  T('SERIEA', 'Monza', '蒙扎', 'MON', '#d50000', '#ffffff', '4-3-3'),
  T('SERIEA', 'Parma', '帕尔马', 'PAR', '#f7d417', '#1b3f8f', '4-2-3-1'),
  T('SERIEA', 'SSC Napoli', '那不勒斯', 'NAP', '#12a0d7', '#ffffff', '4-3-3'),
  T('SERIEA', 'Sassuolo', '萨索洛', 'SAS', '#00a752', '#000000', '4-3-3'),
  T('SERIEA', 'Torino', '都灵', 'TOR', '#8b1e2d', '#ffffff', '3-5-2'),
  T('SERIEA', 'Udinese', '乌迪内斯', 'UDI', '#000000', '#ffffff', '4-2-3-1'),
  T('SERIEA', 'Venezia', '威尼斯', 'VEN', '#f36f21', '#1f4e79', '4-2-3-1'),

  // ── 德甲 ──
  T('BUNDESLIGA', '1. FC Köln', '科隆', 'KOL', '#ed1c24', '#ffffff', '4-2-3-1'),
  T('BUNDESLIGA', '1. FC Union Berlin', '柏林联合', 'UNI', '#d4011b', '#ffffff', '3-5-2'),
  T('BUNDESLIGA', '1. FSV Mainz 05', '美因茨', 'M05', '#c3141e', '#ffffff', '4-2-3-1'),
  T('BUNDESLIGA', 'Bayer 04 Leverkusen', '勒沃库森', 'B04', '#e32221', '#000000', '3-5-2'),
  T('BUNDESLIGA', 'Borussia Dortmund', '多特蒙德', 'BVB', '#fde100', '#000000', '4-2-3-1'),
  T('BUNDESLIGA', "Borussia M'gladbach", '门兴格拉德巴赫', 'BMG', '#000000', '#19b64a', '4-2-3-1'),
  T('BUNDESLIGA', 'Eintracht Frankfurt', '法兰克福', 'SGE', '#e1000f', '#000000', '4-2-3-1'),
  T('BUNDESLIGA', 'FC Augsburg', '奥格斯堡', 'FCA', '#b3121a', '#2f6f44', '4-2-3-1'),
  T('BUNDESLIGA', 'FC Bayern München', '拜仁慕尼黑', 'BAY', '#dc052d', '#0066b2', '4-2-3-1'),
  T('BUNDESLIGA', 'FC Schalke 04', '沙尔克04', 'S04', '#004d9d', '#ffffff', '4-2-3-1'),
  T('BUNDESLIGA', 'Hamburger SV', '汉堡', 'HSV', '#0a2f6b', '#000000', '4-3-3'),
  T('BUNDESLIGA', 'RB Leipzig', 'RB莱比锡', 'RBL', '#dd0741', '#ffffff', '4-2-3-1'),
  T('BUNDESLIGA', 'SC Freiburg', '弗赖堡', 'SCF', '#e2001a', '#000000', '4-2-3-1'),
  T('BUNDESLIGA', 'SC Paderborn 07', '帕德博恩', 'SCP', '#0c5b9d', '#ffffff', '4-3-3'),
  T('BUNDESLIGA', 'SV 07 Elversberg', '埃尔弗斯贝格', 'SVE', '#000000', '#f2c500', '4-2-3-1'),
  T('BUNDESLIGA', 'SV Werder Bremen', '云达不来梅', 'SVW', '#1d9053', '#ffffff', '4-2-3-1'),
  T('BUNDESLIGA', 'TSG Hoffenheim', '霍芬海姆', 'HOF', '#1961b5', '#ffffff', '4-2-3-1'),
  T('BUNDESLIGA', 'VfB Stuttgart', '斯图加特', 'VFB', '#e2001a', '#ffffff', '4-2-3-1'),

  // ── 法甲 ──
  T('LIGUE1', 'AJ Auxerre', '欧塞尔', 'AUX', '#1b3a6b', '#f5c400', '4-2-3-1'),
  T('LIGUE1', 'AS Monaco', '摩纳哥', 'ASM', '#e21b23', '#ffffff', '4-2-3-1'),
  T('LIGUE1', 'Angers', '昂热', 'ANG', '#000000', '#ffffff', '4-2-3-1'),
  T('LIGUE1', 'LOSC Lille', '里尔', 'LIL', '#e01e37', '#1d2b53', '4-2-3-1'),
  T('LIGUE1', 'Le Havre', '勒阿弗尔', 'HAC', '#1b3a6b', '#87c5e8', '4-4-2'),
  T('LIGUE1', 'Le Mans', '勒芒', 'LEM', '#d71920', '#ffffff', '4-2-3-1'),
  T('LIGUE1', 'Lorient', '洛里昂', 'LOR', '#f58220', '#000000', '4-2-3-1'),
  T('LIGUE1', 'OGC Nice', '尼斯', 'NIC', '#d71920', '#000000', '4-2-3-1'),
  T('LIGUE1', 'Olympique Lyonnais', '里昂', 'OL', '#1b4d8c', '#e2001a', '4-2-3-1'),
  T('LIGUE1', 'Olympique de Marseille', '马赛', 'OM', '#0f4b8c', '#ffffff', '4-2-3-1'),
  T('LIGUE1', 'Paris FC', '巴黎FC', 'PFC', '#0b3d91', '#ffffff', '4-2-3-1'),
  T('LIGUE1', 'Paris Saint-Germain', '巴黎圣日耳曼', 'PSG', '#004170', '#da291c', '4-3-3'),
  T('LIGUE1', 'RC Lens', '朗斯', 'RCL', '#d71920', '#f7d417', '3-5-2'),
  T('LIGUE1', 'RC Strasbourg', '斯特拉斯堡', 'RCS', '#009fe3', '#ffffff', '4-2-3-1'),
  T('LIGUE1', 'Stade Brestois', '布雷斯特', 'BRS', '#d71920', '#ffffff', '4-2-3-1'),
  T('LIGUE1', 'Stade Rennais', '雷恩', 'REN', '#e2001a', '#000000', '4-2-3-1'),
  T('LIGUE1', 'Toulouse', '图卢兹', 'TOU', '#6a3b8f', '#ffffff', '4-2-3-1'),
  T('LIGUE1', 'Troyes', '特鲁瓦', 'TRO', '#1f4e9c', '#ffffff', '4-2-3-1'),
];
