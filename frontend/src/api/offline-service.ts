/**
 * 离线草稿服务：离线时暂存隐患标记、拍照、维修记录等操作，
 * 恢复网络后自动同步上传到各业务模块。
 */

import { isOnline, onConnectivityChange } from './connectivity'
import { createEntry as registerEntry } from './local-service'

type OfflineDraft = {
  id: string
  /** 目标模块 key（如 risk、photo、repair 等） */
  targetModule: string
  /** 登记字段值 */
  values: Record<string, string>
  /** 创建时间 ISO 字符串 */
  createdAt: string
  /** 同步状态：pending（待同步）、syncing（同步中）、synced（已同步）、failed（失败） */
  syncStatus: 'pending' | 'syncing' | 'synced' | 'failed'
  /** 失败原因 */
  failReason?: string
}

const STORAGE_KEY = 'pipeline-guard:offline-drafts'

function loadDrafts(): OfflineDraft[] {
  if (typeof window === 'undefined' || !window.localStorage) return []
  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (!raw) return []
  try {
    return JSON.parse(raw) as OfflineDraft[]
  } catch {
    return []
  }
}

function saveDrafts(drafts: OfflineDraft[]): void {
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(drafts))
  }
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

/** 获取待同步的离线草稿 */
export function getPendingDrafts(): OfflineDraft[] {
  return loadDrafts().filter((d) => d.syncStatus === 'pending' || d.syncStatus === 'failed')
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

/**
 * 同步单个草稿到目标模块。
 * 成功返回 true，失败返回 false 并写入 failReason。
 */
export async function syncDraft(draft: OfflineDraft): Promise<boolean> {
  const allDrafts = loadDrafts()
  const index = allDrafts.findIndex((d) => d.id === draft.id)
  if (index < 0) return true

  allDrafts[index].syncStatus = 'syncing'
  saveDrafts(allDrafts)

  try {
    const result = await registerEntry(draft.targetModule, draft.values)
    if (!result.ok) {
      allDrafts[index].syncStatus = 'failed'
      allDrafts[index].failReason = result.message
      saveDrafts(allDrafts)
      return false
    }
    allDrafts[index].syncStatus = 'synced'
    allDrafts[index].failReason = undefined
    saveDrafts(allDrafts)
    return true
  } catch (error) {
    allDrafts[index].syncStatus = 'failed'
    allDrafts[index].failReason = error instanceof Error ? error.message : '同步失败'
    saveDrafts(allDrafts)
    return false
  }
}

/**
 * 同步所有待处理的离线草稿。
 * 返回 { synced: number, failed: number }
 */
export async function syncAllDrafts(): Promise<{ synced: number; failed: number }> {
  if (!isOnline()) {
    return { synced: 0, failed: 0 }
  }
  const pending = getPendingDrafts()
  let synced = 0
  let failed = 0
  for (const draft of pending) {
    const ok = await syncDraft(draft)
    if (ok) synced++
    else failed++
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