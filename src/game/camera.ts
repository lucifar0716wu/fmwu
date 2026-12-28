import { PITCH_L, PITCH_W } from '../engine/consts';
import type { ReplayFrame } from './store';

export const BORDER_X = 4;
export const BORDER_Y = 3;
const clip = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo,x));

/** 先计算平滑球路。按时间查表，拖动进度条或反向跳帧时相机仍指向同一处。 */
export function cameraPath(frames: ReplayFrame[]) {
  return frames.map((f,i) => {
    let x=0, y=0, weight=0;
    for (let j=Math.max(0,i-10); j<=Math.min(i+14,frames.length-1); j++) {
      const q=frames[j];
      const a=Math.max(0,1-Math.abs(q.t-f.t-.18)/1.2);
      x+=q.bx*a;
      y+=(q.by-q.bz*.45)*a;
      weight+=a;
    }
    return { x:x/weight, y:y/weight };
  });
}

export type CameraPoint = {x:number;y:number};
/** 全景用完整草皮，近景按球的位置截取。高速长传时约束相机使球和影子均在画面中。 */
export function cameraFrame(w:number,h:number,focus:CameraPoint|null,bx:number,by:number,bz:number) {
  const width=PITCH_L+2*BORDER_X;
  const height=PITCH_W+2*BORDER_Y;
  const scale=Math.min(w/width,h/height);
  const k=focus ? Math.max(scale,Math.min(scale*2.1, Math.max(8,w/63))) : scale;
  const offset=(size:number,span:number,border:number,target:number,low:number,high:number) => {
    const margin=Math.min(size*.2,Math.max(12,k*2.4));
    const normal=(span+border*2)*k<=size ? (size-span*k)/2 :
      clip(size/2-target*k,size-(span+border)*k,border*k);
    // 边线高球的投影可超出草皮，优先为球和阴影保留空间。
    return clip(normal,margin-low*k,size-margin-high*k);
  };
  const ox=focus ? offset(w,PITCH_L,BORDER_X,focus.x,bx,bx) : (w-PITCH_L*k)/2;
  const central=focus?focus.y+(PITCH_W*.5-focus.y)*.23:0;
  const oy=focus ? offset(h,PITCH_W,BORDER_Y,central,by-.9*bz,by) : (h-PITCH_W*k)/2;
  return {k,ox,oy,layerW:width*k,layerH:height*k};
}

export type ScreenBox={x:number;y:number;halfW:number;halfH:number};

/** 优先把标签放在球员身边，没有空位时让出球路和号码。 */
export function labelPlacement(x:number,y:number,r:number,width:number,height:number,
  w:number,h:number,occupied:ScreenBox[],priority:boolean):ScreenBox|null {
  const halfW=width/2,halfH=height/2;
  const deltaY=r+halfH+5, deltaX=r+halfW+5;
  for(const [dx,dy] of [[0,deltaY],[0,-deltaY],[deltaX,0],[-deltaX,0],
    ...(priority?[[deltaX,deltaY],[-deltaX,deltaY],[deltaX,-deltaY],[-deltaX,-deltaY],
      [0,deltaY+17],[0,-deltaY-17],[deltaX+12,0],[-deltaX-12,0]]:[])]) {
    const lx=clip(x+dx,halfW+2,w-halfW-2);
    const ly=y+dy;
    if (ly<halfH+2||ly>h-halfH-2||Math.abs(lx-x)<halfW+r+1&&Math.abs(ly-y)<halfH+r+1) continue;
    if (occupied.some(box=>Math.abs(box.x-lx)<box.halfW+halfW+1 && Math.abs(box.y-ly)<box.halfH+halfH+1)) continue;
    return {x:lx,y:ly,halfW,halfH};
  }
  return null;
}
