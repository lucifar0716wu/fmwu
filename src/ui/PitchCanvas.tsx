import { useEffect, useRef, type MouseEvent } from 'react';
import { rating } from '../engine/engine';
import {
  BOX_DEPTH,
  BOX_HALF_W,
  CENTER_X,
  CENTER_Y,
  CIRCLE_R,
  GOAL_HALF,
  PEN_SPOT,
  PITCH_L,
  PITCH_W,
  SIX_DEPTH,
  SIX_HALF_W,
} from '../engine/consts';
import type { MatchState, Player } from '../engine/types';
import { loop, useGame } from '../game/store';
import { BORDER_X as MX, BORDER_Y as MY, labelPlacement, type ScreenBox } from '../game/camera';
import { aerialCue, turnAngle, view, type AerialCue } from '../game/view';
import { ratingColor, shortName, staminaColor } from './format';
import { gkColorsFor, textOn } from './kit';
import { phaseLabel } from './labels';

/** 画布宽高比：105+2*MX : 68+2*MY */
export const PITCH_ASPECT = (PITCH_L + 2 * MX) / (PITCH_W + 2 * MY);

const FONT = '"Microsoft YaHei","PingFang SC","Noto Sans SC",sans-serif';

interface KitCache {
  s: MatchState;
  gk: [string, string];
}
let kitCache: KitCache | null = null;

function kits(s: MatchState): [string, string] {
  if (!kitCache || kitCache.s !== s) kitCache = { s, gk: gkColorsFor(s.teams[0], s.teams[1]) };
  return kitCache.gk;
}

/** 文本宽度 / 省略结果的缓存：避免每帧对 22 个球员反复 measureText */
const textWidthCache = new Map<string, number>();
const fitTextCache = new Map<string, string>();

function measure(ctx: CanvasRenderingContext2D, text: string): number {
  const key = `${ctx.font}|${text}`;
  let w = textWidthCache.get(key);
  if (w === undefined) {
    w = ctx.measureText(text).width;
    if (textWidthCache.size > 4000) textWidthCache.clear();
    textWidthCache.set(key, w);
  }
  return w;
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  const key = `${ctx.font}|${text}|${Math.round(maxW * 10)}`;
  const hit = fitTextCache.get(key);
  if (hit !== undefined) return hit;
  let out = text;
  if (measure(ctx, text) > maxW) {
    let lo = 0;
    let hi = text.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (measure(ctx, `${text.slice(0, mid)}…`) <= maxW) lo = mid;
      else hi = mid - 1;
    }
    out = `${text.slice(0, lo)}…`;
  }
  if (fitTextCache.size > 4000) fitTextCache.clear();
  fitTextCache.set(key, out);
  return out;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo(x + w, y, x + w, y + rr, rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  ctx.lineTo(x + rr, y + h);
  ctx.arcTo(x, y + h, x, y + h - rr, rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}

function drawGoal(ctx: CanvasRenderingContext2D, X: (x: number) => number, Y: (y: number) => number, k: number, left: boolean): void {
  const depth = 2.2;
  const x0 = left ? X(-depth) : X(PITCH_L);
  const y0 = Y(CENTER_Y - GOAL_HALF);
  const w = depth * k;
  const h = GOAL_HALF * 2 * k;
  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,0.10)';
  ctx.fillRect(x0, y0, w, h);
  // 球网
  ctx.beginPath();
  ctx.rect(x0, y0, w, h);
  ctx.clip();
  ctx.strokeStyle = 'rgba(255,255,255,0.38)';
  ctx.lineWidth = 1;
  const step = Math.max(3, k * 0.55);
  ctx.beginPath();
  for (let d = -h; d < w + h; d += step) {
    ctx.moveTo(x0 + d, y0);
    ctx.lineTo(x0 + d + h, y0 + h);
    ctx.moveTo(x0 + d + h, y0);
    ctx.lineTo(x0 + d, y0 + h);
  }
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.lineWidth = Math.max(1.5, k * 0.16);
  ctx.strokeRect(x0, y0, w, h);
}

function drawPitch(ctx: CanvasRenderingContext2D, W: number, H: number, k: number, ox: number, oy: number): void {
  const X = (x: number): number => ox + x * k;
  const Y = (y: number): number => oy + y * k;
  const pw = PITCH_L * k;
  const ph = PITCH_W * k;

  // 场外草皮
  ctx.fillStyle = '#1d4a26';
  ctx.fillRect(0, 0, W, H);
  // 割草条纹
  const bands = 14;
  for (let i = 0; i < bands; i++) {
    ctx.fillStyle = i % 2 ? '#2e7b39' : '#2a7034';
    ctx.fillRect(ox + (pw * i) / bands, oy, pw / bands + 0.6, ph);
  }

  ctx.strokeStyle = 'rgba(255,255,255,0.86)';
  ctx.lineWidth = Math.max(1, k * 0.14);
  ctx.strokeRect(ox, oy, pw, ph);

  // 中线、中圈、开球点
  ctx.beginPath();
  ctx.moveTo(X(CENTER_X), Y(0));
  ctx.lineTo(X(CENTER_X), Y(PITCH_W));
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(X(CENTER_X), Y(CENTER_Y), CIRCLE_R * k, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath();
  ctx.arc(X(CENTER_X), Y(CENTER_Y), Math.max(1.6, k * 0.3), 0, Math.PI * 2);
  ctx.fill();

  for (const left of [true, false]) {
    const gx = left ? 0 : PITCH_L;
    const dir = left ? 1 : -1;
    const xa = Math.min(X(gx), X(gx + dir * BOX_DEPTH));
    const xb = Math.min(X(gx), X(gx + dir * SIX_DEPTH));
    // 禁区
    ctx.strokeRect(xa, Y(CENTER_Y - BOX_HALF_W), BOX_DEPTH * k, BOX_HALF_W * 2 * k);
    // 小禁区
    ctx.strokeRect(xb, Y(CENTER_Y - SIX_HALF_W), SIX_DEPTH * k, SIX_HALF_W * 2 * k);
    // 点球点
    ctx.beginPath();
    ctx.arc(X(gx + dir * PEN_SPOT), Y(CENTER_Y), Math.max(1.4, k * 0.26), 0, Math.PI * 2);
    ctx.fill();
    // 禁区弧
    const th = Math.acos((BOX_DEPTH - PEN_SPOT) / CIRCLE_R);
    ctx.beginPath();
    if (left) ctx.arc(X(PEN_SPOT), Y(CENTER_Y), CIRCLE_R * k, -th, th);
    else ctx.arc(X(PITCH_L - PEN_SPOT), Y(CENTER_Y), CIRCLE_R * k, Math.PI - th, Math.PI + th);
    ctx.stroke();
    drawGoal(ctx, X, Y, k, left);
  }

  // 角球弧
  const cr = Math.max(3, k * 1.1);
  ctx.beginPath();
  ctx.arc(X(0), Y(0), cr, 0, Math.PI / 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(X(PITCH_L), Y(0), cr, Math.PI / 2, Math.PI);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(X(PITCH_L), Y(PITCH_W), cr, Math.PI, Math.PI * 1.5);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(X(0), Y(PITCH_W), cr, Math.PI * 1.5, Math.PI * 2);
  ctx.stroke();
}

function drawPlayer(
  ctx: CanvasRenderingContext2D,
  s: MatchState,
  p: Player,
  x: number,
  y: number,
  r: number,
  k: number,
  carrier: boolean,
  badge: boolean,
  facing: number,
  details: boolean,
): void {
  const team = s.teams[p.side];
  const fill = p.role === 'GK' ? kits(s)[p.side] : team.color;
  const ink = textOn(fill);

  // 持球高亮
  if (carrier) {
    ctx.beginPath();
    ctx.arc(x, y, r + 5.5, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,224,102,0.35)';
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, r + 4, 0, Math.PI * 2);
    ctx.strokeStyle = '#ffe066';
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.ellipse(x + 1.1, y + 2.2, r + .5, r * .95, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(4,21,14,.33)';
  ctx.fill();
  // 标记
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = ink;
  ctx.stroke();

  // 体力环
  if (details && p.stamina < 0.995) {
    ctx.beginPath();
    ctx.arc(x, y, r + 1.8, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.02, p.stamina));
    ctx.strokeStyle = staminaColor(p.stamina);
    ctx.lineWidth = 1.8;
    ctx.stroke();
  }

  // 可以看到持球者的朝向，号码保持直立。
  if (carrier || (details && k >= 6)) {
    ctx.beginPath();
    ctx.arc(x, y, r + 2, facing - .34, facing + .34);
    ctx.lineWidth = carrier ? 2.8 : 1.7;
    ctx.strokeStyle = carrier ? '#fff6c2' : 'rgba(255,255,255,.8)';
    ctx.stroke();
  }
  // 号码
  ctx.fillStyle = ink;
  ctx.font = `700 ${Math.round(r * 0.95)}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(p.number), x, y + 0.5);

  // 黄牌小标记
  if (p.st.yellows > 0) {
    ctx.fillStyle = '#facc15';
    ctx.fillRect(x - r - 3, y - r - 1, 4, 6);
  }

  // 小屏用姓名条标出持球人，避免 22 枚评分徽标挡住球和号码。
  if (badge) {
    const rt = s.done ? p.st.rating : rating(p);
    const br = Math.max(6.5, r * 0.57);
    const bx = x + r * 0.97;
    const by = y - r * 0.97;
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fillStyle = rt ? ratingColor(rt) : '#94a3b8';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.stroke();
    ctx.fillStyle = '#0b1220';
    ctx.font = `700 ${Math.round(Math.max(7, br * 1.05))}px ${FONT}`;
    ctx.fillText(rt ? rt.toFixed(1) : '—', bx, by + 0.5);
  }

}

export function projectCue(cue:AerialCue|undefined,k:number,ox:number,oy:number) {
  return cue && {...cue,x:ox+cue.x*k,y:oy+cue.y*k};
}

export interface ScreenPlayer {
  id:number;
  x:number;
  y:number;
  facing:number;
}

/** 现场与回放共用遮挡规则。只在全景空间足够时显示评分。 */
export function drawSquads(ctx:CanvasRenderingContext2D, s:MatchState, w:number,h:number,k:number,
  points:ScreenPlayer[], holder:number, ball:{x:number;y:number;z:number;cue?:AerialCue}, featured=-1, replay=false) {
  const r=Math.max(6.5,Math.min(replay ? 11 : 16, k*1.25));
  const priority=holder>=0?holder:featured;
  const showAll=k>=7.5&&!replay;
  const boxes:ScreenBox[]=[];
  const cue = ball.cue;
  if (cue && holder < 0) {
    const {x,y} = cue;
    const radius = Math.max(5, Math.min(14, k * (1.15 + cue.seconds * .8)));
    ctx.save();
    ctx.strokeStyle='rgba(252,246,205,.84)';
    ctx.setLineDash([3,3]);
    ctx.lineWidth=1.45;
    ctx.beginPath();
    ctx.ellipse(x,y,radius,radius*.7,0,0,Math.PI*2);
    ctx.stroke();
    ctx.restore();
    boxes.push({x,y,halfW:radius,halfH:radius});
  }
  let holderAngle=0;
  const near=(p:ScreenPlayer,q:ScreenPlayer,limit:number) =>
    p.id!==q.id && (p.x-q.x)**2+(p.y-q.y)**2 < limit**2;
  points.sort((a,b)=>Number(a.id===priority)-Number(b.id===priority)||a.y-b.y);
  for(const point of points){
    const {id,x,y,facing}=point;
    const player=s.players[id];
    const carrier=id===holder;
    if (carrier) holderAngle=facing;
    if(x<-r-12||x>w+r+12||y<-r-12||y>h+r+12)continue;
    const dense=points.some(other=>near(point,other,2*r+3));
    const radius=dense && id!==priority ? Math.max(5.4,r*.8) : r;
    const badge=showAll&&!points.some(other=>near(point,other,3*r+6));
    drawPlayer(ctx,s,player,x,y,radius,k,carrier,badge,facing,!dense||id===priority);
    const pad=radius+(carrier?7:2);
    boxes.push({x,y,halfW:pad,halfH:pad});
    if (badge) boxes.push({x:x+radius,y:y-radius,halfW:8,halfH:8});
  }
  if (cue && holder < 0) {
    // Show all three contenders above the player layer. In a crowded
    // six-yard box reserve separate sectors around the group, keeping
    // the actual player and ball coordinates intact.
    const rivals = points.filter(p=>p.id===cue.runner || p.id===cue.marker || p.id===cue.keeper);
    ctx.save();
    ctx.lineCap='round';
    for (const q of rivals) {
      const keeper=q.id===cue.keeper, attacker=q.id===cue.runner;
      const group=rivals.filter(p=>Math.hypot(p.x-q.x,p.y-q.y)<2*r+6);
      let x=q.x, y=q.y, radius=r+3, bearing=Math.atan2(cue.y-y,cue.x-x);
      if(group.length>1) {
        x=group.reduce((sum,p)=>sum+p.x,0)/group.length;
        y=group.reduce((sum,p)=>sum+p.y,0)/group.length;
        radius=Math.max(...group.map(p=>Math.hypot(p.x-x,p.y-y)))+r+2.5;
        bearing=keeper ? -Math.PI/2 : attacker ? Math.PI*5/6 : Math.PI/6;
      }
      const width=Math.min(.76,9/radius);
      ctx.beginPath();
      ctx.arc(x,y,radius,bearing-width,bearing+width);
      ctx.strokeStyle='rgba(8,27,34,.78)';
      ctx.lineWidth=4.5;
      ctx.stroke();
      ctx.strokeStyle=keeper?'#94f6de':attacker?'#ffe48b':'#d5edff';
      ctx.lineWidth=2.75;
      ctx.stroke();
      boxes.push({x:x+radius*Math.cos(bearing),y:y+radius*Math.sin(bearing),halfW:8,halfH:8});
    }
    ctx.restore();
  }
  const {x:bx,y:by,z}=ball;
  const radius=Math.max(5,k*.6)+(holder>=0?r:0);
  boxes.push({x:bx,y:by-z*k*.45,halfW:radius,halfH:radius+z*k*.45});
  const fs=Math.round(Math.max(10, Math.min(13,k*1.6)));
  ctx.font=`600 ${fs}px ${FONT}`;
  ctx.textAlign='center';
  ctx.textBaseline='middle';
  for(let j=points.length-1;j>=0;j--) {
    const {id,x,y}=points[j];
    if(id!==priority&&!showAll) continue;
    if(x<0||x>w||y<0||y>h)continue;
    const label=fitText(ctx,shortName(s.players[id].name),Math.max(40,Math.min(99,k*15)));
    const box=labelPlacement(x,y,r,measure(ctx,label)+8,fs+5,w,h,boxes,id===priority);
    if (!box) continue;
    boxes.push(box);
    const {x:lx,y:ly,halfW,halfH}=box;
    if (Math.abs(lx-x)>halfW+r || Math.abs(ly-y)>halfH+r+8) {
      const theta=Math.atan2(ly-y,lx-x);
      ctx.beginPath();
      ctx.moveTo(x+Math.cos(theta)*r,y+Math.sin(theta)*r);
      ctx.lineTo(lx,ly);
      ctx.lineWidth=1;
      ctx.strokeStyle='rgba(255,255,255,.6)';
      ctx.stroke();
    }
    ctx.fillStyle='rgba(8,14,22,.88)';
    roundRect(ctx,lx-halfW,ly-halfH,halfW*2,halfH*2,4);
    ctx.fill();
    ctx.fillStyle=id===holder?'#fff0a8':'#f1f5f9';
    ctx.fillText(label,lx,ly+.5);
  }
  drawBall(ctx,bx,by,z,k,holder>=0,holderAngle,r);
}

function drawBall(ctx: CanvasRenderingContext2D, x: number, y: number, z: number, k: number, held: boolean, facing: number, playerRadius:number): void {
  const br = Math.max(3, k * 0.44);
  const lift = z * k * 0.9;
  // 将模型中的脚下球绘在号码外侧，保留运动方向和传球落点。
  const offset = held ? playerRadius - Math.min(.55*k,3) + 1 : 0;
  const cx = x + Math.cos(facing) * offset;
  const cy = y + Math.sin(facing) * offset;
  // 影子：离地越高越淡、越大，并往右下偏
  const sh = Math.max(0, 1 - z / 14);
  ctx.fillStyle = `rgba(0,0,0,${(0.42 * sh).toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(cx + z * k * 0.22, cy + br * 0.35 + z * k * 0.08, br * (1 + z * 0.09), br * 0.6 * (1 + z * 0.09), 0, 0, Math.PI * 2);
  ctx.fill();
  const ballY = cy - lift;
  const rr = br * (1 + Math.min(z, 10) * 0.035);
  ctx.beginPath();
  ctx.arc(cx, ballY, rr, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#1f2937';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx - rr * 0.2, ballY - rr * 0.2, rr * 0.34, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(31,41,55,0.55)';
  ctx.fill();
}

function drawHint(ctx: CanvasRenderingContext2D, W: number, s: MatchState): void {
  const label = phaseLabel(s);
  if (!label) return;
  const big = s.phase === 'goal';
  const fs = big ? 22 : 13;
  ctx.font = `700 ${fs}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const tw = measure(ctx, label);
  const cx = W / 2;
  const cy = big ? 46 : 18;
  ctx.fillStyle = big ? 'rgba(245,197,66,0.95)' : 'rgba(8,14,22,0.72)';
  roundRect(ctx, cx - tw / 2 - 10, cy - fs / 2 - 5, tw + 20, fs + 10, 6);
  ctx.fill();
  ctx.fillStyle = big ? '#1a1205' : '#f8fafc';
  ctx.fillText(label, cx, cy + 1);
}

/** 球场底图（草皮、条纹、线、球门）只有尺寸变了才重画，平时直接贴图 */
const layers: Partial<Record<'live'|'replay',{ key:string; cv:HTMLCanvasElement }>> = {};

export function pitchLayer(W: number, H: number, dpr: number, k: number, ox: number, oy: number, target:'live'|'replay'='live'): HTMLCanvasElement {
  const pitchLayerCache=layers[target];
  const key = `${W.toFixed(1)}x${H.toFixed(1)}@${dpr}`;
  if (!pitchLayerCache || pitchLayerCache.key !== key) {
    const cv = pitchLayerCache?.cv ?? document.createElement('canvas');
    cv.width = Math.max(1, Math.round(W * dpr));
    cv.height = Math.max(1, Math.round(H * dpr));
    const c = cv.getContext('2d');
    if (c) {
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawPitch(c, W, H, k, ox, oy);
    }
    layers[target] = { key, cv };
    return cv;
  }
  return pitchLayerCache.cv;
}

function draw(ctx: CanvasRenderingContext2D, W: number, H: number, s: MatchState, dpr: number): void {
  // 画布不一定正好是球场比例：按能放下的最小比例画，四周多出来的用场外草皮填满
  const k = Math.min(W / (PITCH_L + 2 * MX), H / (PITCH_W + 2 * MY));
  const ox = (W - PITCH_L * k) / 2;
  const oy = (H - PITCH_W * k) / 2;
  ctx.drawImage(pitchLayer(W, H, dpr, k, ox, oy), 0, 0, W, H);

  // 两步引擎之间插值，带一点缓动
  const a = Math.min(1, Math.max(0, loop.alpha));
  const e = a + (a * a * (3 - 2 * a) - a) * 0.35;
  if (!view.ready) return;
  const owner = s.ball.mode === 'held' ? s.ball.owner : -1;
  const points:ScreenPlayer[]=[];
  for (const p of s.players) {
    const i=p.id;
    if(!p.onPitch || p.sentOff || i>=view.n)continue;
    points.push({id:i,x:ox+(view.px[i]+(view.x[i]-view.px[i])*e)*k,
      y:oy+(view.py[i]+(view.y[i]-view.py[i])*e)*k,
      facing:turnAngle(view.previousAngle[i],view.angle[i],e)});
  }
  drawSquads(ctx,s,W,H,k,points,owner,{
    x:ox+(view.bpx+(view.bx-view.bpx)*e)*k,
    y:oy+(view.bpy+(view.by-view.bpy)*e)*k,
    z:view.bpz+(view.bz-view.bpz)*e,
    cue:projectCue(aerialCue(s),k,ox,oy),
  });
  drawHint(ctx, W, s);
}

/** 俯视 2D 球场：独立于 React 重绘的 60 fps 画布 */
export function PitchCanvas() {
  const ref = useRef<HTMLCanvasElement | null>(null);

  // 点球场上的球员 → 打开详情。坐标换算和 draw() 用同一套比例与插值
  const onClick = (ev: MouseEvent<HTMLCanvasElement>): void => {
    const canvas = ref.current;
    const s = useGame.getState().match;
    if (!canvas || !s || !view.ready) return;
    const rect = canvas.getBoundingClientRect();
    const cx = ev.clientX - rect.left;
    const cy = ev.clientY - rect.top;
    const k = Math.min(rect.width / (PITCH_L + 2 * MX), rect.height / (PITCH_W + 2 * MY));
    const ox = (rect.width - PITCH_L * k) / 2;
    const oy = (rect.height - PITCH_W * k) / 2;
    const a = Math.min(1, Math.max(0, loop.alpha));
    const e = a + (a * a * (3 - 2 * a) - a) * 0.35;
    const hit = Math.max(14, Math.max(8, k * 1.3) + 6);
    let best = -1;
    let bestD = hit;
    for (let i = 0; i < s.players.length && i < view.n; i++) {
      const p = s.players[i];
      if (!p.onPitch || p.sentOff) continue;
      const x = ox + (view.px[i] + (view.x[i] - view.px[i]) * e) * k;
      const y = oy + (view.py[i] + (view.y[i] - view.py[i]) * e) * k;
      const d = Math.hypot(cx - x, cy - y);
      if (d <= bestD) {
        best = i;
        bestD = d;
      }
    }
    if (best >= 0) useGame.getState().openDetail(s.players[best].id);
  };

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let w = 0;
    let h = 0;
    let dpr = 1;
    const measure = (): void => {
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      dpr = window.devicePixelRatio || 1;
      const tw = Math.round(w * dpr);
      const th = Math.round(h * dpr);
      if (canvas.width !== tw || canvas.height !== th) {
        canvas.width = tw;
        canvas.height = th;
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(canvas);
    window.addEventListener('resize', measure);
    const ctx = canvas.getContext('2d');
    let id = 0;
    const frame = (): void => {
      id = requestAnimationFrame(frame);
      const s = useGame.getState().match;
      if (!s || !view.ready || w <= 0 || h <= 0 || !ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw(ctx, w, h, s, dpr);
    };
    id = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(id);
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  return <canvas ref={ref} className="pitch" style={{ aspectRatio: `${PITCH_ASPECT}` }} onClick={onClick} />;
}
