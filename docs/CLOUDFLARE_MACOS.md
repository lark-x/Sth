# macOS、Cloudflare Tunnel 与 Sth

本部署由同一台 Mac 持有 SQLite 和附件。浏览器经 Cloudflare HTTPS 访问 Sth；Hermes / MCP 可直接连到同一公网 origin，使用 Sth 自己的 Bearer 配对凭据。网页工作区密码只用于浏览器登录。

## 安装与迁移

安装 Node.js 24.15 或更新的 24.x 版本，以及 cloudflared：

```sh
brew install node@24 cloudflared
export PATH="$(brew --prefix node@24)/bin:$(brew --prefix)/bin:$PATH"
node --version
```

在运行中的旧工作区先生成一致性备份。命令不会覆盖已有文件：

```sh
STH_DATA_DIR="/path/to/current/data" npm run backup -- "$HOME/sth-migration.sqlite"
```

将备份安全复制到 Mac。停止目标实例后，把它放进新 Mac 的数据目录并命名为 `sth.sqlite`，例如 `$HOME/Library/Application Support/Sth/sth.sqlite`。首次启动会在 schema v4 内做 additive 会话表迁移；不要手工改 schema 版本。保留原工作区与备份，直到完成恢复检查。

将仓库部署到 `$HOME/Applications/sth`，然后安装依赖并构建：

```sh
git clone "$STH_REPOSITORY_URL" "$HOME/Applications/sth"
cd "$HOME/Applications/sth"
npm ci
npm run build
mkdir -p "$HOME/Library/Application Support/Sth"
cp "$HOME/sth-migration.sqlite" "$HOME/Library/Application Support/Sth/sth.sqlite"
```

## Cloudflare Tunnel

在 Cloudflare Zero Trust 创建 Tunnel，安装客户端并建立 DNS 路由：

```sh
cloudflared tunnel login
cloudflared tunnel create sth
cloudflared tunnel route dns sth sth.example.com
```

在 `~/.cloudflared/config.yml` 中使用创建后得到的 UUID 凭据路径：

```yaml
tunnel: sth
credentials-file: /Users/USERNAME/.cloudflared/TUNNEL-UUID.json

ingress:
  - hostname: sth.example.com
    service: http://127.0.0.1:9321
    # 不设置 httpHostHeader；Sth 需要收到原始公网 Host。
  - service: http_status:404
```

确保 ingress 保留访客请求的公网 `Host: sth.example.com`。不要将 Host 改写成 `127.0.0.1:9321`：Sth 只信任 `STH_PUBLIC_ORIGIN` 和 Loopback Host，Host 改写会被拒绝。Tunnel 内部到本机的连接是 HTTP，公网侧仍由 Cloudflare 提供 HTTPS。

创建密码环境文件 `~/.config/sth/workspace.env`（目录和私有权限需先设置）：

```sh
mkdir -p "$HOME/.config/sth"
touch "$HOME/.config/sth/workspace.env"
chmod 600 "$HOME/.config/sth/workspace.env"
cat > "$HOME/.config/sth/workspace.env" <<'EOF'
STH_DATA_DIR="/Users/USERNAME/Library/Application Support/Sth"
STH_PORT="9321"
STH_PUBLIC_ORIGIN="https://sth.example.com"
STH_WEB_PASSWORD="替换为独立且高熵的网页密码"
# Tunnel-only 默认不开放局域网；确需同时开放时取消注释。
# STH_LAN_ORIGIN="http://192.168.1.20:9321"
EOF
```

密码环境文件必须限制为当前用户读写：

```sh
chmod 600 "$HOME/.config/sth/workspace.env"
```

`STH_PUBLIC_ORIGIN` 必须是公网 HTTPS origin。与 `STH_LAN_ORIGIN` 并用时，LAN 值必须是服务 Mac 的私有 IP HTTP origin，端口与 `STH_PORT` 相同。Cloudflare 公开访问用 HTTPS Cookie；LAN HTTP Cookie 不带 `Secure`，仅用于可信的私有网络。

### 可选：Cloudflare Access

若再叠加 Cloudflare Access，为应用增加一条优先于普通登录策略的 **Bypass** 策略，路径为 `/api/v1/personal-operations/*`。这一组端点由 Sth 自身的 Bearer 配对凭据认证；若 Access 对其执行网页登录或返回 302，远程 Hermes / MCP 客户端无法完成 JSON API 调用。其他网页路径可继续使用 Access Allow，再由 Sth 网页密码与会话 Cookie 做第二层保护。

## launchd 常驻

将 `examples/macos/start-sth-macos.sh`、`com.sth.workspace.plist` 和 `com.sth.cloudflared.plist` 中的用户名、仓库路径与 Homebrew 路径换成实际值。创建日志与 LaunchAgents 目录，然后复制 plist：

```sh
mkdir -p "$HOME/Library/Logs/Sth" "$HOME/Library/LaunchAgents"
cp examples/macos/com.sth.workspace.plist "$HOME/Library/LaunchAgents/"
cp examples/macos/com.sth.cloudflared.plist "$HOME/Library/LaunchAgents/"
launchctl bootstrap "gui/$(id -u)" "$HOME/Library/LaunchAgents/com.sth.workspace.plist"
launchctl bootstrap "gui/$(id -u)" "$HOME/Library/LaunchAgents/com.sth.cloudflared.plist"
```

两个 LaunchAgent 在当前用户登录后启动，并在进程退出时由 launchd 拉起。查看 `$HOME/Library/Logs/Sth/` 的输出和错误日志。Mac 睡眠时服务与 Tunnel 都会中断；长期开服可在接电时关闭系统睡眠，或配置合适的电源计划。重启后仍须登录用户会话，除非另行改成经过审计的 LaunchDaemon 部署。

## 验证

1. 在 Mac 本机打开 `http://127.0.0.1:9321/api/health`，确认服务启动。
2. 从公网打开 `https://sth.example.com`，确认显示 Sth 登录页，登录后可读写和导出。
3. 从局域网另一台设备验证 LAN origin、保存读回及退出登录。
4. 让远程 Hermes / MCP 通过公网 origin 配对并调用一个只读操作；启用 Access 时一并确认 Personal Operations 路径命中 Bypass。

Cloudflare Tunnel 可达性、网页登录与客户端 Bearer API 是三个独立验收项，不能用 `/api/health` 单独代替。
