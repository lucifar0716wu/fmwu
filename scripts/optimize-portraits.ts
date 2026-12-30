/**
 * 无损肉眼差异地压缩头像到统一 WebP（160×160，质量 80），减少线上体积与请求数。
 * 使用 Python Pillow（本机 DSH 自带）。
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const py = `
import os, sys
from PIL import Image
src_root, dst_root = sys.argv[1], sys.argv[2]
os.makedirs(dst_root, exist_ok=True)
n = 0
for name in sorted(os.listdir(src_root)):
    if not name.lower().endswith(('.png','.jpg','.jpeg','.webp')): continue
    im = Image.open(os.path.join(src_root, name)).convert('RGB')
    im.thumbnail((160, 160), Image.Resampling.LANCZOS)
    out = os.path.splitext(name)[0] + '.webp'
    im.save(os.path.join(dst_root, out), 'WEBP', quality=80, method=6)
    n += 1
print('converted', n, 'to', dst_root)
`;
for (const [src, dst] of [
  ['public/data/portraits/legends', 'public/data/portraits/legends-webp'],
  ['public/data/portraits/active', 'public/data/portraits/active-webp'],
]) {
  mkdirSync(dst, { recursive: true });
  execFileSync(process.env.FM_PYTHON || 'C:\\Users\\sei_w\\.dsh\\dsh-runtimes\\dsh-primary-runtime\\dependencies\\python\\python.exe', ['-c', py, src, dst], { stdio: 'inherit' });
}
