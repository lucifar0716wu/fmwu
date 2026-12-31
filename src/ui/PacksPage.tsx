import { useMemo, useState } from 'react';
import { useGame } from '../game/store';
import type { RadarProfile } from '../data/radar';
import {
  PACK_DEFS, PACK_TIERS, packAbility, type PackDef, type PackOption, type PackTypeId,
} from '../data/league8Packs';
import { toAttributes } from '../data/sofascore';
import { ATTR_KEYS } from './labels';
import { RadarPortrait } from './PlayerEvidence';
import { RadarPlayerDetail } from './RadarPlayerDetail';
import { PackFx } from './PackFx';

type Props = { onBack: () => void };

const GROUPS: Array<{ title: string; ids: PackTypeId[] }> = [
  { title: '普通包', ids: ['choice5', 'triple3', 'strong'] },
  { title: '联赛主题包', ids: ['epl', 'laliga', 'seriea', 'bundesliga', 'ligue1'] },
  { title: '传奇包', ids: ['icon'] },
  { title: '保证包', ids: ['epl185', 'epl200', 'laliga185', 'laliga200', 'seriea185', 'bundesliga185', 'ligue1_175', 'icon220', 'icon230', 'icon220three'] },
  { title: '其他', ids: ['single'] },
];

function tierOf(ability: number) {
  return PACK_TIERS.find((t) => ability >= t.min && ability <= t.max) ?? PACK_TIERS.at(-1)!;
}

function packCatalog(def: PackDef): string {
  const pool = def.league === 'ICON' ? '传奇英雄池'
    : def.league ? `${def.league} 联赛池`
    : def.id === 'single' ? '单卡' : '全卡池';
  const guarantee = def.guaranteeMinAbility ? ` · 至少 1 张 ${def.guaranteeMinAbility}+` : '';
  return `${pool} · ${def.take < def.size ? `${def.size} 选 ${def.take}` : `${def.size} 张全拿`}${guarantee}`;
}

export function PacksPage({ onBack }: Props) {
  const source = useGame((s) => s.source);
  const abilityOf = (p: RadarProfile) => ATTR_KEYS.reduce((sum, k) => sum + toAttributes(p)[k], 0);
  const all = useMemo(() => {
    if (!source) return [] as RadarProfile[];
    return [...source.all(), ...(source.legends?.all() ?? [])];
  }, [source]);
  const [reveal, setReveal] = useState<{ def: PackDef; options: PackOption[] } | null>(null);
  const [fx, setFx] = useState<'low' | 'high' | ''>('');
  const [selected, setSelected] = useState<PackTypeId>('choice5');
  const [detail, setDetail] = useState<RadarProfile | null>(null);

  const generate = (def: PackDef): PackOption[] => {
    const used = new Set<string>();
    const pool = all.filter((p) => !def.league || p.league === def.league);
    const options: PackOption[] = [];
    const add = (p: RadarProfile) => {
      const ability = abilityOf(p);
      options.push({ playerId: p.id, priceEur: 0, ability, tier: tierOf(ability).id });
      used.add(p.id);
    };
    if (def.guaranteeMinAbility > 0) {
      const guaranteed = pool.filter((p) => !used.has(p.id) && abilityOf(p) >= def.guaranteeMinAbility);
      if (guaranteed.length) add(guaranteed[Math.floor(Math.random() * guaranteed.length)]);
    }
    while (options.length < def.size) {
      let p: RadarProfile | undefined;
      if (def.id === 'single') {
        p = all[Math.floor(Math.random() * all.length)];
      } else {
        const tiers = PACK_TIERS.map((tier) => ({
          tier,
          players: pool.filter((q) => {
            if (used.has(q.id)) return false;
            const ability = abilityOf(q);
            return ability >= tier.min && ability <= tier.max;
          }),
        })).filter((x) => x.players.length > 0);
        if (!tiers.length) break;
        const total = tiers.reduce((sum, x) => sum + x.tier.weight, 0);
        let roll = Math.random() * total;
        let chosen = tiers[tiers.length - 1];
        for (const item of tiers) {
          roll -= item.tier.weight;
          if (roll <= 0) { chosen = item; break; }
        }
        p = chosen.players[Math.floor(Math.random() * chosen.players.length)];
      }
      if (!p) break;
      add(p);
    }
    return options;
  };

  const open = (def: PackDef) => {
    const options = generate(def);
    if (!options.length) return;
    setSelected(def.id);
    setReveal({ def, options });
    const high = options.some((o) => o.tier === 'S' || o.tier === 'A');
    setFx(high ? 'high' : 'low');
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(high ? [60, 40, 100, 40, 160] : [30, 25, 60]);
      }
    } catch { /* ignore */ }
    window.setTimeout(() => setFx(''), high ? 1700 : 1050);
  };

  return (
    <div className="app packs-home">
      <header className="setup-head">
        <div className="setup-head-row">
          <h1>卡包展示</h1>
          <button type="button" className="btn ghost" onClick={onBack}>返回比赛</button>
        </div>
        <p className="note">这里只做展示和试开，不会消耗联赛卡包，也不会改变任何球队阵容。每个联赛/保证包都可以选。</p>
      </header>
      <main className="packs-home-main">
        {GROUPS.map((group) => (
          <section key={group.title} className="packs-home-group">
            <h2>{group.title}</h2>
            <div className="packs-home-grid">
              {group.ids.map((id) => {
                const def = PACK_DEFS[id];
                return (
                  <button
                    type="button"
                    key={id}
                    className={`packs-home-type ${selected === id ? 'on' : ''}`}
                    onClick={() => open(def)}
                  >
                    <b>{def.name}</b>
                    <span>{packCatalog(def)}</span>
                    <em>试开</em>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </main>

      {reveal && (
        <div className="pack-overlay" role="dialog" aria-modal="true" aria-label="试开卡包">
          <div className={`pack-reveal-modal ${fx ? `pack-shake pack-${fx}` : ''}`}>
            {fx && <PackFx high={fx === 'high'} />}
            <div className="pack-reveal-head">
              <span>试开</span>
              <b>{reveal.def.name}</b>
              <button type="button" className="btn ghost" onClick={() => setReveal(null)}>关闭</button>
            </div>
            <p className="note">{packCatalog(reveal.def)}。展示用，不会写入联赛。</p>
            <div className="pack-reveal-grid">
              {reveal.options.map((option, i) => {
                const p = all.find((x) => x.id === option.playerId);
                const tierColor: Record<string, string> = {
                  S: 'pack-tier-s', A: 'pack-tier-a', B: 'pack-tier-b', C: 'pack-tier-c', D: 'pack-tier-d', E: 'pack-tier-e',
                };
                return (
                  <div key={option.playerId} className={`pack-reveal-card ${tierColor[option.tier] || ''}`}
                    style={{ animationDelay: `${i * 90}ms` }}>
                    <span className="pack-reveal-tier">{option.tier}</span>
                    {p && (
                      <button type="button" className="pack-zoom" onClick={() => setDetail(p)}
                        aria-label={`查看 ${p.name} 的详细数据`} title="查看详细数据">🔍</button>
                    )}
                    {p ? <RadarPortrait player={p} /> : <span className="player-portrait placeholder">{option.playerId.slice(0, 1)}</span>}
                    <strong>{p?.name ?? option.playerId}</strong>
                    <small>{p?.pos ?? '—'} · 能力 {option.ability}</small>
                    <small className="dim">{p?.team ?? ''}</small>
                  </div>
                );
              })}
            </div>
            <div className="pack-reveal-foot">
              <button type="button" className="btn primary" onClick={() => setReveal(null)}>看完</button>
            </div>
          </div>
        </div>
      )}

      {detail && <RadarPlayerDetail player={detail} onClose={() => setDetail(null)} />}
    </div>
  );
}
