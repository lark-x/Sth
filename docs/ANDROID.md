# Sth 个人 Android 工作台

Android 10 及以上，Kotlin、Compose 和 AndroidX WebKit。个人 APK 绑定一个 HTTPS 工作区。图标启动进入首页，从助手链接进入指定记录、修订、作品或任务。未登录时先显示工作区登录页。需要联网，手机上无需安装 Node.js。

## 构建与签名

安装 JDK 17、Android SDK Platform 36、Build Tools 35.0.0 和 Platform Tools。将 `ANDROID_HOME` 指向 SDK，使用仓库内的 Gradle Wrapper。完整的 Android 工程位于 `android/`，不参与网页及 Docker 构建。

1. 在工作区服务器配置 `STH_PUBLIC_ORIGIN` 和 `STH_WEB_PASSWORD`，代理保留 Host，助手的 `STH_PERSONAL_OPERATIONS_PORTAL_ORIGIN` 也用同一个 HTTPS 地址。部署当前网页构建，确保包含 Android 导航和下载对接。
2. 构建机环境变量 `STH_ANDROID_ORIGIN` 填写同一地址，或在忽略的 `android/local.properties` 里设置。只允许单一主机和标准 HTTPS 端口。不要嵌入工作区密码、助手凭据或签名密钥。
3. 构建时从环境提供个人签名配置 `STH_KEYSTORE`（仓库外密钥库绝对路径）、`STH_KEY_ALIAS`、`STH_STORE_PASSWORD` 和 `STH_KEY_PASSWORD`。保留密钥库的加密备份。发布包的应用 ID 为 `io.github.larkx.sth`，调试包带 `.debug` 后缀。切换域名必须重新构建。

在 android 目录执行以下检查。示例域名仅供编译调试，不提供可登录的服务。

```sh
STH_ANDROID_ORIGIN=https://workspace.example.invalid ./gradlew :app:assembleDebug :app:testDebugUnitTest :app:lintDebug
node apk-info.mjs app/build/outputs/apk/debug/app-debug.apk --debug
```

配置个人域名和签名后再执行发布步骤。发布检查直接读取编译后的 Manifest。即使 Gradle 使用 local.properties，运行发布检查的终端也需设置 STH_ANDROID_ORIGIN，填写小写的 HTTPS 工作区根地址，省略默认端口。

```sh
./gradlew :app:assembleRelease
node apk-info.mjs app/build/outputs/apk/release/app-release.apk
adb install -r app/build/outputs/apk/release/app-release.apk
```

`apk-info.mjs` 使用安装包的真实包名和签名证书生成同目录下的 `assetlinks.json` 和 APK 的 SHA-256 校验文件。调试模式只生成 `assetlinks.debug.json`，不在个人域名上部署调试签名。

## 让助手链接打开应用

将正式关联文件放到站点的 `/.well-known/assetlinks.json`。可以通过反向代理为该单独路径返回 200 和 application/json，也可以在 Sth 服务端设置 `STH_ANDROID_ASSETLINKS_FILE=/path/to/assetlinks.json` 直接匿名托管该文件（仍需在 Cloudflare Access 等前置认证中为 `/.well-known/assetlinks.json` 配置 Bypass，确保无登录、无重定向）。保持工作区内容和其他接口的认证。参见 Android [应用链接声明](https://developer.android.com/training/app-links/add-applinks)、[网站关联](https://developer.android.com/training/app-links/configure-assetlinks)和[验证步骤](https://developer.android.com/training/app-links/verify-applinks)。

Android 12 及以上可执行以下检查，重新验证后等待系统处理完成。

```sh
adb shell pm verify-app-links --re-verify io.github.larkx.sth
adb shell pm get-app-links io.github.larkx.sth
adb shell am start -W -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d "$STH_ANDROID_ORIGIN/diaries"
```

目标主机应显示 verified。最后一条命令不指定包名，用于验证系统能自动选择应用。再从实际聊天客户端打开包含修订号和锚点的链接。若仍打开网页，检查签名、站点关联文件、系统的“打开支持的链接”选项，以及聊天客户端是否强制使用内置浏览器。未安装 APK 时仍可在网页完成创作。

## 作者数据和升级

- 网页使用同一作者会话和后端操作。登录过期需重新登录。服务端校验修订，保存失败应保留输入，结果不明时核对回执。关闭进程前请确认已保存，未提交的草稿恢复取决于页面会话。
- 新链接进入已运行的应用时复用网页离开确认。系统返回先处理浮层，再返回历史。无上一页且有草稿时会提示先保存。外部站点通过系统浏览器打开。
- 图片和音频使用系统选择器。Markdown 和 HTML 经网页校验后，通过[限定来源的主框架通信](https://developer.android.com/develop/ui/views/layout/webapps/native-api-access-jsbridge)传输，应用核对长度、顺序及 SHA-256 后用[系统文件选择器](https://developer.android.com/training/data-storage/shared/documents-files)保存。机器故事包仍由工作区命令行导出。
- 发布新版时递增 versionCode 和 versionName，使用原应用 ID 和个人证书签名。需要回退时用上一个已验证的源版本和更高的 versionCode 重新构建，保留服务器端备份。更换证书时先规划签名迁移及关联文件更新。
- 排障时核对工作区的 HTTPS 证书、代理 Host、网页构建和系统 WebView 版本。应用拒绝无效证书。网络不可用时保留当前页，主页面加载失败可重新连接。

## 在线版与可选增强版

默认构建仅提供在线工作台。在构建机上设置 `STH_ANDROID_EXTRAS=true` 后，增强版才会编译收文、快记和通知代码。两种构建共用应用 ID，升级前先确认没有待提交的速记。设置版本时使用递增的 `STH_VERSION_CODE` 正整数和 `STH_VERSION_NAME` 三段数字版本。

- 安装增强版并打开一次后，可长按图标选[速记](https://developer.android.com/develop/ui/views/launch/shortcuts/creating-shortcuts)，或从其他应用[分享纯文本](https://developer.android.com/training/sharing/receive)到 Sth。先编辑再确认，取消不会写入。网页无法连接时还有离线速记入口。
- 只暂存已确认的新增速记。每条最多 10 万个 UTF-16 单元，每个域名最多 100 条。本机应用私有目录按域名隔离，文件内容为明文，不参加系统备份。卸载或清除数据会丢失待提交内容。请避免在仍有待提交数据时更换域名、切换到在线版或重装。
- 登录后在前台自动补交。应用启动、回到前台、网络恢复及每 30 秒检查队列。先查原 stepId 对应的回执，未找到时再沿用该 stepId 创建。服务端返回的正文与原文匹配后才移除本机副本。仅适用于新增记录，既有稿件仍需联网。
- 在任务页主动开启[系统通知](https://developer.android.com/develop/ui/views/notifications/notification-permission)。应用在前台比较最近 50 项任务的状态，变化时发送不含作品或任务名称的提醒。关闭进程后不会后台轮询。
- 增强版可额外设置 `STH_ANDROID_LOCK=true`。启用后使用系统[生物识别或锁屏凭据](https://developer.android.com/reference/android/hardware/biometrics/BiometricPrompt.Builder)解锁，切到后台后再次验证。需预先设置设备锁屏密码。应用锁独立于工作区登录。

```sh
STH_ANDROID_EXTRAS=true STH_ANDROID_LOCK=true STH_ANDROID_ORIGIN=https://workspace.example.invalid ./gradlew :app:assembleDebug :app:testDebugUnitTest :app:lintDebug
node --test check-links.test.mjs
```

部署正式关联文件后，在设置了 `STH_ANDROID_ORIGIN` 环境变量的终端运行 `node apk-info.mjs app/build/outputs/apk/release/app-release.apk --check-links`。检查会从同一份 APK 提取域名、包名和签名证书，核对自动验证配置，再访问对应站点。域名不匹配、跳转、错误的响应类型、包名或指纹都会导致失败。单独运行 `check-links.mjs` 仅比较网站与本地 JSON，无法确认 APK 实际绑定的主机。通过后仍要在手机上执行系统验证。

## 验收记录

2026-12-12 在隔离的 Android 16 ARM 模拟器、系统 WebView 133 和临时 HTTPS 工作区上验证。调试包单独注入测试证书和本机 8443 端口，仅供模拟器使用。显式指定调试包打开第 1 版链接，经登录读到历史正文。保存 Markdown 后读回文件，核对标题、修订和正文。运行中打开最新版，调起键盘编辑、收起后恢复导航，独立 HTTPS 客户端可读回第 4 版及不变的第 1 版。

2026-12-13 在同一隔离模拟器验证增强版。分享纯文本后断网保存，强制停止应用，再联网冷启动登录，先查回执再创建，首页可见一条新记录，待提交数回到零。调试签名从版本号 2 覆盖安装到 3 保留会话和内容。已检查动态快捷方式、任务状态变化触发系统通知、未设置锁屏时拒绝进入。尚未验证实际生物识别解锁。标准版编译时排除增强版入口和权限。

同日用增强调试包复测横竖屏和进程重建。速记修改后按返回，选继续编辑可保留输入。横屏键盘展开时正文和保存按钮仍可见。回到桌面再终止后台进程，从最近任务恢复后能读到未确认的速记，队列仍为空。断网确认并旋转，队列中只有一项。重连登录后按正文查询，工作区有一条对应记录，队列归零。确认时生成的 stepId 随页面状态恢复，同一次确认重放时不会新建另一个编号。

用相同方式恢复工作台，第 1 版链接和只读状态都保留。再打开最新版，在页面持有第 2 版时通过独立 API 请求将服务器端改到第 3 版。键盘输入触发自动保存后返回冲突，界面保留本地输入，独立读回的第 3 版正文没有变化。上述结果只覆盖 Android 保存了任务状态的情形，不能保证强制停止、清除任务或系统丢弃状态后恢复未确认的输入。

尚未验证正式域名自动唤起、个人签名升级、真机中文输入法和相册上传。正式发布前还需在实际设备上复测重连、长时间切后台、旋转、并发改稿和从真实助手链接进入。
