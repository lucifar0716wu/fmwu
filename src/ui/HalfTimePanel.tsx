import { HALF_SEC } from '../engine/consts';
import { defaultTalkTone, TALK_GRACE_SEC, TALK_OPTIONS, talkLabel } from '../engine/talks';
import { useGame } from '../game/store';

/**
 * 半场训话悬浮卡：只浮在界面上，不阻断引擎 tick（中场仅数秒，宽限期也可补选）。
 */
export function HalfTimePanel() {
  useGame((g) => g.frame);
  const s = useGame((g) => g.match);
  const side = useGame((g) => g.controlledSide);
  const chooseTeamTalk = useGame((g) => g.chooseTeamTalk);

  if (!s || s.done) return null;
  const inHalf = s.phase === 'half' && s.half === 1;
  const elapsedSecond = s.clock - HALF_SEC;
  const inGrace = s.half === 2 && elapsedSecond >= 0 && elapsedSecond < TALK_GRACE_SEC;
  if (!inHalf && !inGrace) return null;

  const talk = s.teamTalks[side];
  const defTone = talkLabel(defaultTalkTone(s, side));

  return (
    <section className="mx-talk" aria-label="半场训话">
      <div className="mx-talk-head">
        <h2 className="mx-talk-title">{inGrace ? '半场训话 · 开场补选窗口' : '半场训话'}</h2>
        <span className="mx-talk-score">
          {s.teams[0].name} {s.stats[0].goals} - {s.stats[1].goals} {s.teams[1].name}
        </span>
      </div>
      <p className="mx-talk-sub">预计默认训话：「{defTone}」</p>
      <div className="mx-talk-grid">
        {TALK_OPTIONS.map((t) => {
          const selected = Boolean(talk?.chosen && talk.tone === t.tone);
          return (
            <button
              key={t.tone}
              type="button"
              className={`mx-talk-card ${selected ? 'on' : ''}`}
              onClick={() => chooseTeamTalk(t.tone)}
            >
              <strong>{t.label}</strong>
              <span>{t.desc}</span>
            </button>
          );
        })}
      </div>
      <p className="mx-talk-status">
        {talk?.chosen
          ? `已下达：${talkLabel(talk.tone)} — ${talk.summary}`
          : `未手动选择时，下半场开球将自动采用「${defTone}」；效果持续下半场前 10–15 分钟（按比赛时钟）`}
      </p>
    </section>
  );
}
