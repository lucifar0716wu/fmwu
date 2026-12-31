import type { CSSProperties } from 'react';

/** 开包时铺在弹窗后面的全屏感特效：金色光束、冲击波、火花和横幅。 */
export function PackFx({ high }: { high: boolean }) {
  return (
    <>
      <div className={`pack-fx ${high ? 'is-high' : 'is-low'}`} aria-hidden="true">
        <span className="pack-fx-rays" />
        <span className="pack-fx-ring" />
        <span className="pack-fx-sweep" />
        <span className="pack-fx-flash" />
        {Array.from({ length: 32 }).map((_, i) => (
          <i key={i} className="pack-fx-spark" style={{ '--i': i } as CSSProperties} />
        ))}
      </div>
      {high && <span className="pack-fx-banner">高能！</span>}
    </>
  );
}
