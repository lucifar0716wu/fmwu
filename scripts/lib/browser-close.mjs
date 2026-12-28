import {rmSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';

// Only manage the specific instance launched with this test's temporary profile.
export async function closeTestBrowser(child, ws, closeBrowser, profile) {
  function running() {
    if (child.exitCode!==null || child.signalCode!==null || !child.pid) return false;
    try { process.kill(child.pid,0); return true; }
    catch (error) { if(error.code==='ESRCH') return false; throw error; }
  }
  async function untilStopped(ms) {
    const deadline=Date.now()+ms;
    while(running() && Date.now()<deadline) await delay(200);
    return !running();
  }
  if (running() && closeBrowser) {
    try { await closeBrowser(); } catch {}
  }
  try { ws?.close(); } catch {}
  if (!await untilStopped(10000)) {
    child.kill();
    if (!await untilStopped(18000)) {
      child.unref();
      throw Error('Chrome 进程仍未退出，已保留独立的测试配置目录 '+profile);
    }
  }
  await delay(250);
  try { rmSync(profile,{recursive:true,force:true,maxRetries:3,retryDelay:200}); }
  catch (err) { console.warn('浏览器临时目录仍在使用 '+profile, err.code); }
}
