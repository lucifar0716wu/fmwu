import { useEffect, useState } from 'react';
import { useGame, type Tab } from './game/store';
import { AttributeGuide } from './ui/AttributeGuide';
import { FullTime } from './ui/FullTime';
import { GoalFx } from './ui/GoalFx';
import { HalfTimePanel } from './ui/HalfTimePanel';
import { GoalReplay } from './ui/GoalReplay';
import { MatchPanel, PlayersPanel, StatsPanel, TacticsPanel } from './ui/Panels';
import { PitchCanvas } from './ui/PitchCanvas';
import { PlayerDetail } from './ui/PlayerDetail';
import { Scoreboard } from './ui/Scoreboard';
import { SetupPage } from './ui/SetupPage';
import { League8Page } from './ui/League8Page';
import { PacksPage } from './ui/PacksPage';
import { CareerPage } from './ui/CareerPage';

const TABS: { key: Tab; label: string }[] = [
  { key: 'match', label: '比赛' },
  { key: 'stats', label: '数据' },
  { key: 'players', label: '球员' },
  { key: 'tactics', label: '战术' },
];

function MatchPage() {
  const tab = useGame((s) => s.tab);
  const setTab = useGame((s) => s.setTab);
  const officialMode = useGame((s) => s.officialMode);
  const warnings = useGame((s) => s.warnings);
  const visibleTabs = officialMode === 'replay' ? TABS.filter((t) => t.key === 'match' || t.key === 'stats') : TABS;

  return (
    <div className="app">
      <Scoreboard />
      {warnings.length > 0 && (
        <details className="warn">
          <summary>阵容提示（{warnings.length} 条）</summary>
          <ul>
            {warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </details>
      )}
      <main className="layout">
        <section className="stage">
          <PitchCanvas />
          <GoalFx />
        </section>
        <aside className="side">
          <nav className="tabs">
            {visibleTabs.map((t) => (
              <button key={t.key} className={`tab ${tab === t.key ? 'on' : ''}`} onClick={() => setTab(t.key)}>
                {t.label}
              </button>
            ))}
          </nav>
          <div className="panel">
            {tab === 'match' && <MatchPanel />}
            {tab === 'stats' && <StatsPanel />}
            {tab === 'players' && <PlayersPanel />}
            {tab === 'tactics' && <TacticsPanel />}
          </div>
        </aside>
      </main>
      <PlayerDetail />
      <GoalReplay />
      <FullTime />
      <HalfTimePanel />
    </div>
  );
}

export default function App() {
  const match = useGame((s) => s.match);
  const guideOpen = useGame((s) => s.guideOpen);
  const load = useGame((s) => s.load);
  const [league8View, setLeague8View] = useState(false);
  const [packsView, setPacksView] = useState(false);
  const [careerView, setCareerView] = useState(false);

  useEffect(() => {
    void load();
  }, [load]);

  if (!match && packsView) return <PacksPage onBack={() => setPacksView(false)} />;
  if (!match && league8View) return <League8Page onBack={() => setLeague8View(false)} />;
  if (!match && careerView) return <CareerPage onBack={() => setCareerView(false)} />;
  return (
    <>
      {match ? <MatchPage /> : <SetupPage onLeague8={() => setLeague8View(true)} onPacks={() => setPacksView(true)} onCareer={() => setCareerView(true)} />}
      {guideOpen && <AttributeGuide />}
    </>
  );
}
