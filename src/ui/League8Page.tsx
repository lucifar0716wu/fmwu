import { useEffect, useMemo, useState } from 'react';
import { useGame } from '../game/store';
import { FORMATION_NAMES } from '../engine/engine';
import { marketValue } from '../data/market';
import { textOn } from './kit';

type DbTeam = {
  id: string; name: string; short: string; color: string; color2: string;
  ownerAccountId: string; budgetEur: number; formation: string; formationOff: string;
  roles: Record<string, string>; tactics: Record<string, number>;
  picks: Array<{ playerId: string; priceEur: number }>;
};
type DbState = {
  accounts: Array<{ id: string; name: string; teamId: string }>;
  teams: DbTeam[];
  fixtures: Array<{ matchday: number; home_id: string; away_id: string; played: number; home_goals: number | null; away_goals: number | null }>;
  standings: Array<{ teamId: string; played: number; won: number; drawn: number; lost: number; goalsFor: number; goalsAgainst: number; points: number }>;
  transfers: unknown[];
};

/** 8 队联赛：本地 SQLite 服务持久化，8 账号登录/改密/改队名/预算内选人/阵型战术。 */
export function League8Page({ onBack }: { onBack: () => void }) {
  const market = useGame((g) => g.market);
  const source = useGame((g) => g.source);
  const [state, setState] = useState<DbState | null>(null);
  const [token, setToken] = useState('');
  const [adminToken, setAdminToken] = useState(() => localStorage.getItem('fm-league8-admin') || '');
  const [accountId, setAccountId] = useState('');
  const [pass, setPass] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [tab, setTab] = useState<'team' | 'draft' | 'tactics' | 'league'>('team');
  const [draftOpen, setDraftOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [posFilter, setPosFilter] = useState('ALL');
  const [newName, setNewName] = useState('');
  const [newShort, setNewShort] = useState('');
  const [oldPass, setOldPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [online, setOnline] = useState(true);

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

  const myTeam = useMemo(() => state?.teams.find((t) => t.ownerAccountId === accountId) ?? null, [state, accountId]);
  const players = useMemo(() => {
    if (!source) return [];
    return [...source.all(), ...(source.legends?.all() ?? [])];
  }, [source]);
  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const owned = useMemo(() => new Map<string, string>(), []);
  if (state) for (const t of state.teams) for (const p of t.picks) owned.set(p.playerId, t.id);
  const spent = myTeam?.picks.reduce((s, p) => s + p.priceEur, 0) ?? 0;
  const remaining = (myTeam?.budgetEur ?? 0) - spent;
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return players.filter((p) => {
      if (posFilter !== 'ALL' && p.pos !== posFilter) return false;
      if (q && !p.name.toLowerCase().includes(q) && !p.team.toLowerCase().includes(q)) return false;
      return true;
    }).sort((a, b) => (market?.get(b.id)?.marketValueEur ?? 0) - (market?.get(a.id)?.marketValueEur ?? 0)).slice(0, 80);
  }, [players, market, search, posFilter]);

  const doLogin = async () => {
    setErr(''); setMsg('');
    try {
      const r = await api('/api/login', { accountId, passcode: pass }, true);
      setToken(String(r.token || ''));
      setPass('');
      const t = (r.state as DbState).teams.find((x) => x.ownerAccountId === r.accountId);
      setNewName(t?.name ?? ''); setNewShort(t?.short ?? '');
      setMsg(r.mustChange ? '登录成功，请先修改自己的口令' : '登录成功');
    } catch (e) { setErr((e as Error).message); }
  };
  const act = async (fn: () => Promise<unknown>, okMsg: string) => {
    setErr(''); setMsg('');
    try { await fn(); setMsg(okMsg); } catch (e) { setErr((e as Error).message); }
  };

  return (
    <div className="app setup">
      <header className="setup-head">
        <div className="setup-head-row">
          <h1>8 队联赛 · 本地数据库</h1>
          <button className="btn ghost" onClick={onBack}>返回比赛日</button>
        </div>
        <p>
          {online ? '已连接本地 SQLite 服务，8 人各自登录后可改口令、改队名、在预算内选球员、设置阵型与战术。' : '本地服务未启动，请运行 npx tsx scripts/league8-server.ts；当前只能查看缓存。'}
        </p>
        <div className="league8-actions">
          <label className="league8-inline">管理员令牌
            <input type="password" value={adminToken} onChange={(e) => { setAdminToken(e.target.value); localStorage.setItem('fm-league8-admin', e.target.value); }} placeholder="公网访问时必填" />
          </label>
          <button className="btn ghost" onClick={() => void refresh()}>刷新</button>
        </div>
      </header>

      <div className="league8-grid">
        <section className="league8-card">
          <h2>账号登录</h2>
          {token ? (
            <div>
              <p>当前：<b>{accountId}</b> · <b>{myTeam?.name}</b>（{myTeam?.short}）</p>
              <p>预算 {marketValue(myTeam?.budgetEur)} · 已花 {marketValue(spent)} · 剩余 <b>{marketValue(remaining)}</b> · 已选 {myTeam?.picks.length ?? 0} 人</p>
              <div className="league8-actions">
                <button className="btn ghost" onClick={() => { setToken(''); setAccountId(''); setMsg('已退出'); }}>退出登录</button>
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
            </div>
          )}
          {(msg || err) && <p className={`note ${err ? 'warn-note' : ''}`}>{err || msg}</p>}
        </section>

        {token && myTeam && (
          <section className="league8-card">
            <div className="league8-tabs">
              {([['team', '队名与口令'], ...(draftOpen ? [['draft', '选球员'] as const] : []), ['tactics', '阵型战术'], ['league', '联赛']] as const).map(([k, label]) => (
                <button key={k} className={`btn ${tab === k ? 'primary' : 'ghost'}`} onClick={() => setTab(k)}>{label}</button>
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
                <h2>预算内自由签约</h2>
                <p className="note">剩余预算 {marketValue(remaining)} · 同一球员全联赛唯一归属。现役按 Transfermarkt 身价，传奇/英雄按公式身价。</p>
                <div className="league8-actions">
                  <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="搜索姓名或球队" />
                  <select value={posFilter} onChange={(e) => setPosFilter(e.target.value)}>
                    {['ALL', 'G', 'D', 'M', 'F'].map((p) => <option key={p} value={p}>{p === 'ALL' ? '全部位置' : p}</option>)}
                  </select>
                </div>
                <div className="league8-roster">
                  {filtered.map((p) => {
                    const price = market?.get(p.id)?.marketValueEur ?? 0;
                    const owner = owned.get(p.id);
                    const mine = owner === myTeam.id;
                    return <div key={p.id} className="league8-player">
                      <b>{p.name}</b>
                      <span>{p.pos} · {p.source === 'fc27-icon' || p.source === 'fc27-hero' ? (p.source === 'fc27-icon' ? '传奇' : '英雄') : p.team}</span>
                      <span>{marketValue(price)}</span>
                      {mine ? (
                        <button className="btn ghost" onClick={() => void act(() => api('/api/pick', { playerId: p.id, remove: true }), `已移除 ${p.name}`)}>移出</button>
                      ) : owner ? (
                        <span className="dim">已归属 {state?.teams.find((t) => t.id === owner)?.short}</span>
                      ) : (
                        <button className="btn primary" disabled={price > remaining} onClick={() => void act(() => api('/api/pick', { playerId: p.id }), `已签下 ${p.name}`)}>签下</button>
                      )}
                    </div>;
                  })}
                </div>
              </div>
            )}

            {tab === 'tactics' && (
              <div>
                <h2>阵型与战术</h2>
                <div className="league8-forms">
                  <label>持球阵型
                    <select value={myTeam.formation} onChange={(e) => void act(() => api('/api/tactics', { formation: e.target.value, formationOff: myTeam.formationOff, roles: myTeam.roles, tactics: myTeam.tactics }), '阵型已保存')}>
                      {FORMATION_NAMES.map((f) => <option key={f}>{f}</option>)}
                    </select>
                  </label>
                  <label>无球阵型
                    <select value={myTeam.formationOff} onChange={(e) => void act(() => api('/api/tactics', { formation: myTeam.formation, formationOff: e.target.value, roles: myTeam.roles, tactics: myTeam.tactics }), '阵型已保存')}>
                      <option value="">同持球</option>
                      {FORMATION_NAMES.map((f) => <option key={f}>{f}</option>)}
                    </select>
                  </label>
                </div>
                <p className="note">已签 {myTeam.picks.length} 人；首发/替补与战术参数编辑将在选人完成后接入保存。</p>
              </div>
            )}

            {tab === 'league' && (
              <div>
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
              </div>
            )}
          </section>
        )}

        <section className="league8-card">
          <h2>8 支球队</h2>
          {(state?.teams ?? []).map((t) => (
            <div key={t.id} className="league8-team">
              <span className="chip" style={{ background: t.color, color: textOn(t.color) }}>{t.short}</span>
              <b>{t.name}</b>
              <span>{t.ownerAccountId} · {t.formation}</span>
              <span>{t.picks.length} 人 · {marketValue(t.picks.reduce((s, p) => s + p.priceEur, 0))} / {marketValue(t.budgetEur)}</span>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
