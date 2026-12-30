# 公网访问配置（你选了公网可访问）

当前本地服务只监听 `127.0.0.1:4173`，公网群友访问需要内网穿透或部署到有持久磁盘的服务器。数据在你本地 `data/league8.db`，推荐用 Cloudflare Tunnel（免费、固定域名、无需公网 IP/端口映射）：

1. 安装 `cloudflared`（Windows 可下载官方 exe 放到 PATH）。
2. 登录并创建隧道：
   ```
   cloudflared tunnel login
   cloudflared tunnel create fm-league8
   cloudflared tunnel route dns fm-league8 league8.你的域名.com
   ```
3. 写一个配置文件 `cloudflared.yml`（不放密钥）：
   ```yaml
   tunnel: fm-league8
   credentials-file: C:\Users\sei_w\.cloudflared\<tunnel-id>.json
   ingress:
     - hostname: league8.你的域名.com
       service: http://127.0.0.1:4173
     - service: http_status:404
   ```
4. 以管理员令牌启动本地服务（防止公网匿名篡改）：
   ```
   $env:LEAGUE8_TOKEN = '<随机长字符串>'
   $env:LEAGUE8_HOST = '127.0.0.1'
   npx tsx scripts/league8-server.ts 4173
   ```
5. 启动隧道：
   ```
   cloudflared tunnel --config cloudflared.yml run
   ```
6. 把 8 个账号与各自初始口令发给群友，群友打开 `https://league8.你的域名.com`，在「8队联赛」页登录后自行改口令；管理员令牌只由你持有，填入页面顶部「管理员令牌」后保存即可。

注意：群友口令首次登录后建议立刻修改；`data/league8.db` 定期备份。若你暂时没有域名，我可以先帮你起一个临时 `cloudflared tunnel --url http://127.0.0.1:4173` 拿到随机 https 地址测试（该地址会变，不适合长期发群）。
