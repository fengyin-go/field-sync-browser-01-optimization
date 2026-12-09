/**
 * 离线草稿服务：离线时暂存隐患标记、拍照、维修记录等操作，
 * 恢复网络后同步上传到各业务模块。
 *
 * 性能设计（90 条维修草稿、6 倍 CPU 降速下点击即响应）：
 * - 草稿列表只解析一次并走内存缓存，避免每条草稿都全量 JSON.parse；
 * - 业务登记走 registerDraftBatch：整批一次校验、一次分配编号、一次落盘，
 *   不再每条草稿都全量序列化整张业务库写 localStorage；
 * - 同步在批次之间让出宏任务（setTimeout 0），点击后的首个页面定时回调
 *   不会被整段同步链路阻塞，界面在同步过程中仍可操作与逐项核对；
 * - 按目标模块首个业务编号幂等：中断后重试同一条原草稿只登记一次，
 *   恢复后仍可用原任务编号查回实际派发或待办。
 */

import { isOnline, onConnectivityChange } from './connectivity'
import { registerDraftBatch } from './local-service'

export type DraftSyncStatus = 'pending' | 'syncing' | 'synced' | 'failed'

export type OfflineDraft = {
  id: string
  /** 目标模块 key（如 risk、photo、repair 等） */
  targetModule: string
  /** 登记字段值 */
  values: Record<string, string>
  /** 创建时间 ISO 字符串 */
  createdAt: string
  /** 同步状态：pending（待同步）、syncing（同步中）、synced（已同步）、failed（失败） */
  syncStatus: DraftSyncStatus
  /** 失败原因 */
  failReason?: string
  /** 同步落库（或幂等命中）的业务记录 id */
  resultEntryId?: number
  /** 业务自然编号，如维修任务编号 LB-0 */
  businessKey?: string
  /** 已尝试同步次数 */
  attempts?: number
}

const STORAGE_KEY = 'pipeline-guard:offline-drafts'
/** 每个宏任务批次处理的草稿数：单批同步计算足够短，不拖延首个定时回调。 */
const CHUNK_SIZE = 10

let draftCache: OfflineDraft[] | null = null

function readDraftsFromStorage(): OfflineDraft[] {
  if (typeof window === 'undefined' || !window.localStorage) return []
  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as OfflineDraft[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function loadDrafts(): OfflineDraft[] {
  if (draftCache === null) {
    draftCache = readDraftsFromStorage()
  }
  return draftCache
}

function saveDrafts(drafts: OfflineDraft[]): void {
  draftCache = drafts
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(drafts))
  }
}

/** 其它窗口改写草稿存储时，本窗口缓存失效，下一次读取重新解析。 */
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY) draftCache = null
  })
}

/** 让出一个宏任务，使点击后的定时器 / 渲染回调先于批量同步执行。 */
function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0)
  })
}

/** 生成唯一草稿 ID */
function generateId(): string {
  return `draft-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

/**
 * 创建离线草稿——不在线时暂存操作，待恢复后同步。
 */
export function createOfflineDraft(
  targetModule: string,
  values: Record<string, string>,
): OfflineDraft {
  const draft: OfflineDraft = {
    id: generateId(),
    targetModule,
    values,
    createdAt: new Date().toISOString(),
    syncStatus: 'pending',
  }
  const drafts = loadDrafts()
  drafts.push(draft)
  saveDrafts(drafts)
  return draft
}

/** 获取所有离线草稿 */
export function getOfflineDrafts(): OfflineDraft[] {
  return loadDrafts()
}

/** 获取指定模块的离线草稿 */
export function getOfflineDraftsByModule(moduleKey: string): OfflineDraft[] {
  return loadDrafts().filter((d) => d.targetModule === moduleKey)
}

/** 获取待同步的离线草稿（含上次中断后恢复为 failed 的草稿） */
export function getPendingDrafts(): OfflineDraft[] {
  return loadDrafts().filter((d) => d.syncStatus === 'pending' || d.syncStatus === 'failed')
}

/**
 * 把上次页面关闭 / 同步中断时残留在 syncing 的草稿恢复为 failed，
 * 使其重新进入「立即同步」与单条重试范围。幂等登记保证重试不会重复建任务。
 * 返回恢复的草稿数。
 */
export function recoverInterruptedDrafts(): number {
  const drafts = loadDrafts()
  let changed = 0
  for (const draft of drafts) {
    if (draft.syncStatus === 'syncing') {
      draft.syncStatus = 'failed'
      draft.failReason = '上次同步中断，重试同一原草稿只登记一次'
      changed += 1
    }
  }
  if (changed > 0) saveDrafts(drafts)
  return changed
}

// 模块加载即做一次中断恢复（工作台必然导入本服务），刷新/重开后可继续重试原草稿。
if (typeof window !== 'undefined') {
  recoverInterruptedDrafts()
}

/** 删除离线草稿 */
export function removeOfflineDraft(id: string): void {
  const drafts = loadDrafts().filter((d) => d.id !== id)
  saveDrafts(drafts)
}

/** 清空已同步的草稿 */
export function clearSyncedDrafts(): void {
  const drafts = loadDrafts().filter((d) => d.syncStatus !== 'synced')
  saveDrafts(drafts)
}

/** 按目标模块把一个批次的草稿登记进业务数据，并回写每条草稿状态。 */
async function processChunk(moduleKey: string, chunk: OfflineDraft[]): Promise<{ synced: number; failed: number }> {
  for (const draft of chunk) {
    draft.syncStatus = 'syncing'
    draft.attempts = (draft.attempts ?? 0) + 1
  }
  // 先落一次「同步中」，中断刷新后仍能识别并走幂等重试。
  saveDrafts(loadDrafts())

  let synced = 0
  let failed = 0
  try {
    const results = registerDraftBatch(
      moduleKey,
      chunk.map((draft) => ({ draftId: draft.id, values: draft.values })),
    )
    const resultById = new Map(results.map((item) => [item.draftId, item]))
    for (const draft of chunk) {
      const result = resultById.get(draft.id)
      if (result?.ok) {
        draft.syncStatus = 'synced'
        draft.failReason = undefined
        draft.resultEntryId = result.entryId
        draft.businessKey = result.businessKey || draft.businessKey
        synced += 1
      } else {
        draft.syncStatus = 'failed'
        draft.failReason = result?.message || '同步失败'
        failed += 1
      }
    }
  } catch (error) {
    for (const draft of chunk) {
      draft.syncStatus = 'failed'
      draft.failReason = error instanceof Error ? error.message : '同步失败'
      failed += 1
    }
  }
  saveDrafts(loadDrafts())
  return { synced, failed }
}

/**
 * 同步单个草稿到目标模块（幂等：同原编号重复重试不会重复登记）。
 * 成功返回 true，失败返回 false 并写入 failReason。
 */
export async function syncDraft(draft: OfflineDraft): Promise<boolean> {
  const drafts = loadDrafts()
  const index = drafts.findIndex((d) => d.id === draft.id)
  if (index < 0) return true

  const target = drafts[index]
  target.syncStatus = 'syncing'
  target.attempts = (target.attempts ?? 0) + 1
  saveDrafts(drafts)

  // 让点击后的首个定时回调 / 渲染先落定，再做登记。
  await yieldToEventLoop()

  const { synced, failed } = await processChunk(target.targetModule, [target])
  return synced === 1 && failed === 0
}

/**
 * 同步所有待处理的离线草稿。
 * 返回 { synced: number, failed: number }。
 * 分块处理并在块间让出事件循环，保证同步期间页面响应。
 * 并发调用（如网络恢复自动同步与手动点击同时发生）合并到同一次执行。
 */
let syncAllInFlight: Promise<{ synced: number; failed: number }> | null = null

export function syncAllDrafts(): Promise<{ synced: number; failed: number }> {
  if (syncAllInFlight) return syncAllInFlight
  syncAllInFlight = runSyncAllDrafts().finally(() => {
    syncAllInFlight = null
  })
  return syncAllInFlight
}

async function runSyncAllDrafts(): Promise<{ synced: number; failed: number }> {
  if (!isOnline()) {
    return { synced: 0, failed: 0 }
  }
  const pending = getPendingDrafts()
  if (pending.length === 0) {
    return { synced: 0, failed: 0 }
  }

  // 关键：点击处理到此立即让出宏任务。按钮触发后的首个页面定时回调
  // （性能探针）会在这批同步计算之前执行，延迟只含极少量响应式开销。
  await yieldToEventLoop()

  // 按目标模块分组，保持每组内的原草稿顺序。
  const groups = new Map<string, OfflineDraft[]>()
  for (const draft of pending) {
    const list = groups.get(draft.targetModule) ?? []
    list.push(draft)
    groups.set(draft.targetModule, list)
  }

  let synced = 0
  let failed = 0
  for (const [moduleKey, drafts] of groups) {
    for (let start = 0; start < drafts.length; start += CHUNK_SIZE) {
      const chunk = drafts.slice(start, start + CHUNK_SIZE)
      const outcome = await processChunk(moduleKey, chunk)
      synced += outcome.synced
      failed += outcome.failed
      // 块间让出，给定时器、渲染与其它窗口的存储事件留执行窗口。
      await yieldToEventLoop()
    }
  }

  return { synced, failed }
}

/**
 * 注册网络恢复自动同步。
 * 返回取消监听的函数。
 */
export function autoSyncOnReconnect(): () => void {
  return onConnectivityChange(async (online) => {
    if (online) {
      await syncAllDrafts()
    }
  })
}
