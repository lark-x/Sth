# 局域网连接同一工作区

另一台电脑可以打开网页，也可以让该电脑上的 Hermes、Codex 或其他 MCP 客户端读写同一工作区。浏览器使用工作区密码登录并取得 HttpOnly 会话 Cookie；AI 客户端在网页生成一次性连接码后独立配对，连接长期有效，直到在连接管理页撤销。

下文 `192.168.1.20` 是示例，请替换为**运行 Sth 的电脑**的实际私有 IP，而不是访问者或 Docker 容器的 IP。所有设备访问同一服务，无需同步 SQLite 文件。

## 服务电脑

默认只接受本机访问。设置以下变量后重启目标实例，启用 HTTP 局域网入口（PowerShell 7）：

```powershell
$env:STH_LAN_ORIGIN = 'http://192.168.1.20:9321'
$env:STH_PORT = '9321'
$env:STH_WEB_PASSWORD = Read-Host -MaskInput '设置网页密码'
npm start
```

启用后本机和远端浏览器都会显示 Sth 登录页，登录后使用 30 天会话 Cookie。HTTP 局域网 Cookie 不设置 `Secure`，以兼容私有 IP 上的纯 HTTP；只应在可信局域网使用。个人操作接口继续使用独立 Bearer 凭据。`/api/health` 与 `/api/web/session` 可匿名检查，但不返回作者内容。

`STH_LAN_ORIGIN` 必须是完整 HTTP origin，主机为 RFC1918 IPv4（`10.*`、`172.16.*` 至 `172.31.*`、`192.168.*`）或 IPv6 ULA（`fc00::/7`，使用方括号）。路径、查询参数、账号信息、端口 0、公网 IP 和普通域名不接受。域名访问沿用 `STH_PUBLIC_ORIGIN` 的 HTTPS 方案。请求只允许配置中的确切 Host 和对应 Origin。

IPv4 局域网模式监听 `0.0.0.0`，IPv6 ULA 模式监听 `::`。入口端口必须与监听端口一致。建议在路由器保留服务电脑的 DHCP 地址；IP 变化后更新入口和客户端绑定。

HTTP 不加密密码、配对凭据和正文，适用于信任的局域网；需要加密时沿用 HTTPS 反向代理。HTTP 页面的自动复制可能不可用，此时界面提供手动复制内容。读写和回执不依赖 HTTPS。

### Docker

在已有服务的本地环境文件中增加下面三项，保留原 Compose 工程名、供应商配置和数据卷：

```dotenv
STH_LAN_ORIGIN=http://192.168.1.20:9321
STH_BIND_ADDRESS=192.168.1.20
STH_WEB_PASSWORD=替换为自己的密码
```

`STH_BIND_ADDRESS` 默认 `127.0.0.1`。设成网卡 IP 时只在该 IP 发布端口；如需同时保留本机回环入口，可明确设成 `0.0.0.0`。`STH_HOST_PORT` 决定内外统一端口。使用原环境文件重建同一工程，例如：

```powershell
docker compose --env-file .env -p sth up -d --build --wait
```

若实例为 `sth-authoring` / 9322，继续使用其原环境文件、`-p sth-authoring` 和 `STH_HOST_PORT=9322`，局域网入口端口也设为 9322。不要为开局域网另建空数据卷。

### 工作区命令

`sth-workspace` / `npm run workspace` 同样读取上述网络变量：

```powershell
$env:STH_LAN_ORIGIN = 'http://192.168.1.20:9321'
$env:STH_WEB_PASSWORD = Read-Host -MaskInput '网页密码'
npm run workspace -- restart --workspace my-workspace --port 9321
```

首次自动分配端口的工作区采用局域网入口端口；已有固定端口必须一致。`status` 返回本机 `origin` 和供其他电脑使用的 `lanOrigin`。以后启动仍须提供变量，密码不存入登记库。工作区停止和进程识别接口限定回环连接。

### Windows 网络

两台电脑需要处于可互访网络。防火墙若未放行端口，可由管理员为目标服务建立只允许本地子网的规则，例如专用网络：

```powershell
New-NetFirewallRule -DisplayName 'Sth LAN 9321' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 9321 -RemoteAddress LocalSubnet -Profile Private
```

网络分类必须与规则一致。在另一台电脑运行 `Test-NetConnection 192.168.1.20 -Port 9321` 检查。访客 Wi-Fi 的客户端隔离也可能阻止互访。

## 另一台电脑：网页

打开 `http://192.168.1.20:9321`，输入服务电脑设置的工作区密码。需要结束会话时，在「设置」选择「退出登录」。修改稿件后，在另一端重新读取同一稿件确认保存。两端同时修改旧版本时，后提交的一端保留草稿并提示冲突；当前界面不提供实时协同光标。

## 另一台电脑：Hermes

安装包含局域网支持的 Sth Hermes 插件。在网页 `/settings/connections` 生成新连接码，然后在该电脑执行：

```powershell
hermes sth connect --origin http://192.168.1.20:9321
```

按提示输入连接码。也可用 `hermes sth workspace connect http://192.168.1.20:9321` 登记已有工作区并配对。远端不获得服务启停权。每台电脑独立配对，不复制其他电脑的凭据文件（Windows 凭据受用户范围 DPAPI 保护）。

QQ／微信 Hermes profile 的 API 地址设置为 `STH_PERSONAL_OPERATIONS_ORIGIN=http://192.168.1.20:9321`，在已通过身份验证的私聊中发送网页的连接命令。若 Hermes 与 Sth 仍在同一电脑，可以保留回环 API，仅将 `STH_PERSONAL_OPERATIONS_PORTAL_ORIGIN` 设置为局域网入口，让回复链接在其他设备可打开。

## 另一台电脑：Codex／通用 MCP

取得更新后的 `adapters/`，在其目录中使用 PowerShell 7：

```powershell
npm ci
$env:STH_PERSONAL_OPERATIONS_ORIGIN = 'http://192.168.1.20:9321'
$bindingDirectory = Join-Path $env:LOCALAPPDATA 'SthMcp-lan'
Read-Host -MaskInput 'Sth 一次性连接码' | node mcp/cli.mjs pair $bindingDirectory
```

在 MCP 宿主登记本地 stdio 命令，使用**客户端电脑自己的路径**和配对输出的凭据文件：

```json
{
  "mcpServers": {
    "sth-personal": {
      "command": "node",
      "args": ["C:/Sth/adapters/mcp/cli.mjs", "stdio", "C:/path/from-pair/personal-connection.json"]
    }
  }
}
```

适配器在客户端电脑运行，经 HTTP 访问服务电脑。先调用 `sth_personal_discover` 查看操作，再调用 `sth_personal_invoke`。`portalUrl` 默认使用已配对的局域网入口。MCP 使用独立凭据，无需网页密码；撤销后下一次调用即被拒绝。

## 验证范围

专项覆盖地址规则、密码、Host／Origin 校验、配对与撤销、版本冲突、MCP stdio 与 Hermes 插件持久凭据跨进程读写，以及非安全上下文浏览器的保存和手动复制。测试经运行机器的私有网卡访问，缺少网卡时显式跳过；这不能代替另一台实体电脑对路由和防火墙的验收。
