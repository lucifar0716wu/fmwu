import { useEffect, useMemo, useRef, useState } from 'react';
import { useGame } from '../game/store';
import { marketValue } from '../data/market';
import type { RadarProfile } from '../data/radar';
import { buildSquad, toAttributes, posToRole } from '../data/sofascore';
import { abilityStars, bestPosition } from './playerRating';
import { ATTR_KEYS } from './labels';
import { League8Lineup } from './League8Lineup';
import { League8Packs } from './League8Packs';
import { PrePlayerDetail } from './PrePlayerDetail';
import { buildLeagueMatchTeam, leagueOffSetupOf } from '../data/league8Match';
import { defaultRoleFieldsForLine } from '../engine/roles';
import { deriveTraits } from '../engine/traits';
import type { Duty, PlayerDef, Team, TacticRoleId, Tactics } from '../engine/types';
import { teamInfos } from './squads';
import { LEGEND_KEY } from '../data/legends';
import { textOn } from './kit';
import { MatchdayOverview, OpponentScout, RoundDigest, PackOdds, MatchStatsModal, type L8Fixture, type L8Team, type FixtureStatsData } from './League8Enhance';

type DbTeam = {
  id: string; name: string; short: string; color: string; color2: string;
  ownerAccountId: string; budgetEur: number; formation: string; formationOff: string;
  aiTactics: boolean; aiSubs: boolean;
  roles: Record<string, string>; tactics: Record<string, number>;
  lineup: {
    starters?: string[];
    roles?: Array<{ role: string; duty: string }>;
    zones?: Array<{ col: number; row: number } | null>;
    offStarters?: string[];
    offZones?: Array<{ col: number; row: number } | null>;
    offRoles?: Array<{ role: string; duty: string }>;
  };
  picks: Array<{ playerId: string; priceEur: number }>;
  cards?: Array<{ playerId: string; priceEur: number; source: string; acquiredAt: string }>;
  packs?: Array<{
    id: number; packType: string; options: Array<{ playerId: string; priceEur: number; ability: number; tier: string }>;
    sourceFixtureId: number | null; sourceResult: string | null;
  }>;
  openedPacks?: Array<{
    id: number; packType: string; options: Array<{ playerId: string; priceEur: number; ability: number; tier: string }>;
    sourceFixtureId: number | null; sourceResult: string | null; openedAt: string | null; pickIndex: number | null;
  }>;
  presets?: Array<{ id: number; name: string; formation: string; formationOff: string; active: boolean; updatedAt: string }>;
};
type LeaderRow = {
  playerId?: string; playerName: string;
  teamId: string; teamName: string; teamShort: string; teamColor: string;
  goals: number; assists: number;
};
type LiveState = {
  status?: string; t?: number; clock?: number; half?: number; phase?: string;
  minute?: string; homeGoals?: number; awayGoals?: number;
  lastEvent?: { text?: string; type?: string; side?: number } | null;
};
type StoredMatchEvent = {
  id: number; t: number; minute: string; type: string; side: number;
  teamId: string; teamName: string; teamShort: string; teamColor: string;
  player: string; second: string; detail: string; xg: number; card: string;
  score: [number, number]; shotKind?: string; result?: string;
};
type EventReplayData = {
  fixtureId: number; matchday: number; homeId: string; awayId: string;
  homeGoals: number; awayGoals: number; playedAt: string | null;
  events: StoredMatchEvent[];
  scorers: Array<{ side: number; minute: string; player: string; assist?: string; xg?: number }>;
  stats: { home?: { shots?: number; xg?: number }; away?: { shots?: number; xg?: number } };
};
type DbState = {
  accounts: Array<{ id: string; name: string; teamId: string }>;
  teams: DbTeam[];
  fixtures: Array<{
    id: number; matchday: number; home_id: string; away_id: string; played: number;
    home_goals: number | null; away_goals: number | null;
    scheduled_at?: string | null; played_at?: string | null;
    scorers_json?: string; stats_json?: string;
    live_started_at?: string | null; live_state_json?: string;
  }>;
  standings: Array<{ teamId: string; played: number; won: number; drawn: number; lost: number; goalsFor: number; goalsAgainst: number; points: number }>;
  topScorers?: LeaderRow[];
  topAssists?: LeaderRow[];
  transfers: unknown[];
  testMatches?: Array<{
    id: number; at: string;
    homeName: string; awayName: string;
    homeShort: string; awayShort: string;
    homeColor: string; awayColor: string;
    homeGoals: number; awayGoals: number;
    scorers: Array<{ side: number; minute: string; player: string; assist?: string; xg?: number }>;
    stats: Record<string, unknown>;
  }>;
};

const LEAGUE8_SESSION_KEY = 'fm-league8-session';
type SavedLeague8Session = { token: string; accountId: string };
function readLeague8Session(): SavedLeague8Session | null {
  try {
    const raw = sessionStorage.getItem(LEAGUE8_SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Partial<SavedLeague8Session>;
    if (!s.token || !s.accountId) return null;
    return { token: s.token, accountId: s.accountId };
  } catch {
    return null;
  }
}
function saveLeague8Session(token: string, accountId: string): void {
  try { sessionStorage.setItem(LEAGUE8_SESSION_KEY, JSON.stringify({ token, accountId })); } catch { /* 隐私模式等 */ }
}
function clearLeague8Session(): void {
  try { sessionStorage.removeItem(LEAGUE8_SESSION_KEY); } catch { /* 隐私模式等 */ }
}

function parseFixtureJson<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}

function fixtureLiveState(f: DbState['fixtures'][number]): LiveState | null {
  if (f.played || !f.live_started_at) return null;
  const s = parseFixtureJson<LiveState>(f.live_state_json, {});
  return s.status === 'live' ? s : { status: 'live' };
}

const KEY_EVENT_TYPES = new Set([
  'goal', 'shot', 'save', 'post', 'card', 'penalty', 'sub', 'injury', 'var', 'half', 'full', 'offside',
]);
function eventLabel(e: StoredMatchEvent): string {
  const map: Record<string, string> = {
    kickoff: '开球', pass: '传球', shot: '射门', goal: '进球', save: '扑救', post: '击中门框',
    miss: '偏出', block: '封堵', corner: '角球', throwin: '界外球', goalkick: '球门球',
    freekick: '任意球', penalty: '点球', foul: '犯规', card: e.card === 'red' ? '红牌' : '黄牌',
    offside: '越位', interception: '拦截', receptionDuel: '争抢', recovery: '反抢',
    clearance: '解围', sub: '换人', tactic: '调整', injury: '伤退', var: 'VAR',
    advantage: '有利', half: '半场', full: '全场',
  };
  return map[e.type] ?? e.type;
}
function isKeyEvent(e: StoredMatchEvent): boolean {
  return KEY_EVENT_TYPES.has(e.type);
}

function formatKickoff(iso?: string | null): string {
  if (!iso) return '待定';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '待定';
  return d.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Shanghai' });
}

type RoomState = {
  code: string;
  status: 'waiting' | 'playing' | 'finished';
  hostAccountId: string;
  guestAccountId?: string;
  hostTeamId: string;
  guestTeamId?: string;
  homeTeam?: DbTeam;
  awayTeam?: DbTeam;
  seed?: number;
  startedAt?: number;
  now: number;
};


type DraftGroupEntry = { id: string; pos: string; ability: number };
type DraftGroupsData = {
  maxSquad: number;
  positionMin: Record<string, number>;
  positionMax: Record<string, number>;
  groups: Record<string, DraftGroupEntry[]>;
};

/** 8 队联赛：本地 SQLite 服务持久化，8 账号登录/改密/改队名/预算内选人/阵型战术。 */
export function League8Page({ onBack }: { onBack: () => void }) {
  const market = useGame((g) => g.market);
  const source = useGame((g) => g.source);
  const startTestMatch = useGame((g) => g.startTestMatch);
  const startRoomMatch = useGame((g) => g.startRoomMatch);
  const [state, setState] = useState<DbState | null>(null);
  const [savedSession] = useState(readLeague8Session);
  const [token, setToken] = useState(savedSession?.token ?? '');
  const [adminToken, setAdminToken] = useState(() => localStorage.getItem('fm-league8-admin') || '');
  const [adminOpen, setAdminOpen] = useState(() => !localStorage.getItem('fm-league8-admin'));
  const [accountId, setAccountId] = useState(savedSession?.accountId ?? '');
  const [modal, setModal] = useState<'roster' | 'teams' | 'settings' | null>(null);
  const [pass, setPass] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [tab, setTab] = useState<'team' | 'draft' | 'tactics' | 'packs' | 'room' | 'league'>('team');
  const [enhanceTab, setEnhanceTab] = useState<'matchday' | 'scout' | 'digest' | 'odds'>('matchday');
  const [groups, setGroups] = useState<DraftGroupsData | null>(null);
  const [search, setSearch] = useState('');
  const [posFilter, setPosFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('ability');
  const [detailPlayerId, setDetailPlayerId] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [newShort, setNewShort] = useState('');
  const [oldPass, setOldPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [online, setOnline] = useState(true);
  const [room, setRoom] = useState<RoomState | null>(null);
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [testOpponentKey, setTestOpponentKey] = useState('');
  const [roomMsg, setRoomMsg] = useState('');
  const [roomErr, setRoomErr] = useState('');
  const [eventReplay, setEventReplay] = useState<EventReplayData | null>(null);
  const [matchStats, setMatchStats] = useState<FixtureStatsData | null>(null);
  const [eventFilter, setEventFilter] = useState<'key' | 'all'>('key');
  const [liveBusy, setLiveBusy] = useState(false);
  const startedRoomRef = useRef('');
  const lastTeamRef = useRef<string | null>(null);

  const headers = (): Record<string, string> => ({
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(adminToken ? { 'X-Admin-Token': adminToken } : {}),
  });
  const api = async (path: string, body?: unknown, allowAdmin = false) => {
    const hdrs = allowAdmin ? { 'Content-Type': 'application/json', ...(adminToken ? { 'X-Admin-Token': adminToken } : {}) } : headers();
    const res = await fetch(path, { method: body ? 'POST' : 'GET', headers: hdrs, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({})) as Record<string, unknown>;
    if (!res.ok) throw new Error(String(data.error || `HTTP ${res.status}`));
    if (data.state) setState(data.state as DbState);
    return data;
  };
  const refresh = async () => {
    try { const s = await api('/api/state'); setState(s as unknown as DbState); setOnline(true); }
    catch (e) { setOnline(false); setErr((e as Error).message); }
  };
  useEffect(() => { void refresh(); }, []);
  // 赛程由服务端到点自动模拟；留在联赛页时静默刷新，避免必须手动点“刷新”。
  useEffect(() => {
    if (!token) return;
    const timer = setInterval(() => {
      void api('/api/state')
        .then((s) => { setState(s as unknown as DbState); setOnline(true); })
        .catch(() => { /* 后台轮询失败不打断当前页面 */ });
    }, 2_000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    void (async () => {
      try {
        const ses = await api('/api/session');
        if (cancelled) return;
        if (ses.accountId) setAccountId(String(ses.accountId));
      } catch (e) {
        if (cancelled) return;
        const m = (e as Error).message;
        // 网络断开时保留已保存的登录；明确 401/会话过期才回登录页。
        if (/未登录|过期|管理员令牌|HTTP 401/.test(m)) {
          setToken('');
          setAccountId('');
          clearLeague8Session();
          setMsg('登录已过期，请重新登录');
        }
      }
    })();
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    fetch('./data/draft-groups.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((g) => { if (g) setGroups(g as DraftGroupsData); })
      .catch(() => {});
  }, []);

  const myTeam = useMemo(() => state?.teams.find((t) => t.ownerAccountId === accountId) ?? null, [state, accountId]);
  const myLive = useMemo(() => {
    if (!state || !myTeam) return null;
    return state.fixtures.find((f) => !f.played && f.live_started_at &&
      (f.home_id === myTeam.id || f.away_id === myTeam.id)) ?? null;
  }, [state, myTeam]);
  const myLiveState = myLive ? fixtureLiveState(myLive) : null;
  useEffect(() => {
    if (!myTeam || lastTeamRef.current === myTeam.id) return;
    lastTeamRef.current = myTeam.id;
    setNewName(myTeam.name);
    setNewShort(myTeam.short);
  }, [myTeam]);
  const players = useMemo(() => {
    if (!source) return [];
    return [...source.all(), ...(source.legends?.all() ?? [])];
  }, [source]);
  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const abilityOf = (p: RadarProfile) => ATTR_KEYS.reduce((s, k) => s + toAttributes(p)[k], 0);
  const pickedPlayers = useMemo(() => (myTeam?.picks ?? [])
    .map((pk) => byId.get(pk.playerId))
    .filter((p): p is RadarProfile => !!p)
    .sort((a, b) => abilityOf(b) - abilityOf(a) || a.name.localeCompare(b.name)), [myTeam, byId]);
  const opponentOptions = useMemo(() => (source
    ? teamInfos(source)
      .filter((t) => t.key !== LEGEND_KEY && source.byTeam(t.key).length >= 11)
      .map((t) => ({ key: t.key, name: t.name }))
    : []), [source]);
  const posMap = useMemo(() => {
    const m = new Map<string, string>();
    if (groups) for (const entries of Object.values(groups.groups)) for (const e of entries) m.set(e.id, e.pos);
    return m;
  }, [groups]);
  const owned = useMemo(() => {
    const m = new Map<string, string>();
    if (state) for (const t of state.teams) for (const p of t.picks) m.set(p.playerId, t.id);
    return m;
  }, [state]);
  const packLocked = useMemo(() => {
    const m = new Map<string, string>();
    if (state) {
      for (const t of state.teams) {
        for (const pack of t.packs ?? []) {
          for (const o of pack.options) m.set(o.playerId, t.id === myTeam?.id ? '你的待开卡包候选' : `${t.id} 的待开卡包候选`);
        }
      }
    }
    return m;
  }, [state, myTeam?.id]);
  const pickPos = useMemo(() => {
    const counts: Record<string, number> = { G: 0, D: 0, M: 0, F: 0 };
    if (myTeam) for (const pk of myTeam.picks) {
      const pos = posMap.get(pk.playerId) ?? byId.get(pk.playerId)?.pos;
      if (pos) counts[pos] = (counts[pos] ?? 0) + 1;
    }
    return counts;
  }, [myTeam, posMap, byId]);
  const spent = myTeam?.picks.reduce((s, p) => s + p.priceEur, 0) ?? 0;
  const groupEntries = useMemo(() => (groups && accountId ? groups.groups[accountId] ?? [] : []), [groups, accountId]);
  const draftPool = useMemo(
    () => groupEntries.flatMap((e) => {
      const p = byId.get(e.id);
      return p ? [{ p, ability: e.ability, pos: e.pos }] : [];
    }),
    [groupEntries, byId],
  );
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const posOrder: Record<string, number> = { G: 0, D: 1, M: 2, F: 3 };
    const byAbility = (a: { p: RadarProfile; ability: number }, b: { p: RadarProfile; ability: number }) =>
      b.ability - a.ability || a.p.name.localeCompare(b.p.name);
    return draftPool
      .filter(({ p, pos }) => {
        if (posFilter !== 'ALL' && pos !== posFilter) return false;
        if (q && !p.name.toLowerCase().includes(q) && !p.team.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => {
        let diff = 0;
        if (sortBy === 'value') diff = (market?.get(b.p.id)?.marketValueEur ?? 0) - (market?.get(a.p.id)?.marketValueEur ?? 0);
        else if (sortBy === 'rating') diff = (b.p.rating ?? -1) - (a.p.rating ?? -1);
        else if (sortBy === 'apps') diff = (b.p.apps ?? -1) - (a.p.apps ?? -1);
        else if (sortBy === 'pos') diff = (posOrder[a.pos] ?? 9) - (posOrder[b.pos] ?? 9);
        else if (sortBy === 'name') diff = a.p.name.localeCompare(b.p.name);
        return diff !== 0 ? diff : byAbility(a, b);
      });
  }, [draftPool, search, posFilter, sortBy, market]);

  const doLogin = async () => {
    setErr(''); setMsg('');
    try {
      const r = await api('/api/login', { accountId, passcode: pass }, true);
      const nextToken = String(r.token || '');
      const nextAccount = String(r.accountId || accountId);
      setToken(nextToken);
      setAccountId(nextAccount);
      saveLeague8Session(nextToken, nextAccount);
      setPass('');
      const t = (r.state as DbState).teams.find((x) => x.ownerAccountId === r.accountId);
      setNewName(t?.name ?? ''); setNewShort(t?.short ?? '');
      setMsg(r.mustChange ? '登录成功，请先修改自己的口令' : '登录成功');
    } catch (e) { setErr((e as Error).message); }
  };
  const doLogout = async () => {
    try { await api('/api/logout', {}); } catch { /* 会话已过期时忽略 */ }
    setToken('');
    setAccountId('');
    clearLeague8Session();
    setMsg('已退出');
  };
  const act = async (fn: () => Promise<unknown>, okMsg: string) => {
    setErr(''); setMsg('');
    try { await fn(); setMsg(okMsg); } catch (e) { setErr((e as Error).message); }
  };
  const startTest = () => {
    setErr(''); setMsg('');
    if (!source || !myTeam) { setErr('数据尚未加载'); return; }
    const pickedProfiles = myTeam.picks
      .map((p) => byId.get(p.playerId))
      .filter((p): p is RadarProfile => !!p);
    const home = buildLeagueMatchTeam(myTeam, pickedProfiles);
    if (!home) { setErr('至少选满 11 人并保存首发后才能试阵'); return; }
    const infos = teamInfos(source).filter((t) => t.key !== LEGEND_KEY && source.byTeam(t.key).length >= 11);
    if (!infos.length) { setErr('没有可用的 AI 球队'); return; }
    const info = (testOpponentKey ? infos.find((t) => t.key === testOpponentKey) : undefined) ??
      infos[Math.floor(Math.random() * infos.length)];
    const away = buildSquad(source.byTeam(info.key), {
      name: info.name, short: info.short, color: info.color, color2: info.color2, formation: info.formation,
    }).team;
    const off = myTeam.formationOff && myTeam.lineup.offStarters?.length
      ? {
        starters: myTeam.lineup.offStarters,
        zones: myTeam.lineup.offZones ?? [],
        roles: (myTeam.lineup.offRoles ?? []) as Array<{ role: TacticRoleId; duty: Duty }>,
      }
      : undefined;
    startTestMatch(home, away, myTeam.tactics as Partial<Tactics>, off);
  };
  const createRoom = async () => {
    setRoomErr(''); setRoomMsg('');
    if (!token || !myTeam) { setRoomErr('请先登录'); return; }
    if (myTeam.picks.length < 11) { setRoomErr('请先选满 11 人并保存阵型'); return; }
    try {
      const r = await api('/api/room/create', {});
      setRoom(r.room as RoomState);
      setRoomMsg('房间已创建，把房间号发给对手');
    } catch (e) { setRoomErr((e as Error).message); }
  };

  const joinRoom = async () => {
    setRoomErr(''); setRoomMsg('');
    if (!token || !myTeam) { setRoomErr('请先登录'); return; }
    const code = roomCodeInput.trim().toUpperCase();
    if (!code) { setRoomErr('请输入房间号'); return; }
    try {
      const r = await api('/api/room/join', { code });
      setRoom(r.room as RoomState);
      setRoomCodeInput('');
      setRoomMsg('已加入房间，等倒计时结束自动开赛');
    } catch (e) { setRoomErr((e as Error).message); }
  };

  const leaveRoom = async () => {
    if (!room) return;
    try { await api('/api/room/leave', { code: room.code }); } catch { /* 已过期 */ }
    setRoom(null);
    setRoomMsg('已离开房间');
    setRoomErr('');
  };

  const tryStartRoom = async (r: RoomState) => {
    if (r.status !== 'playing' || !r.startedAt || !r.seed) return;
    if (!r.homeTeam || !r.awayTeam) return;
    const key = `${r.code}:${r.startedAt}`;
    if (startedRoomRef.current === key) return;
    const serverOffset = r.now - Date.now();
    const startLocal = r.startedAt - serverOffset;
    if (Date.now() < startLocal) return;
    startedRoomRef.current = key;
    try {
      const data = await api(`/api/room/frames?code=${encodeURIComponent(r.code)}`) as any;
      const snapshot = data?.snapshot;
      if (!snapshot?.home || !snapshot?.away || !Number.isFinite(Number(snapshot.seed))) {
        throw Error('官方房间比赛数据不完整');
      }
      startRoomMatch(snapshot.home, snapshot.away, Number(snapshot.seed), {
        homeTactics: snapshot.homeTactics,
        awayTactics: snapshot.awayTactics,
        homeOff: snapshot.homeOff,
        awayOff: snapshot.awayOff,
        official: {
          fixtureId: 0,
          frames: Array.isArray(data.frames) ? data.frames : [],
          events: Array.isArray(data.events) ? data.events : [],
          live: !!data.live,
          token,
          framesUrl: `/api/room/frames?code=${encodeURIComponent(r.code)}`,
          actionUrl: '/api/room/action',
          actionMeta: { code: r.code },
          kind: 'room',
        },
        controlledSide: r.hostAccountId === accountId ? 0 : 1,
      });
    } catch (e) {
      startedRoomRef.current = '';
      setRoomErr((e as Error).message);
    }
  };

  const startOfficial = async (fixtureId: number, mode: 'live' | 'replay') => {
    const r = await api(`/api/fixture/frames?id=${fixtureId}`) as any;
    const snapshot = r?.snapshot;
    if (!snapshot?.home || !snapshot?.away || !Number.isFinite(Number(snapshot.seed))) {
      throw Error('官方比赛数据不完整');
    }
    if (mode === 'live' && !r?.live) throw Error('直播已经结束，请刷新');
    const fixture = state?.fixtures.find((f) => f.id === fixtureId);
    const mySide: 0 | 1 = fixture && myTeam
      ? (fixture.home_id === myTeam.id ? 0 : fixture.away_id === myTeam.id ? 1 : 0)
      : 0;
    startRoomMatch(snapshot.home, snapshot.away, Number(snapshot.seed), {
      homeTactics: snapshot.homeTactics,
      awayTactics: snapshot.awayTactics,
      homeOff: snapshot.homeOff,
      awayOff: snapshot.awayOff,
      official: {
        fixtureId,
        frames: Array.isArray(r.frames) ? r.frames : [],
        events: Array.isArray(r.events) ? r.events : [],
        live: mode === 'live',
        token,
        framesUrl: `/api/fixture/frames?id=${fixtureId}`,
        actionUrl: '/api/fixture/action',
        actionMeta: { fixtureId },
        kind: 'league',
      },
      controlledSide: mySide,
    });
  };

  const watchReplay = async (fixtureId: number, seekClock?: number) => {
    setMsg(''); setErr('');
    try {
      await startOfficial(fixtureId, 'replay');
      if (seekClock !== undefined) useGame.getState().seekOfficial(seekClock);
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const enterLive = async (fixtureId: number) => {
    setMsg(''); setErr(''); setLiveBusy(true);
    try {
      await startOfficial(fixtureId, 'live');
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLiveBusy(false);
    }
  };

  const openMatchStats = async (fixtureId: number) => {
    setMsg(''); setErr('');
    try {
      const r = await api(`/api/fixture/events?id=${fixtureId}`) as unknown as FixtureStatsData;
      setMatchStats(r);
      setModal(null);
    } catch (e) { setErr((e as Error).message); }
  };

  const openEventReplay = async (fixtureId: number) => {
    setMsg(''); setErr('');
    try {
      const r = await api(`/api/fixture/events?id=${fixtureId}`) as unknown as EventReplayData;
      setEventReplay(r);
      setEventFilter('key');
      setModal(null);
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  useEffect(() => {
    if (!room || !token) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const res = await api(`/api/room?code=${encodeURIComponent(room.code)}`);
        if (cancelled) return;
        const next = res.room as RoomState | undefined;
        if (!next) return;
        setRoom(next);
        tryStartRoom(next);
      } catch (e) {
        if (cancelled) return;
        const msg = (e as Error).message;
        if (msg.includes('不存在') || msg.includes('过期')) {
          setRoom(null);
          setRoomErr('房间已过期或已关闭');
        }
      }
    };
    void poll();
    const timer = setInterval(() => { void poll(); }, 400);
    return () => { cancelled = true; clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.code, room?.status, token]);

  const maxSquad = groups?.maxSquad ?? 18;
  const maxPos = groups?.positionMax ?? { G: 3, D: 18, M: 18, F: 18 };
  const minPos = groups?.positionMin ?? { G: 2, D: 0, M: 0, F: 0 };
  const detailPlayer = detailPlayerId ? byId.get(detailPlayerId) ?? null : null;
  let detailDef: PlayerDef | null = null;
  let detailTeam: Team | null = null;
  if (detailPlayer && myTeam) {
    const role = posToRole(detailPlayer.pos);
    const attr = toAttributes(detailPlayer);
    detailDef = {
      name: detailPlayer.name,
      number: Math.max(1, pickedPlayers.findIndex((p) => p.id === detailPlayer.id) + 1),
      role, slotRole: role, attr, slotU: 0, slotW: 0,
      ...defaultRoleFieldsForLine(role),
      traits: deriveTraits(attr, role),
      meta: { radarId: detailPlayer.id, source: detailPlayer.source },
    };
    detailTeam = {
      name: myTeam.name, short: myTeam.short, color: myTeam.color, color2: myTeam.color2,
      formation: '4-3-3', strength: 0, players: [detailDef], subs: [],
    };
  }

  return (
    <div className="app setup league8-app">
      <header className="league8-topbar">
        <div className="league8-brand">
          <span className="league8-mark">8</span>
          <div>
            <h1>8 队联赛 · 本地数据库</h1>
            <p className={online ? 'league8-online' : 'league8-offline'}>{online ? 'SQLite 在线' : '离线缓存'}</p>
          </div>
        </div>
        <div className="league8-top-actions">
          {token && myTeam && <span className="league8-user">当前：<b>{accountId}</b> · {myTeam.name}</span>}
          {token && myTeam && <button className="btn ghost" onClick={() => setModal('roster')}>我的阵容</button>}
          {token && myTeam && <button className="btn ghost" onClick={() => setModal('teams')}>8 支球队</button>}
          {token && <button className="btn ghost" onClick={() => setModal('settings')}>设置</button>}
          <button className="btn ghost" onClick={() => void refresh()}>刷新</button>
          <button className="btn ghost" onClick={onBack}>返回</button>
        </div>
      </header>

      {token && myLive && (
        <section className="league8-live-banner">
          <div className="league8-live-main">
            <span className="league8-live-dot">● 直播中</span>
            <b>{state?.teams.find((t) => t.id === myLive.home_id)?.name ?? myLive.home_id}</b>
            <span className="league8-live-score">{myLiveState?.homeGoals ?? 0} : {myLiveState?.awayGoals ?? 0}</span>
            <b>{state?.teams.find((t) => t.id === myLive.away_id)?.name ?? myLive.away_id}</b>
            <span className="league8-live-clock">{myLiveState?.minute ?? '0′'}</span>
          </div>
          <div className="league8-live-sub">
            {myLiveState?.lastEvent?.text || '比赛进行中，点击进入直播画面'}
          </div>
          <button type="button" className="btn primary" disabled={liveBusy} onClick={() => void enterLive(myLive.id)}>
            {liveBusy ? '连接直播…' : '进入直播'}
          </button>
        </section>
      )}

      <div className={`league8-grid ${token ? (modal ? 'with-modal' : 'signed-in') : 'login-only'}`}>
        {(!token || modal === 'roster') && (
          <>
            {token && <div className="league8-modal-backdrop" onClick={() => setModal(null)} />}
            <section className={`league8-card ${token ? 'league8-modal-card league8-roster-card' : 'league8-login-card'}`}>
              <div className="league8-modal-head">
                <h2>{token ? '我的阵容' : '账号登录'}</h2>
                {token && <button className="btn ghost" onClick={() => setModal(null)}>关闭</button>}
              </div>
          {token ? (
            <div>
              <p>当前：<b>{accountId}</b> · <b>{myTeam?.name}</b>（{myTeam?.short}）</p>
              <p>已选 <b>{myTeam?.picks.length ?? 0}/{groups?.maxSquad ?? 18}</b> 人 · 阵容身价 {marketValue(spent)}（选人不限预算）</p>
              <h3 className="sec">我的选人名单</h3>
              {pickedPlayers.length ? (
                <div className="league8-picked">
                  {pickedPlayers.map((p) => (
                    <button type="button" key={p.id} className="league8-player league8-picked-btn" onClick={() => setDetailPlayerId(p.id)} title="查看球员属性">
                      <b>{p.name}</b>
                      <span>{p.pos} · 能力 {abilityOf(p)} · 最佳 {bestPosition(toAttributes(p)).label}</span>
                    </button>
                  ))}
                </div>
              ) : <p className="note">尚未选人</p>}
              <div className="league8-actions">
                <button className="btn ghost" onClick={() => void doLogout()}>退出登录</button>
              </div>
            </div>
          ) : (
            <div className="league8-login">
              <label>账号
                <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                  <option value="">选择账号</option>
                  {(state?.accounts ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}（{a.id}）</option>)}
                </select>
              </label>
              <label>口令<input type="password" value={pass} onChange={(e) => setPass(e.target.value)} /></label>
              <button className="btn primary" onClick={() => void doLogin()}>登录</button>
              <button className="btn ghost league8-admin-toggle" onClick={() => setAdminOpen((v) => !v)}>{adminOpen ? '收起管理员令牌' : '管理员令牌'}</button>
              {adminOpen && (
                <label className="league8-inline league8-admin-field">管理员令牌
                  <input type="password" value={adminToken} onChange={(e) => { setAdminToken(e.target.value); localStorage.setItem('fm-league8-admin', e.target.value); }} placeholder="公网访问时必填" />
                </label>
              )}
            </div>
          )}
          {(msg || err) && <p className={`note ${err ? 'warn-note' : ''}`}>{err || msg}</p>}
            </section>
          </>
        )}

        {token && myTeam && (
          <section className="league8-card league8-main-card">
            {(msg || err) && <p className={`note league8-toast ${err ? 'warn-note' : ''}`}>{err || msg}</p>}
            <div className="league8-tabs">
              {([['team', '队名与口令'], ['tactics', '阵型战术'], ['packs', '卡包'], ['room', '实时对战'], ['league', '联赛']] as const).map(([k, label]) => (
                <button key={k} className={`btn ${tab === k ? 'primary' : 'ghost'}`} onClick={() => { setTab(k); setMsg(''); setErr(''); }}>{label}</button>
              ))}
            </div>

            {tab === 'team' && (
              <div>
                <h2>修改队名与口令</h2>
                <label>队名<input value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={24} /></label>
                <label>简称<input value={newShort} onChange={(e) => setNewShort(e.target.value)} maxLength={5} /></label>
                <button className="btn primary" onClick={() => void act(() => api('/api/team', { name: newName, short: newShort }), '队名已保存')}>保存队名</button>
                <h3>修改口令</h3>
                <label>原口令<input type="password" value={oldPass} onChange={(e) => setOldPass(e.target.value)} /></label>
                <label>新口令（至少 6 位）<input type="password" value={newPass} onChange={(e) => setNewPass(e.target.value)} /></label>
                <button className="btn ghost" onClick={() => void act(async () => {
                  await api('/api/password', { oldPasscode: oldPass, newPasscode: newPass });
                  setOldPass(''); setNewPass('');
                }, '口令已修改')}>修改口令</button>
              </div>
            )}

            {tab === 'draft' && (
              <div>
                <h2>梦幻选秀 · 你的球员池（{accountId} 组）</h2>
                {!groups ? (
                  <p className="note">正在加载分组数据...</p>
                ) : (
                  <>
                    <p className="note">
                      本组 {groupEntries.length} 名球员。全部球员按能力值蛇形均分为 8 组，组间不重复；你只能从本组选人。
                      最多选 {maxSquad} 人；门将至少 {minPos.G} 人、最多 {maxPos.G} 人；后卫、中场、前锋无最低/最高人数限制。当前按能力值从高到低显示。
                    </p>
                    <div className="league8-actions">
                      <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="搜索姓名或球队" />
                      <select value={posFilter} onChange={(e) => setPosFilter(e.target.value)}>
                        {['ALL', 'G', 'D', 'M', 'F'].map((p) => <option key={p} value={p}>{p === 'ALL' ? '全部位置' : p}</option>)}
                      </select>
                      <select value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
                        <option value="ability">按能力从高到低</option>
                        <option value="value">按身价从高到低</option>
                        <option value="rating">按外部评分从高到低</option>
                        <option value="apps">按出场数从多到少</option>
                        <option value="pos">按位置（门将→前锋）</option>
                        <option value="name">按姓名 A–Z</option>
                      </select>
                    </div>
                    <p className="note">
                      已选 <b>{myTeam.picks.length}/{maxSquad}</b> · 门将 {pickPos.G}/{maxPos.G} · 后卫 {pickPos.D} · 中场 {pickPos.M} · 前锋 {pickPos.F}
                      （最低要求：门将 {minPos.G}；其他位置无最低限制）
                    </p>
                    <div className="league8-roster">
                      {filtered.map(({ p, ability, pos }) => {
                        const price = market?.get(p.id)?.marketValueEur ?? 0;
                        const owner = owned.get(p.id);
                        const packed = packLocked.get(p.id);
                        const mine = owner === myTeam.id;
                        const full = myTeam.picks.length >= maxSquad;
                        const posFull = (pickPos[pos] ?? 0) >= (maxPos[pos] ?? 8);
                        const stars = abilityStars(toAttributes(p), posToRole(p.pos));
                        const bestLabel = bestPosition(toAttributes(p)).label;
                        return <div key={p.id} className="league8-player" data-ability={ability} data-pos={pos}>
                          <b>{p.name} <span className="league8-pos-label" title="按 16 项能力计算的最佳具体位置">{bestLabel}</span></b>
                          <span>{pos} · {p.source === 'fc27-icon' || p.source === 'fc27-hero' ? (p.source === 'fc27-icon' ? '传奇' : '英雄') : p.team}</span>
                          <span>能力 {ability} · {stars}/5 · 最佳 {bestLabel}</span>
                          <span>{marketValue(price)}</span>
                          {mine ? (
                            <button className="btn ghost" onClick={() => void act(() => api('/api/pick', { playerId: p.id, remove: true }), `已移出 ${p.name}`)}>移出</button>
                          ) : owner ? (
                            <span className="dim">已归属 {state?.teams.find((t) => t.id === owner)?.short}</span>
                          ) : packed ? (
                            <span className="league8-pack-lock" title={`${packed}；开包时如果没选他，才会回到可选池`}>🔒 卡包锁定</span>
                          ) : (
                            <button className="btn primary" disabled={full || posFull} onClick={() => void act(() => api('/api/pick', { playerId: p.id }), `已选中 ${p.name}`)}>选择</button>
                          )}
                          <button
                            type="button"
                            className="btn ghost league8-look"
                            title={`查看 ${p.name} 的 16 项能力值`}
                            aria-label={`查看 ${p.name} 的能力值`}
                            onClick={() => setDetailPlayerId(p.id)}
                          >🔍</button>
                        </div>;
                      })}
                    </div>
                  </>
                )}
              </div>
            )}

            {tab === 'tactics' && (
              <League8Lineup
                key={`${myTeam.id}:${myTeam.presets?.find((p) => p.active)?.id ?? 'default'}`}
                team={myTeam}
                byId={byId}
                abilityOf={abilityOf}
                onSave={async (payload) => { await api('/api/tactics', payload); }}
                onTestMatch={startTest}
                opponents={opponentOptions}
                opponentKey={testOpponentKey}
                onOpponentChange={setTestOpponentKey}
                presets={myTeam.presets}
                activePresetId={myTeam.presets?.find((p) => p.active)?.id}
                onActivatePreset={async (id) => { await api('/api/presets/activate', { id }); }}
                onSaveAsPreset={async (name) => { await api('/api/presets/save', { name }); }}
                onDeletePreset={async (id) => { await api('/api/presets/delete', { id }); }}
              />
            )}

            {tab === 'packs' && (
              <League8Packs
                team={myTeam}
                byId={byId}
                abilityOf={abilityOf}
                api={api}
              />
            )}

            {tab === 'room' && (
              <div>
                <h2>实时对战房间</h2>
                {!room ? (
                  <>
                    <p className="note">
                      创建房间并把房间号发给对手；对手输入房间号加入后，双方同时开始同一场比赛，默认 16 倍速。
                      房间比赛使用双方已保存的首发、阵型、无球职责与战术，不写入联赛成绩。
                    </p>
                    <div className="league8-actions">
                      <button className="btn primary" onClick={() => void createRoom()}>创建房间</button>
                    </div>
                    <div className="league8-actions">
                      <input
                        value={roomCodeInput}
                        onChange={(e) => setRoomCodeInput(e.target.value.toUpperCase())}
                        placeholder="输入房间号"
                        maxLength={6}
                      />
                      <button className="btn ghost" onClick={() => void joinRoom()}>加入房间</button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="note">
                      房间号：<b className="league8-room-code">{room.code}</b>
                      {' '}
                      <button className="btn ghost" onClick={() => { void navigator.clipboard?.writeText(room.code); }}>复制</button>
                    </p>
                    <p className="note">
                      状态：{room.status === 'waiting' ? '等待对手加入' : room.status === 'finished' ? '比赛已结束' : '已就绪，倒计时后自动开赛'} · 默认 16 倍速
                    </p>
                    <div className="league8-room-teams">
                      {room.homeTeam && <div className="league8-player"><b>{room.homeTeam.name}</b><span>房主</span></div>}
                      {room.awayTeam && <div className="league8-player"><b>{room.awayTeam.name}</b><span>挑战者</span></div>}
                      {!room.awayTeam && <p className="note">等待另一名玩家输入房间号加入。</p>}
                    </div>
                    <div className="league8-actions">
                      <button className="btn ghost" onClick={() => void leaveRoom()}>离开房间</button>
                    </div>
                    {room.status === 'playing' && <p className="note">比赛即将开始，请保持页面开启。</p>}
                    {room.status === 'finished' && <p className="note">服务器权威比赛已结束。</p>}
                  </>
                )}
                {(roomErr || roomMsg) && <p className={`note ${roomErr ? 'warn-note' : ''}`}>{roomErr || roomMsg}</p>}
              </div>
            )}

            {tab === 'league' && (
              <div>
                <div className="l8-enhance-tabs">
                  {([['matchday', '比赛日总览'], ['scout', '对手情报'], ['digest', '每轮战报'], ['odds', '卡池公示']] as const).map(([k, label]) => (
                    <button key={k} type="button" className={`btn ${enhanceTab === k ? 'primary' : 'ghost'}`}
                      onClick={() => setEnhanceTab(k)}>{label}</button>
                  ))}
                </div>
                {enhanceTab === 'matchday' && state && (
                  <MatchdayOverview
                    fixtures={state.fixtures as unknown as L8Fixture[]}
                    teams={state.teams as unknown as L8Team[]}
                    round={state.fixtures.filter((f) => !f.played).reduce((m, f) => Math.min(m, f.matchday), 14)}
                    onEnterLive={(id) => void enterLive(id)}
                    onWatchReplay={(id) => void watchReplay(id)}
                  />
                )}
                {enhanceTab === 'scout' && state && myTeam && (
                  <OpponentScout
                    fixtures={state.fixtures as unknown as L8Fixture[]}
                    teams={state.teams as unknown as L8Team[]}
                    standings={state.standings}
                    myTeamId={myTeam.id}
                    round={state.fixtures.filter((f) => !f.played).reduce((m, f) => Math.min(m, f.matchday), 14)}
                    onActivatePreset={(id) => void act(() => api('/api/presets/activate', { id }), '已切换阵容方案')}
                    playerName={(id) => byId.get(id)?.name ?? id}
                  />
                )}
                {enhanceTab === 'digest' && state && (
                  <RoundDigest
                    fixtures={state.fixtures as unknown as L8Fixture[]}
                    teams={state.teams as unknown as L8Team[]}
                    standings={state.standings}
                    round={state.fixtures.filter((f) => f.played).reduce((m, f) => Math.max(m, f.matchday), 1)}
                    playerName={(id) => byId.get(id)?.name ?? id}
                  />
                )}
                {enhanceTab === 'odds' && <PackOdds />}
                <h2>联赛积分榜</h2>
                {(state?.standings ?? []).map((s) => {
                  const t = state?.teams.find((x) => x.id === s.teamId);
                  return <div key={s.teamId} className="league8-player">
                    <span className="chip" style={{ background: t?.color, color: textOn(t?.color || '#fff') }}>{t?.short}</span>
                    <b>{t?.name}</b>
                    <span>{s.played}场 {s.won}胜{s.drawn}平{s.lost}负</span>
                    <span>{s.points} 分</span>
                  </div>;
                })}
                <h3 className="sec">射手榜 / 助攻榜</h3>
                <p className="note">按已结束的联赛比赛统计；正在直播的进球会在终场后入榜。</p>
                <div className="league8-leaders">
                  <div className="league8-leader-card">
                    <h4>射手榜</h4>
                    {(state?.topScorers ?? []).length === 0 && <p className="note">还没有进球。</p>}
                    {(state?.topScorers ?? []).slice(0, 10).map((r, i) => (
                      <div key={`s-${r.playerId ?? r.playerName}-${r.teamId}`} className="league8-leader-row">
                        <span className="league8-leader-rank">{i + 1}</span>
                        <span className="chip" style={{ background: r.teamColor, color: textOn(r.teamColor || '#fff') }}>{r.teamShort}</span>
                        <b>{r.playerName}</b>
                        <span className="league8-leader-stat">{r.goals} 球</span>
                      </div>
                    ))}
                  </div>
                  <div className="league8-leader-card">
                    <h4>助攻榜</h4>
                    {(state?.topAssists ?? []).length === 0 && <p className="note">还没有助攻。</p>}
                    {(state?.topAssists ?? []).slice(0, 10).map((r, i) => (
                      <div key={`a-${r.playerId ?? r.playerName}-${r.teamId}`} className="league8-leader-row">
                        <span className="league8-leader-rank">{i + 1}</span>
                        <span className="chip" style={{ background: r.teamColor, color: textOn(r.teamColor || '#fff') }}>{r.teamShort}</span>
                        <b>{r.playerName}</b>
                        <span className="league8-leader-stat">{r.assists} 助</span>
                      </div>
                    ))}
                  </div>
                </div>
                <h3 className="sec">赛程与赛果（14轮 · 主客双循环）</h3>
                <p className="note">
                  每天北京时间 11:00 一轮，第 1 轮是 2026-12-31 11:00。到点后服务器会以 16× 直播比赛；留在本页每 2 秒刷新直播进度，结束后保存逐事件回放，可点“事件回放”或“动画重演”查看。
                </p>
                <div className="league8-fixtures">
                  {Array.from({ length: 14 }, (_, i) => i + 1).map((matchday) => {
                    const fixtures = (state?.fixtures ?? []).filter((f) => f.matchday === matchday);
                    if (!fixtures.length) return null;
                    const at = fixtures[0]?.scheduled_at;
                    return <div className="league8-fixture-round" key={matchday}>
                      <div className="league8-fixture-round-head">
                        <b>第 {matchday} 轮</b>
                        <span>{formatKickoff(at)} 北京时间</span>
                      </div>
                      {fixtures.map((f) => {
                        const home = state?.teams.find((t) => t.id === f.home_id);
                        const away = state?.teams.find((t) => t.id === f.away_id);
                        const played = !!f.played;
                        const live = fixtureLiveState(f);
                        const scorers = parseFixtureJson<Array<{ side: number; minute: string; player: string; assist?: string }>>(f.scorers_json, []);
                        const stats = parseFixtureJson<{
                          home?: { shots?: number; xg?: number };
                          away?: { shots?: number; xg?: number };
                        }>(f.stats_json, {});
                        return <div className="league8-fixture" key={f.id}>
                          <div className="league8-fixture-row">
                            <span className="chip" style={{ background: home?.color, color: textOn(home?.color || '#fff') }}>{home?.short ?? f.home_id}</span>
                            <b>{home?.name ?? f.home_id}</b>
                            <span className="league8-fixture-score">
                              {played ? `${f.home_goals} : ${f.away_goals}` : live ? `${live.homeGoals ?? 0} : ${live.awayGoals ?? 0}` : '未赛'}
                            </span>
                            <b>{away?.name ?? f.away_id}</b>
                            <span className="chip" style={{ background: away?.color, color: textOn(away?.color || '#fff') }}>{away?.short ?? f.away_id}</span>
                            {played ? (
                              <span className="league8-fixture-actions">
                                <button type="button" className="btn ghost" title="逐事件存档，不受后续引擎升级影响" onClick={() => void openEventReplay(f.id)}>事件回放</button>
                                <button type="button" className="btn ghost" title="播放服务器记录的官方逐帧画面（不是本地重算）" onClick={() => void watchReplay(f.id)}>动画重演</button>
                                <button type="button" className="btn ghost" title="查看本场详细统计与射门明细" onClick={() => void openMatchStats(f.id)}>赛后数据</button>
                              </span>
                            ) : live ? (
                              <button type="button" className="btn primary" onClick={() => void enterLive(f.id)}>进入直播</button>
                            ) : (
                              <span className="league8-fixture-wait">等开赛</span>
                            )}
                          </div>
                          {live && (
                            <span className="league8-fixture-live">
                              ● 直播中 · {live.minute ?? '0′'}{live.lastEvent?.text ? ` · ${live.lastEvent.text}` : ''}
                            </span>
                          )}
                          {played && (
                            <span className="league8-fixture-scorers">
                              {scorers.length
                                ? `进球：${scorers.map((x) => `${x.minute} ${x.player}${x.assist ? `（${x.assist}助攻）` : ''}`).join(' · ')}`
                                : '进球：无'}
                              {' · '}射门 {stats.home?.shots ?? '—'} vs {stats.away?.shots ?? '—'} · xG {stats.home?.xg ?? '—'} vs {stats.away?.xg ?? '—'}
                            </span>
                          )}
                        </div>;
                      })}
                    </div>;
                  })}
                </div>
                <h3 className="sec">最近试阵/对战记录</h3>
                {(state?.testMatches ?? []).length === 0 && <p className="note">还没有试阵记录。</p>}
                {(state?.testMatches ?? []).map((m) => (
                  <div key={m.id} className="league8-test-match">
                    <div className="league8-test-row">
                      <span className="chip" style={{ background: m.homeColor, color: textOn(m.homeColor) }}>{m.homeShort || m.homeName.slice(0, 3)}</span>
                      <b>{m.homeName} {m.homeGoals} : {m.awayGoals} {m.awayName}</b>
                      <span className="chip" style={{ background: m.awayColor, color: textOn(m.awayColor) }}>{m.awayShort || m.awayName.slice(0, 3)}</span>
                    </div>
                    <span className="note">
                      {new Date(m.at).toLocaleString('zh-CN', { hour12: false })}
                      {' · '}
                      {m.scorers.length
                        ? m.scorers.map((x) => `${x.minute} ${x.player}${x.assist ? `（${x.assist}助攻）` : ''}`).join(' · ')
                        : '无进球'}
                    </span>
                    <span className="note">
                      射门 {String((m.stats.home as { shots?: number } | undefined)?.shots ?? '—')} vs {String((m.stats.away as { shots?: number } | undefined)?.shots ?? '—')} · xG {String((m.stats.home as { xg?: number } | undefined)?.xg ?? '—')} vs {String((m.stats.away as { xg?: number } | undefined)?.xg ?? '—')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {modal === 'teams' && (
          <>
            <div className="league8-modal-backdrop" onClick={() => setModal(null)} />
            <section className="league8-card league8-modal-card league8-teams-card">
              <div className="league8-modal-head">
                <h2>8 支球队</h2>
                <button className="btn ghost" onClick={() => setModal(null)}>关闭</button>
              </div>
          {(state?.teams ?? []).map((t) => (
            <div key={t.id} className="league8-team">
              <span className="chip" style={{ background: t.color, color: textOn(t.color) }}>{t.short}</span>
              <b>{t.name}</b>
              <span>{t.ownerAccountId} · {t.formation}</span>
              <span>{t.picks.length} 人 · 阵容身价 {marketValue(t.picks.reduce((s, p) => s + p.priceEur, 0))}</span>
            </div>
          ))}
            </section>
          </>
        )}

        {modal === 'settings' && (
          <>
            <div className="league8-modal-backdrop" onClick={() => setModal(null)} />
            <section className="league8-card league8-modal-card league8-settings-card">
              <div className="league8-modal-head">
                <h2>设置</h2>
                <button className="btn ghost" onClick={() => setModal(null)}>关闭</button>
              </div>
              <p className="note">当前：<b>{accountId}</b> · <b>{myTeam?.name}</b> · 登录状态：已登录</p>
              <label className="league8-inline league8-admin-field">管理员令牌
                <input type="password" value={adminToken} onChange={(e) => { setAdminToken(e.target.value); localStorage.setItem('fm-league8-admin', e.target.value); }} placeholder="公网访问时必填" />
              </label>
              <div className="league8-actions">
                <button className="btn ghost" onClick={() => void refresh()}>刷新数据</button>
                <button className="btn ghost" onClick={() => void doLogout()}>退出登录</button>
              </div>
              {(msg || err) && <p className={`note ${err ? 'warn-note' : ''}`}>{err || msg}</p>}
            </section>
          </>
        )}

        {eventReplay && (
          <>
            <div className="league8-modal-backdrop" onClick={() => setEventReplay(null)} />
            <section className="league8-card league8-modal-card league8-event-card">
              <div className="league8-modal-head">
                <div>
                  <h2>事件回放 · 第 {eventReplay.matchday} 轮</h2>
                  <p className="note">逐事件文字存档，不受后续引擎升级影响；点“看动画”会跳到官方动画中的对应分钟。</p>
                </div>
                <button className="btn ghost" onClick={() => setEventReplay(null)}>关闭</button>
              </div>
              <div className="league8-event-score">
                <b>{state?.teams.find((t) => t.id === eventReplay.homeId)?.name ?? eventReplay.homeId}</b>
                <strong>{eventReplay.homeGoals} : {eventReplay.awayGoals}</strong>
                <b>{state?.teams.find((t) => t.id === eventReplay.awayId)?.name ?? eventReplay.awayId}</b>
              </div>
              <div className="league8-event-meta">
                <span>射门 {eventReplay.stats.home?.shots ?? '—'} vs {eventReplay.stats.away?.shots ?? '—'}</span>
                <span>xG {eventReplay.stats.home?.xg ?? '—'} vs {eventReplay.stats.away?.xg ?? '—'}</span>
                <span>共 {eventReplay.events.length} 条事件</span>
              </div>
              <div className="league8-event-filters">
                <button type="button" className={`btn ${eventFilter === 'key' ? 'primary' : 'ghost'}`} onClick={() => setEventFilter('key')}>关键事件</button>
                <button type="button" className={`btn ${eventFilter === 'all' ? 'primary' : 'ghost'}`} onClick={() => setEventFilter('all')}>全部事件</button>
                <button type="button" className="btn ghost" onClick={() => { const id = eventReplay.fixtureId; setEventReplay(null); void watchReplay(id); }}>动画重演</button>
              </div>
              <div className="league8-event-list">
                {eventReplay.events.filter((e) => eventFilter === 'all' || isKeyEvent(e)).map((e) => (
                  <div key={e.id} className={`league8-event-row ${e.type === 'goal' ? 'is-goal' : ''}`}>
                    <span className="league8-event-minute">{e.minute}</span>
                    <span className="chip" style={{ background: e.teamColor, color: textOn(e.teamColor || '#fff') }}>{e.teamShort}</span>
                    <span className="league8-event-type">{eventLabel(e)}</span>
                    <span className="league8-event-player">{e.player}{e.second && e.type === 'goal' ? `（${e.second} 助攻）` : ''}</span>
                    <span className="league8-event-score">{e.score[0]} : {e.score[1]}</span>
                    <span className="league8-event-detail">{e.detail}</span>
                    <button type="button" className="btn ghost league8-event-jump" onClick={() => {
                      const id = eventReplay.fixtureId;
                      setEventReplay(null);
                      void watchReplay(id, e.t);
                    }}>看动画</button>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}
      </div>
      {matchStats && (
        <MatchStatsModal
          data={matchStats}
          homeName={state?.teams.find((t) => t.id === matchStats.homeId)?.name ?? matchStats.homeId}
          awayName={state?.teams.find((t) => t.id === matchStats.awayId)?.name ?? matchStats.awayId}
          onClose={() => setMatchStats(null)}
        />
      )}
      {detailDef && detailTeam && (
        <PrePlayerDetail team={detailTeam} player={detailDef} onClose={() => setDetailPlayerId(null)} />
      )}
    </div>
  );
}
