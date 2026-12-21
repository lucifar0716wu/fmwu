import { useEffect } from 'react';
import type { Attributes } from '../engine/types';
import { useGame } from '../game/store';
import { ATTR_LABEL } from './labels';

interface GuideAttr {
  key: keyof Attributes;
  effect: string;
}

interface GuideGroup {
  title: string;
  note: string;
  attrs: GuideAttr[];
}

const GUIDE: GuideGroup[] = [
  {
    title: '身体与跑动',
    note: '决定球员能跑多快、能撑多久，以及空中对抗里的身体条件。',
    attrs: [
      {
        key: 'pace',
        effect:
          '决定所有跑动的最高速度：冲刺、回追、前插、带球推进，以及门将出击的覆盖范围。无球前插的频率由“无球跑动/积极性”决定，不是速度。',
      },
      {
        key: 'stamina',
        effect: '体能越高，比赛中体力消耗越慢；后半段更能保持速度、传球准确度和防守质量。',
      },
      {
        key: 'strength',
        effect:
          '主要作用于争顶和禁区：影响角球/传中时双方进禁区人员的排序、空中对抗的力量差，以及任意球人墙选人。当前引擎的普通地面抢断不直接看力量。',
      },
      {
        key: 'workRate',
        effect: '提高无球跑动意愿，并在逼抢、补防时略微提高移动速度；跑动更多也会让体力消耗略快。',
      },
    ],
  },
  {
    title: '传控与进攻',
    note: '决定拿球、出球、带球和射门时的动作质量。',
    attrs: [
      {
        key: 'passing',
        effect: '提高传球成功率（出球者和接球者的传球都参与计算）；也影响接球对抗，以及角球/任意球的主罚优先度。',
      },
      {
        key: 'firstTouch',
        effect: '降低接球/停球失误，并在与对手争抢来球时提高拿球成功率。',
      },
      {
        key: 'dribbling',
        effect: '提高持球时选择带球的倾向、推进能力，以及被抢断时护住球的能力。',
      },
      {
        key: 'crossing',
        effect: '降低传中的落点误差，提高传中/角球后头球攻门质量，并影响角球和任意球的主罚人选。',
      },
      {
        key: 'finishing',
        effect: '提高同一位置射门的预期进球（xG），并影响点球、前场任意球主罚和禁区内抢点排序。',
      },
      {
        key: 'offBall',
        effect: '提高无球前插、套边、后插上、回撤接应和抢二点的概率；决定无球跑得多不多，而不是有球带球能力。',
      },
      {
        key: 'vision',
        effect: '让持球者更愿意寻找向前的、高价值的、带射门机会的传球线路；影响“选哪条传球”，不直接增加传球成功率。',
      },
      {
        key: 'composure',
        effect: '提高射门（含点球/直接任意球）的稳定性和预期进球。当前引擎里它主要影响射门质量，不直接降低传球失误。',
      },
    ],
  },
  {
    title: '防守、争顶与门将',
    note: '决定防守判断、空中球和门将扑救。',
    attrs: [
      {
        key: 'defending',
        effect: '提高抢断成功率、封堵地面传球线路的概率、接球对抗中的防守成功率，并影响任意球人墙选人。',
      },
      {
        key: 'aerial',
        effect: '提高争顶/头球对抗成功率，影响边路传中、角球攻防中的人员选择和争顶质量。',
      },
      {
        key: 'anticipation',
        effect: '提高拦截/封堵传球的判断、抢断成功率、接球对抗、二点球反应，并扩大门将出击的覆盖范围。',
      },
      {
        key: 'keeping',
        effect: '门将专用：降低对手射门的预期进球，提高扑救能力。门将的出球/开球质量由传球等属性决定。',
      },
    ],
  },
];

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
