import { useMemo, useState } from 'react';
import type { RadarProfile } from '../data/radar';
import { marketValue } from '../data/market';
import { PACK_DEFS, type PackTypeId } from '../data/league8Packs';

type PackOption = { playerId: string; priceEur: number; ability: number; tier: string };
type PendingPack = {
  id: number; packType: string; options: PackOption[];
  sourceFixtureId: number | null; sourceResult: string | null;
};
type PackTeam = {
  id: string; name: string;
  picks: Array<{ playerId: string; priceEur: number }>;
  cards?: Array<{ playerId: string; priceEur: number; source: string; acquiredAt: string }>;
  packs?: PendingPack[];
};
type Api = (path: string, body?: unknown) => Promise<any>;

type Props = {
  team: PackTeam;
  byId: Map<string, RadarProfile>;
  abilityOf: (p: RadarProfile) => number;
  api: Api;
};

const RESULT_LABEL: Record<string, string> = { win: '胜', draw: '平', loss: '负' };

function PlayerCard({ option, byId, onPick, index, disabled }: {
  option: PackOption; byId: Map<string, RadarProfile>;
  onPick?: () => void; index: number; disabled?: boolean;
}) {
  const player = byId.get(option.playerId);
  const tierColor: Record<string, string> = {
    S: 'pack-tier-s', A: 'pack-tier-a', B: 'pack-tier-b', C: 'pack-tier-c', D: 'pack-tier-d', E: 'pack-tier-e',
  };
  return (
    <div className={`pack-reveal-card ${tierColor[option.tier] || ''}`} style={{ animationDelay: `${index * 90}ms` }}>
      <span className="pack-reveal-tier">{option.tier}</span>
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
  const cards = team.cards ?? [];
  const activeIds = useMemo(() => new Set(team.picks.map((p) => p.playerId)), [team.picks]);
  const activePlayers = useMemo(() => team.picks
    .map((p) => byId.get(p.playerId))
    .filter((p): p is RadarProfile => !!p), [team.picks, byId]);
  const reserveCards = useMemo(() => cards
    .filter((c) => !activeIds.has(c.playerId))
    .sort((a, b) => {
      const pa = byId.get(a.playerId), pb = byId.get(b.playerId);
      return (pb ? abilityOf(pb) : 0) - (pa ? abilityOf(pa) : 0);
    }), [cards, activeIds, byId, abilityOf]);
  const [reveal, setReveal] = useState<PendingPack | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [replaceTarget, setReplaceTarget] = useState<Record<string, string>>({});
  const reserveLimit = 12;

  const openPack = async (pack: PendingPack, pickIndex?: number) => {
    if (busy) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      const r = await api('/api/packs/open', { packId: pack.id, pickIndex });
      if (r?.error) throw Error(String(r.error));
      setReveal(null);
      setMsg(pickIndex === undefined ? '已领取卡包' : '已选择球员并放入卡片库');
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const activate = async (playerId: string) => {
    if (busy) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      const replacePlayerId = activeIds.size >= 18 ? replaceTarget[playerId] : undefined;
      if (activeIds.size >= 18 && !replacePlayerId) throw Error('请选择要替换的在场球员');
      const r = await api('/api/cards/activate', { playerId, replacePlayerId });
      if (r?.error) throw Error(String(r.error));
      setMsg('已上场；可在“阵型战术”里调整首发和角色');
      setReplaceTarget((prev) => ({ ...prev, [playerId]: '' }));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const discard = async (playerId: string) => {
    if (busy) return;
    if (!window.confirm('确定丢弃这张卡？丢弃后不可恢复。')) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      const r = await api('/api/cards/discard', { playerId });
      if (r?.error) throw Error(String(r.error));
      setMsg('已丢弃');
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="league8-packs">
      <h2>卡包与卡片库</h2>
      <p className="note">
        每场：胜 1 个五选一 + 1 个三连包；平 1 个五选一；负 1 个三连包。卡包里的球员只会从“其他队没有、也不在任何待开卡包里”的球员中产生；高能力档概率更低。
      </p>
      {(msg || err) && <p className={`note ${err ? 'warn-note' : ''}`}>{err || msg}</p>}

      <h3 className="sec">待开卡包（{packs.length}）</h3>
      {!packs.length && <p className="note">暂时没有待开卡包。联赛每场结束后会发到这里。</p>}
      {packs.map((pack) => {
        const def = PACK_DEFS[pack.packType as PackTypeId];
        return (
          <div key={pack.id} className="pack-row">
            <div>
              <b>{def?.name ?? pack.packType}</b>
              <span className="note">
                {' '}· {RESULT_LABEL[pack.sourceResult || ''] || pack.sourceResult || '奖励'} · 候选 {pack.options.length} 张
                {def?.take && def.take < pack.options.length ? ' · 选 1 张' : ' · 全部拿走'}
              </span>
            </div>
            <button type="button" className="btn primary" disabled={busy} onClick={() => setReveal(pack)}>
              开包
            </button>
          </div>
        );
      })}

      <h3 className="sec">卡片库</h3>
      <p className="note">
        当前阵容 {team.picks.length}/18 人，仓库 {reserveCards.length}/{reserveLimit} 人。开出的球员先进入仓库；要用就替换一名在上场阵容里的球员，再去“阵型战术”调整首发。
      </p>
      {!reserveCards.length && <p className="note">仓库里还没有多余的卡。开卡包后可以在这里替换上场。</p>}
      {reserveCards.map((card) => {
        const p = byId.get(card.playerId);
        return (
          <div key={card.playerId} className="pack-card-row">
            <div className="pack-card-info">
              <b>{p?.name ?? card.playerId}</b>
              <span className="note"> {p?.pos ?? ''} · 能力 {p ? abilityOf(p) : '—'} · {marketValue(card.priceEur)}</span>
            </div>
            <div className="pack-card-actions">
              {activeIds.size >= 18 && (
                <select
                  value={replaceTarget[card.playerId] || ''}
                  onChange={(e) => setReplaceTarget((prev) => ({ ...prev, [card.playerId]: e.target.value }))}
                >
                  <option value="">替换谁？</option>
                  {activePlayers.map((ap) => (
                    <option key={ap.id} value={ap.id}>{ap.name}</option>
                  ))}
                </select>
              )}
              <button type="button" className="btn primary" disabled={busy} onClick={() => void activate(card.playerId)}>
                {activeIds.size >= 18 ? '替换上场' : '上场'}
              </button>
              <button type="button" className="btn ghost" disabled={busy} onClick={() => void discard(card.playerId)}>
                丢弃
              </button>
            </div>
          </div>
        );
      })}

      {reveal && (
        <div className="pack-overlay" role="dialog" aria-modal="true" aria-label="开卡包">
          <div className="pack-reveal-modal">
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
                  onPick={(PACK_DEFS[reveal.packType as PackTypeId]?.take ?? 1) < reveal.options.length
                    ? () => void openPack(reveal, i)
                    : undefined}
                />
              ))}
            </div>
            {(PACK_DEFS[reveal.packType as PackTypeId]?.take ?? 1) >= reveal.options.length && (
              <div className="pack-reveal-foot">
                <button type="button" className="btn primary" disabled={busy} onClick={() => void openPack(reveal)}>
                  全部领取
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
