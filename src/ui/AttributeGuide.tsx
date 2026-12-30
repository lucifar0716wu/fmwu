import { useEffect } from 'react';
import { useGame } from '../game/store';
import { ATTR_LABEL } from './labels';
import { GUIDE } from './attributeGuideData';

/** 独立的全屏属性说明页。 */
export function AttributeGuide() {
  const closeGuide = useGame((g) => g.closeGuide);
  const guideResumeSpeed = useGame((g) => g.guideResumeSpeed);

  useEffect(() => {
    const on = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      closeGuide();
    };
    window.addEventListener('keydown', on, true);
    return () => window.removeEventListener('keydown', on, true);
  }, [closeGuide]);

  return (
    <div className="guide-page" role="dialog" aria-modal="true" aria-label="16项属性说明">
      <div className="guide-shell">
        <header className="guide-head">
          <div>
            <h1>16 项属性说明</h1>
            <p className="note">
              每项属性都是 1–20 分制，10 为中等。属性越高，对应动作的成功率、频率或质量越好；但最终结果还会同时受对手属性、位置角色、职责、体能和随机判定影响。
            </p>
            {guideResumeSpeed !== null && (
              <p className="guide-paused">比赛已暂停；关闭本页后会恢复到原来的播放速度。</p>
            )}
          </div>
          <button className="btn" onClick={closeGuide}>
            返回
          </button>
        </header>

        <section className="guide-intro">
          <strong>先分清两套数值</strong>
          <p>
            这里的 16 项是比赛引擎实际读取的属性（1–20），由外部球员资料换算而来。球员页的“综合评分”是这 16 项按位置加权后折算的五星参考值，仅用于快速比较，不参与比赛计算。
          </p>
          <p>
            属性不会单独决定一次动作：例如抢断由防守、盘带、预判等共同参与，射门由位置、压力、射门、镇定和门将属性共同参与。
          </p>
        </section>

        {GUIDE.map((group) => (
          <section className="guide-group" key={group.title}>
            <div className="guide-group-head">
              <h2>{group.title}</h2>
              <span>{group.note}</span>
            </div>
            <div className="guide-grid">
              {group.attrs.map((a) => (
                <article className="guide-attr" key={a.key}>
                  <div className="guide-attr-head">
                    <h3>{ATTR_LABEL[a.key]}</h3>
                    <code>{a.key}</code>
                  </div>
                  <p>{a.effect}</p>
                </article>
              ))}
            </div>
          </section>
        ))}

        <section className="guide-notes">
          <h2>补充说明</h2>
          <ul>
            <li>属性影响的是概率和倾向，不是“数值高就一定成功”；双方对应属性的差值也很重要。</li>
            <li>部分习惯/特质（如盘带、远射、后插上、支点等）由多项属性组合生成，会进一步改变具体行为。</li>
            <li>位置角色、职责、战术、负责区域、体能、伤病和对手都会改变属性在比赛里的实际表现。</li>
            <li>门将属性只用于门将扑救；门将的传球、出击（速度、预判）仍按其他对应属性计算。</li>
            <li>本页解释的是当前引擎版本的实际生效逻辑；后续引擎调整时，说明也会同步更新。</li>
          </ul>
        </section>
      </div>
    </div>
  );
}
