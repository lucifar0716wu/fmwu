import { useMemo, useState } from 'react';
import type { RadarProfile } from '../data/radar';
import { marketValue } from '../data/market';
import { PACK_DEFS, type PackTypeId } from '../data/league8Packs';
import { RadarPortrait } from './PlayerEvidence';
import { RadarPlayerDetail } from './RadarPlayerDetail';
import { PackFx } from './PackFx';

type PackOption = { playerId: string; priceEur: number; ability: number; tier: string };
type PendingPack = {
  id: number; packType: string; options: PackOption[];
  sourceFixtureId: number | null; sourceResult: string | null;
};
type OpenedPack = PendingPack & { openedAt: string | null; pickIndex: number | null };
type PackTeam = {
  id: string; name: string;
  picks: Array<{ playerId: string; priceEur: number }>;
  packs?: PendingPack[];
  openedPacks?: OpenedPack[];
};
type Api = (path: string, body?: unknown) => Promise<any>;

type Props = {
  team: PackTeam;
  byId: Map<string, RadarProfile>;
  abilityOf: (p: RadarProfile) => number;
  api: Api;
};

const RESULT_LABEL: Record<string, string> = { win: '胜', draw: '平', loss: '负', launch: '启动', season: '赛季', reserve: '待处理', admin: '奖励', standings: '积分榜发放' };
const MAX_SQUAD = 18;

function PlayerCard({ option, byId, onPick, onInspect, index, disabled }: {
  option: PackOption; byId: Map<string, RadarProfile>;
  onPick?: () => void; onInspect?: () => void; index: number; disabled?: boolean;
}) {
  const player = byId.get(option.playerId);
  const tierColor: Record<string, string> = {
    S: 'pack-tier-s', A: 'pack-tier-a', B: 'pack-tier-b', C: 'pack-tier-c', D: 'pack-tier-d', E: 'pack-tier-e',
  };
  return (
    <div className={`pack-reveal-card ${tierColor[option.tier] || ''}`} style={{ animationDelay: `${index * 90}ms` }}>
      <span className="pack-reveal-tier">{option.tier}</span>
      {player && onInspect && (
        <button type="button" className="pack-zoom" onClick={onInspect} aria-label={`查看 ${player.name} 的详细数据`} title="查看详细数据">🔍</button>
      )}
      {player ? <RadarPortrait player={player} /> : <span className="player-portrait placeholder">{option.playerId.slice(0, 1)}</span>}
      <strong>{player?.name ?? option.playerId}</strong>
      <small>{player?.pos ?? '—'} · 能力 {option.ability}</small>
      <small className="dim">{marketValue(option.priceEur)}</small>
      {onPick && (
        <button type="button" className="btn primary pack-reveal-pick" disabled={disabled} onClick={onPick}>
          选择这张
        </button>
      )}
    </div>
  );
}

export function League8Packs({ team, byId, abilityOf, api }: Props) {
  const packs = team.packs ?? [];
  const openedPacks = team.openedPacks ?? [];
  const activePlayers = useMemo(() => team.picks
    .map((p) => byId.get(p.playerId))
    .filter((p): p is RadarProfile => !!p)
    .sort((a, b) => abilityOf(b) - abilityOf(a)), [team.picks, byId, abilityOf]);
  const [reveal, setReveal] = useState<PendingPack | null>(null);
  const [fx, setFx] = useState<'low' | 'high' | ''>('');
  const [claim, setClaim] = useState<{
    pack: PendingPack; pickIndex?: number; cards: PackOption[];
    needed: number; selected: string[];
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState<RadarProfile | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const submitOpen = async (pack: PendingPack, pickIndex: number | undefined, replacePlayerIds: string[], takeNone = false) => {
    if (busy) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      const r = await api('/api/packs/open', { packId: pack.id, pickIndex, replacePlayerIds, takeNone });
      if (r?.error) throw Error(String(r.error));
      setReveal(null);
      setClaim(null);
      setMsg(takeNone
        ? '已放弃这个卡包（没有加入任何球员）'
        : replacePlayerIds.length
          ? `已开包；解雇 ${replacePlayerIds.length} 人，新球员已加入阵容`
          : '已开包；新球员已加入阵容');
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const skipPack = (pack: PendingPack) => {
    if (!window.confirm('不要这个卡包里的任何球员？卡包会直接结束，不加入、不解雇。')) return;
    void submitOpen(pack, undefined, [], true);
  };

  const chooseCards = (pack: PendingPack, cards: PackOption[], pickIndex?: number) => {
    const needed = Math.max(0, activePlayers.length + cards.length - MAX_SQUAD);
    if (needed === 0) {
      void submitOpen(pack, pickIndex, []);
      return;
    }
    setClaim({ pack, pickIndex, cards, needed, selected: [] });
  };

  const openReveal = (pack: PendingPack) => {
    const high = pack.options.some((o) => o.tier === 'S' || o.tier === 'A');
    setReveal(pack);
    setFx(high ? 'high' : 'low');
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(high ? [60, 40, 100, 40, 160] : [30, 25, 60]);
      }
    } catch { /* 不支持震动时忽略 */ }
    window.setTimeout(() => setFx(''), high ? 1700 : 1050);
  };

  const toggleRelease = (playerId: string) => {
    setClaim((prev) => {
      if (!prev) return prev;
      if (prev.selected.includes(playerId)) {
        return { ...prev, selected: prev.selected.filter((id) => id !== playerId) };
      }
      if (prev.selected.length >= prev.needed) return prev;
      return { ...prev, selected: [...prev.selected, playerId] };
    });
  };

  return (
    <div className="league8-packs">
      <h2>卡包</h2>
      <p className="note">
        每场：胜 1 个当轮主题包 + 1 个三连包；平 1 个当轮主题包；负 1 个三连包。卡包内容在发放时就锁定，且会排除所有已选、待开卡包候选和赛季保留牌，所以不会重复。
      </p>
      <p className="note">
        当前阵容 <b>{activePlayers.length}/18</b>。开包时如果满 18 人，必须由你自己选择解雇谁；系统不会自动推荐或自动解雇。三连包一次加入 3 人，满员时需要选择解雇 3 人。
      </p>
      {(msg || err) && <p className={`note ${err ? 'warn-note' : ''}`}>{err || msg}</p>}

      <h3 className="sec">待开卡包（{packs.length}）</h3>
      {!packs.length && <p className="note">暂时没有待开卡包。联赛每场结束后会发到这里，赛季初的启动包和赛季保证包也会出现在这里。</p>}
      {packs.map((pack) => {
        const def = PACK_DEFS[pack.packType as PackTypeId];
        return (
          <div key={pack.id} className="pack-row">
            <div>
              <b>{def?.name ?? pack.packType}</b>
              <span className="note">
                {' '}· {RESULT_LABEL[pack.sourceResult || ''] || pack.sourceResult || '奖励'} · 候选 {pack.options.length} 张
                {def?.take && def.take < pack.options.length ? ' · 选 1 张' : def?.take === 1 ? ' · 领取 1 张' : ' · 全部拿走'}
              </span>
            </div>
            <button type="button" className="btn primary" disabled={busy} onClick={() => openReveal(pack)}>
              开包
            </button>
          </div>
        );
      })}

      <h3 className="sec">已开卡包（{openedPacks.length}）</h3>
      {!openedPacks.length && <p className="note">还没有开过的卡包。开包后会在这里留下已开记录和拿到的球员。</p>}
      {openedPacks.map((pack) => {
        const def = PACK_DEFS[pack.packType as PackTypeId];
        const taken = pack.pickIndex === -1
          ? []
          : def && def.take < pack.options.length
            ? (pack.pickIndex != null && pack.options[pack.pickIndex] ? [pack.options[pack.pickIndex]] : [])
            : pack.options;
        return (
          <div key={pack.id} className="pack-opened-row">
            <div className="pack-opened-head">
              <b>{def?.name ?? pack.packType}</b>
              <span className="note">
                {' '}· 已开 · {RESULT_LABEL[pack.sourceResult || ''] || pack.sourceResult || '奖励'}
                {pack.openedAt ? ` · ${new Date(pack.openedAt).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}` : ''}
              </span>
            </div>
            <div className="pack-opened-taken">
              {!taken.length && <span className="note">未选任何球员</span>}
              {taken.map((option) => {
                const p = byId.get(option.playerId);
                return (
                  <span key={option.playerId} className="pack-opened-player">
                    {p ? <RadarPortrait player={p} /> : null}
                    <span>{p?.name ?? option.playerId}<small>能力 {option.ability}</small></span>
                  </span>
                );
              })}
            </div>
          </div>
        );
      })}

      {reveal && (
        <div className="pack-overlay" role="dialog" aria-modal="true" aria-label="开卡包">
          <div className={`pack-reveal-modal ${fx ? `pack-shake pack-${fx}` : ''}`}>
            {fx && <PackFx high={fx === 'high'} />}
            <div className="pack-reveal-head">
              <span>开包</span>
              <b>{PACK_DEFS[reveal.packType as PackTypeId]?.name ?? reveal.packType}</b>
              <button type="button" className="btn ghost" onClick={() => setReveal(null)} disabled={busy}>关闭</button>
            </div>
            <div className="pack-reveal-grid">
              {reveal.options.map((option, i) => (
                <PlayerCard
                  key={option.playerId}
                  option={option}
                  index={i}
                  byId={byId}
                  disabled={busy}
                  onInspect={byId.get(option.playerId) ? () => setDetail(byId.get(option.playerId)!) : undefined}
                  onPick={(PACK_DEFS[reveal.packType as PackTypeId]?.take ?? 1) < reveal.options.length
                    ? () => chooseCards(reveal, [option], i)
                    : undefined}
                />
              ))}
            </div>
            <div className="pack-reveal-foot">
              {(PACK_DEFS[reveal.packType as PackTypeId]?.take ?? 1) >= reveal.options.length && (
                <button type="button" className="btn primary" disabled={busy}
                  onClick={() => chooseCards(reveal, reveal.options, undefined)}>
                  全部领取
                </button>
              )}
              <button type="button" className="btn ghost" disabled={busy} onClick={() => skipPack(reveal)}>
                全部不要
              </button>
            </div>
          </div>
        </div>
      )}

      {claim && (
        <div className="pack-overlay pack-release-overlay" role="dialog" aria-modal="true" aria-label="选择解雇球员">
          <div className="pack-reveal-modal pack-release-modal">
            <div className="pack-reveal-head">
              <span>解雇球员</span>
              <b>需要解雇 {claim.needed} 人（已选 {claim.selected.length}/{claim.needed}）</b>
              <button type="button" className="btn ghost" disabled={busy} onClick={() => setClaim(null)}>返回</button>
            </div>
            <p className="note">开包会加入 {claim.cards.length} 名球员，当前阵容 {activePlayers.length} 人，必须手动选择 {claim.needed} 人解雇，才能保持 18 人上限。</p>
            <div className="pack-release-list">
              {activePlayers.map((p) => {
                const checked = claim.selected.includes(p.id);
                return (
                  <label key={p.id} className={`pack-release-row ${checked ? 'on' : ''}`}>
                    <input type="checkbox" checked={checked} disabled={busy} onChange={() => toggleRelease(p.id)} />
                    <span className="pack-release-name">{p.name}</span>
                    <span className="pack-release-meta">{p.pos} · 能力 {abilityOf(p)}</span>
                  </label>
                );
              })}
            </div>
            <div className="pack-reveal-foot">
              <button type="button" className="btn primary" disabled={busy || claim.selected.length !== claim.needed}
                onClick={() => void submitOpen(claim.pack, claim.pickIndex, claim.selected)}>
                确认解雇并开包
              </button>
            </div>
          </div>
        </div>
      )}

      {detail && <RadarPlayerDetail player={detail} onClose={() => setDetail(null)} />}
    </div>
  );
}
