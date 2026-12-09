// 设置与连接页的状态与动作。组件只读这里的状态、调这里的动作。
// 连接管理走独立 REST（rest.ts），不是 invoke 业务操作；页面离开或整体重载时换掉序号即可作废在途响应。
import { reactive } from 'vue'
import { ApiError, describe, issueCode, listConnections, mediaProviderStatus, revokeConnection } from './rest'
import type { Connection, MediaProviderStatus, PairingCode } from './rest'

export const SETTINGS = reactive({
  /** 有效连接与撤销记录 */
  connections: [] as Connection[],
  connectionsState: 'idle' as 'idle' | 'loading' | 'ready' | 'error',
  connectionsError: '',
  /** 媒体供应商状态 */
  media: null as MediaProviderStatus | null,
  mediaState: 'idle' as 'idle' | 'loading' | 'ready' | 'error',
  mediaError: '',
  /** 最近一次生成的配对码；重复生成会使旧码失效，由后端保证 */
  code: null as PairingCode | null,
  codePending: false,
  codeError: '',
  /** 每条已生成码各自记「已失效」提示；key 是 code 本身 */
  codeStale: {} as Record<string, boolean>,
  /** 正在等待确认撤销的连接；连接对象本身保留，确认框关闭后才清 */
  revokeTarget: null as Connection | null,
  revoking: false,
  revokeError: '',
  /** 已成功撤销、正在等界面提示撤下的连接 id（防重复提交用） */
  revokedOk: {} as Record<string, boolean>,
  /** 复制反馈：'ok' 已复制，'fallback' 剪贴板不可用、改成可全选文本 */
  copied: '' as '' | 'ok' | 'fallback',
})

/** 每次页面进入取一个号；在途响应回来时号变了就只写缓存，不再改当前页面 */
let seq = 0
export function enterSettings() { return ++seq }
const superseded = (mine: number) => mine !== seq

export async function loadConnections(mine = seq, silent = false) {
  if (!silent) {
    SETTINGS.connectionsState = 'loading'
    SETTINGS.connectionsError = ''
  }
  try {
    const { items } = await listConnections()
    if (superseded(mine)) return
    SETTINGS.connections = items
    SETTINGS.connectionsState = 'ready'
    SETTINGS.connectionsError = ''
  } catch (error) {
    if (superseded(mine)) return
    SETTINGS.connectionsState = 'error'
    SETTINGS.connectionsError = describe(error)
  }
}

export async function loadMedia(mine = seq) {
  SETTINGS.mediaState = 'loading'
  SETTINGS.mediaError = ''
  try {
    const status = await mediaProviderStatus()
    if (superseded(mine)) return
    SETTINGS.media = status
    SETTINGS.mediaState = 'ready'
  } catch (error) {
    if (superseded(mine)) return
    SETTINGS.mediaState = 'error'
    SETTINGS.mediaError = describe(error)
  }
}

export async function generateCode(mine = seq) {
  if (SETTINGS.codePending) return
  SETTINGS.codePending = true
  SETTINGS.codeError = ''
  SETTINGS.copied = ''
  try {
    const fresh = await issueCode()
    if (superseded(mine)) return
    // 旧码从这一刻起失效：把上一条码标成已失效，提示作者旧命令不能再用
    if (SETTINGS.code && SETTINGS.code.code !== fresh.code) SETTINGS.codeStale[SETTINGS.code.code] = true
    SETTINGS.code = fresh
  } catch (error) {
    if (superseded(mine)) return
    SETTINGS.codeError = describe(error)
  } finally {
    if (!superseded(mine)) SETTINGS.codePending = false
    else SETTINGS.codePending = false
  }
}

export function askRevoke(connection: Connection) {
  if (SETTINGS.revoking) return
  SETTINGS.revokeError = ''
  SETTINGS.revokeTarget = connection
}

export async function confirmRevoke(mine = seq) {
  const target = SETTINGS.revokeTarget
  if (!target || SETTINGS.revoking) return
  SETTINGS.revoking = true
  SETTINGS.revokeError = ''
  try {
    await revokeConnection(target.connectionId)
    if (superseded(mine)) return
    SETTINGS.revokedOk[target.connectionId] = true
    SETTINGS.revokeTarget = null
    await loadConnections(mine, true)
  } catch (error) {
    if (superseded(mine)) return
    SETTINGS.revokeError = describe(error)
    // 已经不在列表里的连接视为撤销完成，关掉确认框并刷新
    if (error instanceof ApiError && error.status === 404) {
      SETTINGS.revokeTarget = null
      await loadConnections(mine, true)
    }
  } finally {
    SETTINGS.revoking = false
  }
}

export function cancelRevoke() {
  if (SETTINGS.revoking) return
  SETTINGS.revokeTarget = null
  SETTINGS.revokeError = ''
}
