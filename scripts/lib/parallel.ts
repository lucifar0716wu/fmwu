import { fork } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';

/** 同一索引始终使用同一场比赛，分片只影响完成顺序。 */
export async function parallel<T>(url: string, n: number, job: (index: number) => T): Promise<T[] | undefined> {
  if (!Number.isInteger(n) || n < 1) throw Error('场数必须是正整数');
  const workers = Math.min(n, Number(process.env.FM_WORKERS || Math.min(12, availableParallelism())));
  if (!Number.isInteger(workers) || workers < 1) throw Error('FM_WORKERS 必须是正整数');
  if (process.env.FM_SHARD !== undefined) {
    for (let i = Number(process.env.FM_SHARD); i < n; i += workers) process.send!([i, job(i)]);
    return;
  }
  const results: T[] = new Array(n);
  let done = 0;
  await Promise.all(Array.from({ length: workers }, (_, j) => new Promise<void>((resolve, reject) => {
    const child = fork(fileURLToPath(url), process.argv.slice(2), {
      execArgv: ['--import', 'tsx'], env: { ...process.env, FM_SHARD: String(j) },
    });
    child.on('message', ([i, row]: [number, T]) => {
      results[i] = row;
      if (++done % Math.max(1, Math.ceil(n / 10)) === 0) console.error('进度', done, '/', n);
    });
    child.on('error', reject);
    child.on('close', code => code === 0 ? resolve() : reject(Error('分片失败 ' + j + ' 退出码 ' + code)));
  })));
  if (done !== n || results.includes(undefined as T)) throw Error('分片数据不完整');
  return results;
}
