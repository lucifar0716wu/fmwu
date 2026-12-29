/** FC27 传奇/英雄独立球队池的常量与五维来源标签。 */
export const LEGEND_TEAM = 'FC27 Icons & Heroes';
export const LEGEND_LEAGUE = 'ICON';
export const LEGEND_KEY = '__fc27_legends__';

export const LEGEND_SOURCE_LABEL: Record<string, string> = {
  'fc27-icon': 'FC27 传奇卡',
  'fc27-hero': 'FC27 英雄卡',
};

export const LEGEND_CARD_LABEL: Record<string, string> = {
  'fc27-icon': '传奇',
  'fc27-hero': '英雄',
};

export const LEGEND_INFO = {
  key: LEGEND_KEY,
  name: 'FC27 传奇/英雄联队',
  short: 'ICON',
  color: '#7c5c2b',
  color2: '#f5e6c8',
  formation: '4-3-3',
  league: LEGEND_LEAGUE,
} as const;
