# Sth 接口文档：保存并修改一条资料

这篇带你做一件完整的小事：**保存“渡船末班是晚上十点”，改成十一点，再确认十点的旧版本还在。** 不需要先了解 Sth 的全部接口。

接口是程序使用 Sth 的入口。你在网页上点“保存”，网页会向后端发请求；这里我们自己发请求，并检查后端返回的内容。以后用 Pytest 做接口自动化，做的也是这件事，只是把操作和检查交给脚本重复执行。

对应的业务需求在 [需求文档第 1 节](REQUIREMENTS.md#1-先从最小的一件事开始保存一条设定资料)。以下命令适用于 **PowerShell 7、Node.js 24.15+**，并假定这个项目已安装依赖。

## 1. 启动一个专门练习用的 Sth

先开一个 PowerShell 终端，执行下面整段命令。它会给练习分配一个新的数据目录和一个空闲端口。这个终端保持运行。

```powershell
Set-Location F:\Project\Sth
$env:STH_DATA_DIR = Join-Path $env:TEMP ("sth-learning-" + [guid]::NewGuid().ToString('N'))
$env:STH_PORT = '0'
$env:STH_CONTAINER = '0'
$env:STH_PUBLIC_ORIGIN = ''
$env:STH_LAN_ORIGIN = ''
$env:STH_WEB_PASSWORD = ''
$env:STH_BIND_ADDRESS = '127.0.0.1'
node src/main.ts
```

这些设置让本次练习的数据单独保存，并且只从本机访问。这里只练接口，直接启动后端即可。若报缺少依赖，先在仓库目录执行 `npm ci`，然后重新运行上面的命令。

启动成功会打印 `Sth ready at http://127.0.0.1:某个端口`。复制其中的完整地址。

再开**第二个 PowerShell 7 终端**，执行：

```powershell
$sthUrl = (Read-Host '粘贴 Sth ready at 后面的完整地址').Trim().TrimEnd('/')
Invoke-RestMethod "$sthUrl/api/health"
```

返回里看到 `name` 为 `Sth`、`status` 为 `ok`，就说明这个练习服务能访问了。接下来的命令都按顺序放在第二个终端执行，因为后一步会使用前一步保存的变量。

## 2. 保存第一条资料

我们要存三项内容：类型是“设定”，标题是“北港渡船”，正文是“北港渡船的末班时间是晚上十点。”。

先看请求长什么样。下面是 JSON，它用“字段名: 值”表示要传给后端的数据；这是解释格式的例子，下一段才是直接执行的命令。

```json
{
  "operationId": "source.create",
  "stepId": "本次请求的唯一编号",
  "input": {
    "kind": "setting",
    "title": "北港渡船",
    "body": "北港渡船的末班时间是晚上十点。"
  }
}
```

外层三个字段各负责一件事：

| 字段 | 在这个例子里是什么意思 |
| --- | --- |
| `operationId` | 告诉 Sth 要做什么。`source.create` 就是“创建资料” |
| `stepId` | 给这一次请求一个唯一编号，方便之后查它是否成功。下面的命令会自动生成 |
| `input` | 这次操作真正要用的数据，也就是类型、标题和正文 |

`kind: "setting"` 表示设定资料，`title` 是标题，`body` 是正文。

现在执行：

```powershell
$sthCreateStep = [guid]::NewGuid().ToString()
$sthCreateBody = @{
    operationId = 'source.create'
    stepId = $sthCreateStep
    input = @{
        kind = 'setting'
        title = '北港渡船'
        body = '北港渡船的末班时间是晚上十点。'
    }
} | ConvertTo-Json -Depth 10

$sthCreated = Invoke-RestMethod -Method Post -Uri "$sthUrl/api/web/invoke" -ContentType 'application/json; charset=utf-8' -Body $sthCreateBody
$sthSourceId = $sthCreated.result.sourceId
$sthCreated | ConvertTo-Json -Depth 10
```

`ConvertTo-Json` 把 PowerShell 里的数据转成上面那种 JSON 格式。`Invoke-RestMethod` 负责把请求发出去。

返回内容大致如下，资料编号会由程序生成：

```json
{
  "operationId": "source.create",
  "stepId": "本次实际生成的请求编号",
  "replayed": false,
  "result": {
    "sourceId": "实际生成的资料编号",
    "revision": 1,
    "kind": "setting",
    "title": "北港渡船",
    "body": "北港渡船的末班时间是晚上十点。",
    "projectIds": [],
    "href": "/sources/实际生成的资料编号?revision=1"
  }
}
```

先看 `result` 里的三个值：

- `sourceId` 是**这条资料的编号**，后续读取和修改靠它找到同一条资料。命令已把它存入 `$sthSourceId`。
- `revision` 是**内容版本号**，现在是第 1 版。
- `body` 是**保存的正文**，应该和你输入的一样。

`projectIds: []` 表示这条资料暂时没有关联作品。`href` 是网页里的详情地址，指向这次保存的具体版本。`replayed` 先记住：`false` 表示这是本次新执行的结果；第 7 节再用到它。

## 3. 重新读取，检查是否真的存住了

下一次请求改用 `source.read`，并把刚才得到的资料编号传进去：

```powershell
$sthReadBody = @{
    operationId = 'source.read'
    stepId = [guid]::NewGuid().ToString()
    transient = $true
    input = @{ sourceId = $sthSourceId }
} | ConvertTo-Json -Depth 10

$sthRead = Invoke-RestMethod -Method Post -Uri "$sthUrl/api/web/invoke" -ContentType 'application/json; charset=utf-8' -Body $sthReadBody
$sthRead.result | Format-List sourceId, revision, title, body
```

这次是一次新查询，所以重新生成 `stepId`。`transient = $true` 表示不保存这次查询的回执；后续重新查询时仍使用新编号。回执是一次成功操作留下的结果记录，第 7 节会具体演示。

**检查结果：**资料编号应与刚才相同，版本是 `1`，正文仍然是“晚上十点”。创建请求返回成功以后再独立读取一次，才能检查保存的数据是否符合预期。

## 4. 把十点改成十一点

修改使用 `source.revise`，意思是“修订资料”：

```powershell
$sthReviseBody = @{
    operationId = 'source.revise'
    stepId = [guid]::NewGuid().ToString()
    input = @{
        sourceId = $sthSourceId
        expectedRevision = $sthRead.result.revision
        body = '北港渡船的末班时间是晚上十一点。'
    }
} | ConvertTo-Json -Depth 10

$sthRevised = Invoke-RestMethod -Method Post -Uri "$sthUrl/api/web/invoke" -ContentType 'application/json; charset=utf-8' -Body $sthReviseBody
$sthRevised.result | Format-List sourceId, revision, title, body
```

这里新增的 `expectedRevision` 表示：“我看到的是第几版，我基于这一版来改。”刚才读到第 1 版，所以传的是 `1`。

后端先核对版本还是否为 `1`。如果是，才接受修改，产生第 `2` 版。如果别人已经先修改过，就会拒绝这次保存，避免覆盖别人的改动。

**检查结果：**资料编号不变，版本变成 `2`，正文是“晚上十一点”。本次没有传 `title`，所以标题应仍为“北港渡船”。

## 5. 故意用旧版本保存，看看会发生什么

现在资料已经是第 2 版。我们故意模拟一个还拿着第 1 版的助手，让它把时间改成九点：

```powershell
$sthOldBody = @{
    operationId = 'source.revise'
    stepId = [guid]::NewGuid().ToString()
    input = @{
        sourceId = $sthSourceId
        expectedRevision = 1
        body = '北港渡船的末班时间是晚上九点。'
    }
} | ConvertTo-Json -Depth 10

$sthRejected = Invoke-RestMethod -Method Post -Uri "$sthUrl/api/web/invoke" -ContentType 'application/json; charset=utf-8' -Body $sthOldBody -SkipHttpErrorCheck -StatusCodeVariable sthStatus
$sthStatus
$sthRejected | ConvertTo-Json -Depth 10
```

`-SkipHttpErrorCheck` 让 PowerShell 把错误响应也交给我们查看。它不会让服务跳过检查。`sthStatus` 保存的是 HTTP 状态码，用来说明这次请求成功还是失败。

这里预期得到 **`409`**，返回的 `code` 应是 **`source_revision_conflict`**。意思是“资料已经有更新的版本，这次基于旧版本的保存被拒绝”。

接着，**重新执行第 3 节的整段读取命令**。现在应该读到第 `2` 版和“晚上十一点”。只有错误码正确还不够，还要确认九点没有写进去。

如果你之后确实要改成九点，先读最新内容、决定如何处理差异，再基于最新版本发一个新请求。不能只把版本号加一就盲目重发。

## 6. 找回最早的“晚上十点”

读取时多传一个 `revision: 1`，就能指定读取第 1 版：

```powershell
$sthHistoryBody = @{
    operationId = 'source.read'
    stepId = [guid]::NewGuid().ToString()
    transient = $true
    input = @{ sourceId = $sthSourceId; revision = 1 }
} | ConvertTo-Json -Depth 10

$sthHistory = Invoke-RestMethod -Method Post -Uri "$sthUrl/api/web/invoke" -ContentType 'application/json; charset=utf-8' -Body $sthHistoryBody
$sthHistory.result | Format-List sourceId, revision, title, body
```

**检查结果：**资料编号仍相同，版本是 `1`，正文是“晚上十点”。这只是读取历史，没有把当前资料恢复成第 1 版。再次不指定版本读取时，仍应得到第 2 版的十一点。

## 7. 请求没收到回复，怎么确认有没有保存

设想你点了“保存”，后端已经创建成功，但回复在途中丢了。此时再用一个全新的请求编号创建，可能产生两条重复资料。

Sth 会为成功写入保存一张“回执”，可以理解为凭请求编号查到的执行记录。我们保留了第 2 节的 `$sthCreateStep`，用它查询：

```powershell
$sthReceiptBody = @{
    operationId = 'source.create'
    stepId = $sthCreateStep
} | ConvertTo-Json

$sthReceipt = Invoke-RestMethod -Method Post -Uri "$sthUrl/api/web/receipt" -ContentType 'application/json; charset=utf-8' -Body $sthReceiptBody
$sthReceipt | ConvertTo-Json -Depth 10
```

注意这一次路径是 `/api/web/receipt`。结果应包含原来的资料编号、当时的第 `1` 版和 `replayed: true`。

回执告诉你“那次创建成功了，当时返回的是这些内容”。它不会执行一次新的读取，所以即使资料现在是第 2 版，创建回执里仍然是第 1 版。

还可以原样再发第 2 节保留的创建请求：

```powershell
$sthReplay = Invoke-RestMethod -Method Post -Uri "$sthUrl/api/web/invoke" -ContentType 'application/json; charset=utf-8' -Body $sthCreateBody
$sthReplay | ConvertTo-Json -Depth 10
```

**检查结果：**`replayed` 是 `true`，返回原来的 `sourceId` 和第 `1` 版，不应再新建一条资料。这叫重复请求保护。

记住两个用法：新动作生成新 `stepId`；重试同一次结果不明的动作，保留原 `stepId` 和原输入。换内容却继续用同一个编号，会得到 `409` 和 `operation_step_conflict`。回执暂时查不到，也不能据此认定原请求没有执行；完整处理规则见 [接口详细参考](API_REFERENCE.md)。

这一节使用已经成功的请求来演示回执和重复请求保护，没有实际模拟网络中断。

## 8. 把刚才的过程整理成测试用例

| 用例 | 操作 | 必须检查的结果 |
| --- | --- | --- |
| 创建资料 | 保存十点的正文 | 获得资料编号、第 1 版、正确标题和正文 |
| 保存后读取 | 按资料编号查询 | 读到同一条资料，内容一致 |
| 修改资料 | 基于第 1 版改成十一点 | 第 2 版，编号不变，标题保留 |
| 拒绝旧版本修改 | 基于第 1 版再改成九点 | 409、正确错误码；重新读仍为第 2 版的十一点 |
| 查看历史 | 读取第 1 版 | 仍为十点；当前版本没有改变 |
| 查询原操作回执 | 按创建时的请求编号查询 | 返回创建当时的结果，版本为 1 |
| 重发同一次请求 | 原样重发创建请求 | 返回原编号，`replayed` 为 true，没有重复创建 |

转成自动化测试时，“检查”就是写断言：让程序比较实际结果和上表的预期，不一致就报告失败。例如检查 `result.body` 是否等于完整的十一点正文，而不只是检查 HTTP 返回了 `200`。

练习结束，在第一个终端按 `Ctrl+C` 停止练习服务。新数据目录仍保留着本次资料。

## 9. 要查其他接口时，从这里找

Sth 的业务操作大多发到同一个地址：`POST /api/web/invoke`。创建资料、读取角色、采用稿件，通过不同的 `operationId` 区分。

| 想做什么 | 查哪些操作 |
| --- | --- |
| 创建、读取、修改资料 | `source.create`、`source.read`、`source.revise` |
| 查资料列表、搜索资料 | `source.list`、`source.search` |
| 创建人物 | `character.create` |
| 创建作品 | `project.create` |
| 采用一份场景稿 | `scene.adopt` |
| 确认故事决定 | `decision.confirm` |
| 检查导出的故事数据 | `export.pack.snapshot` |

查某个操作的准确字段，可以在仓库目录执行：

```powershell
Set-Location F:\Project\Sth
node scripts/contract.ts source.revise
```

例如 `source.create` 必填 `kind`、`title`、`body`；`source.revise` 必填 `sourceId`、`expectedRevision`，再带上要改的字段。资料类型可选 `setting`（设定）、`inspiration`（灵感）、`excerpt`（摘录）；标题最多 300 字符，正文最多 100000 字符，不能全为空白。

需要全部字段时查 [业务操作字段参考](api/OPERATIONS.md)。需要远程认证、助手配对、文件传输、任务状态或其他业务的请求例子时查 [接口详细参考](API_REFERENCE.md)。这些内容不用在第一次练习时全部掌握。

本文依据 2026-12-08 本地 `feat/story-pack-canon` 分支（提交 `501bece4`）及当时未提交实现编写。字段以当前操作契约为准，详细记录见 [需求参考](REQUIREMENTS_REFERENCE.md)。
