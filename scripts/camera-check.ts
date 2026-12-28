import assert from 'node:assert/strict';
import { cameraFrame, cameraPath, labelPlacement } from '../src/game/camera';
import type { ReplayFrame } from '../src/game/store';

const sizes=[[258,169],[328,215],[560,235],[480,212],[740,485]];
let checked=0;
for(const [w,h] of sizes){
  for(const direction of [1,-1]){
    const frames=Array.from({length:101},(_,i)=>({
      t:i*.1,bx:direction>0?i*1.05:105-i*1.05,by:34+34*Math.cos(i*Math.PI/50),
      bz:6*Math.sin(i*Math.PI/100)**2,holder:-1,on:[],x:[],y:[],facing:[],
    } as ReplayFrame));
    const path=cameraPath(frames);
    const prior=cameraPath(frames.slice().reverse().map(f=>({...f,t:10-f.t})));
    assert.ok(prior.every(x=>Number.isFinite(x.x+x.y)));
    const screen=frames.map((f,i)=>cameraFrame(w,h,path[i],f.bx,f.by,f.bz));
    for(const i of [0,100,13,48,2,71,76,3,0,100]){
      const f=frames[i];
      const actual=cameraFrame(w,h,path[i],f.bx,f.by,f.bz);
      assert.deepEqual(actual,screen[i],'跳帧或后退改变相机位置');
    }
    for(const [i,f] of frames.entries()){
      const {k,ox,oy}=screen[i];
      const x=ox+f.bx*k,y=oy+f.by*k;
      assert.ok(x>=4&&x<=w-4&&y-.9*f.bz*k>=4&&y<=h-4,'长传球或影子出界');
      const full=cameraFrame(w,h,null,f.bx,f.by,f.bz);
      assert.ok(full.ox>=0&&full.oy>=0&&full.ox+105*full.k<=w&&full.oy+68*full.k<=h);
      assert.ok(k>full.k);
      checked++;
    }
  }
  const ball={x:18,y:32,halfW:12,halfH:12};
  const candidate=labelPlacement(18,14,7,52,16,w,h,[ball],true);
  assert.ok(candidate&&candidate.x-candidate.halfW>0&&candidate.y-candidate.halfH>0);
  assert.ok(Math.abs(candidate.x-18)>38||Math.abs(candidate.y-32)>20);
  assert.equal(labelPlacement(20,20,7,50,16,w,h,[{x:0,y:0,halfW:w,halfH:h}],true),null);
}
console.log('PASS 相机画面',checked,'帧，覆盖角旗、门线、长传高度、拖动与拥挤姓名');
