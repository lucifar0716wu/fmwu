import { useMemo, useState } from 'react';
import { useGame } from '../game/store';
import { FORMATION_NAMES } from '../engine/engine';
import { hashPasscode } from '../data/league8';
import { marketValue } from '../data/market';
import { textOn } from './kit';

/** 8 队联赛：8 账号本地登录 + 各自编辑阵型/无球阵型/首发/战术 + 导入导出。 */
export function League8Page({ onBack }: { onBack: () => void }) {
  const league8 = useGame((g) => g.league8);
  const account = useGame((g) => g.league8Account);
  const msg = useGame((g) => g.league8Msg);
  const market = useGame((g) => g.market);
  const source = useGame((g) => g.source);
  const login = useGame((g) => g.league8Login);
  const logout = useGame((g) => g.league8Logout);
  const saveTeam = useGame((g) => g.league8SaveTeam);
  const importState = useGame((g) => g.league8Import);
  const exportState = useGame((g) => g.league8Export);
  const [accId, setAccId] = useState('A1');
  const [pass, setPass] = useState('');
  const [msgLocal, setMsgLocal] = useState('');
  const [importText, setImportText] = useState('');
  const [showImport, setShowImport] = useState(false);

  const myTeam = useMemo(() => league8?.teams.find((t) => t.ownerAccountId === account?.id) ?? null, [league8, account]);
  const players = useMemo(() => {
    if (!source) return [];
    return [...source.all(), ...(source.legends?.all() ?? [])];
  }, [source]);
  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);

  const totalValue = (ids: string[]) => ids.reduce((s, id) => s + (market?.get(id)?.marketValueEur ?? 0), 0);

  return (
    <div className="app setup">
      <header className="setup-head">
        <div className="setup-head-row">
          <h1>8 队联赛 · 账号与建队</h1>
          <button className="btn ghost" onClick={onBack}>返回比赛日</button>
        </div>
        <p>8 个账号各自对应 1 支球队。登录后可以编辑本队阵型、无球阵型、首发/替补与战术参数；选人规则待确认，当前仅管理已选入的球员。</p>
      </header>

      <div className="league8-grid">
        <section className="league8-card">
          <h2>账号登录</h2>
          {account ? (
            <div>
              <p>当前账号：<b>{account.name}</b> · 球队：<b>{myTeam?.name}</b></p>
              <p>已选入 {myTeam?.playerIds.length ?? 0} 人 · 名单身价 {marketValue(totalValue(myTeam?.playerIds ?? []))} · 预算 {marketValue(myTeam?.budgetEur)}</p>
              <button className="btn ghost" onClick={logout}>退出登录</button>
            </div>
          ) : (
            <div className="league8-login">
              <label>账号
                <select value={accId} onChange={(e) => setAccId(e.target.value)}>
                  {(league8?.accounts ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}（{a.teamId}）</option>)}
                </select>
              </label>
              <label>口令
                <input type="password" value={pass} onChange={(e) => setPass(e.target.value)} placeholder="输入该账号口令" />
              </label>
              <button className="btn primary" onClick={async () => {
                const ok = await login(accId, pass);
                setMsgLocal(ok ? '' : '口令错误');
                if (ok) setPass('');
              }}>登录</button>
              {(msgLocal || msg) && <p className="note warn-note">{msgLocal || msg}</p>}
            </div>
          )}
        </section>

        <section className="league8-card">
          <h2>联赛球队</h2>
          <div className="league8-teams">
            {(league8?.teams ?? []).map((t) => (
              <div key={t.id} className="league8-team">
                <span className="chip" style={{ background: t.color, color: textOn(t.color) }}>{t.short}</span>
                <b>{t.name}</b>
                <span>{t.ownerAccountId} · {t.formation}{t.formationOff ? `/${t.formationOff}` : ''}</span>
                <span>{t.playerIds.length} 人 · {marketValue(totalValue(t.playerIds))}</span>
              </div>
            ))}
          </div>
        </section>

        {myTeam && (
          <section className="league8-card">
            <h2>本队设置：{myTeam.name}</h2>
            <div className="league8-forms">
              <label>持球阵型
                <select value={myTeam.formation} onChange={(e) => saveTeam(myTeam.id, e.target.value, myTeam.formationOff, myTeam.playerIds, myTeam.roles)}>
                  {FORMATION_NAMES.map((f) => <option key={f} value={f}>{f}</option>)}
                </select>
              </label>
              <label>无球阵型
                <select value={myTeam.formationOff} onChange={(e) => saveTeam(myTeam.id, myTeam.formation, e.target.value, myTeam.playerIds, myTeam.roles)}>
                  <option value="">同持球</option>
                  {FORMATION_NAMES.map((f) => <option key={f} value={f}>{f}</option>)}
                </select>
              </label>
            </div>
            <p className="note">首发 11 人 + 替补 7 人的拖拽/点选编辑与战术参数面板正在接入；选人规则确认后开放名单选人。</p>
            <h3>当前名单（{myTeam.playerIds.length}）</h3>
            <div className="league8-roster">
              {myTeam.playerIds.length === 0 ? <p className="note">尚未选人</p> : myTeam.playerIds.map((id) => {
                const p = byId.get(id);
                return <div key={id} className="league8-player">
                  <b>{p?.name ?? id}</b>
                  <span>{p?.pos ?? '—'}</span>
                  <span>{marketValue(market?.get(id)?.marketValueEur)}</span>
                </div>;
              })}
            </div>
          </section>
        )}

        <section className="league8-card">
          <h2>赛程与积分榜</h2>
          <p>双循环 14 轮 · 共 {league8?.fixtures.length ?? 0} 场（每轮 4 场）</p>
          <div className="league8-standings">
            {(league8?.standings ?? []).map((s) => {
              const t = league8?.teams.find((x) => x.id === s.teamId);
              return <div key={s.teamId} className="league8-player">
                <b>{t?.short} {t?.name}</b>
                <span>{s.played} 场 {s.won}胜{s.drawn}平{s.lost}负</span>
                <span>进{s.goalsFor}/失{s.goalsAgainst} · {s.points} 分</span>
              </div>;
            })}
          </div>
        </section>

        <section className="league8-card">
          <h2>本地导入 / 导出</h2>
          <div className="league8-actions">
            <button className="btn ghost" onClick={() => {
              const blob = new Blob([exportState()], { type: 'application/json' });
              const a = document.createElement('a');
              a.href = URL.createObjectURL(blob);
              a.download = 'league8.json';
              a.click();
              URL.revokeObjectURL(a.href);
            }}>导出 league8.json</button>
            <button className="btn ghost" onClick={() => setShowImport((v) => !v)}>导入状态</button>
          </div>
          {showImport && <div className="league8-import">
            <textarea value={importText} onChange={(e) => setImportText(e.target.value)} placeholder="粘贴 league8.json 内容" />
            <button className="btn primary" onClick={() => {
              if (!importState(importText)) setMsgLocal('导入失败：格式不正确');
              else { setMsgLocal(''); setImportText(''); setShowImport(false); }
            }}>确认导入</button>
          </div>}
          <p className="note">口令仅以 SHA-256 哈希保存在 league8.json 中；原始口令卡不随仓库发布。</p>
        </section>
      </div>
    </div>
  );
}
