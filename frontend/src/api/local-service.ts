import { MODULE_BY_KEY } from '@/data/modules'
import { allRows, listRows, resetRows, saveRows } from '@/data/local-store'
import type { ActionResult, EntryRow, ModuleMeta, OverviewResult, PageResult } from '@/data/types'
import { domainFor } from '@/domain'

// 会写进数据的「往回走」动作：命中就把这条记录标成异常态，看板上能一眼看出来。
const NEGATIVE_ACTIONS = ['撤回', '撤销', '作废', '拒绝', '驳回', '停用', '忽略', '下线', '回滚']

/** 领域模块在通用流转之外提供的可选钩子。 */
type DomainHooks = {
  validate: (values: Record<string, string>) => string[]
  actionTarget: (action: string) => string | undefined
  crossCheck?: (key: string, row: EntryRow, action: string) => ActionResult | null
  afterAction?: (key: string, row: EntryRow, action: string) => void
}

export function moduleMeta(key: string): ModuleMeta {
  const meta = MODULE_BY_KEY.get(key)
  if (!meta) {
    throw new Error(`没有登记名为 ${key} 的业务模块`)
  }
  return meta
}

export function filterRows(rows: EntryRow[], filters: Record<string, string>): EntryRow[] {
  const pairs = Object.entries(filters).filter(([, value]) => value.trim() !== '')
  if (pairs.length === 0) {
    return rows
  }
  return rows.filter((row) =>
    pairs.every(([field, value]) => String(row[field] ?? '').includes(value.trim())),
  )
}

export function listEntries(key: string, filters: Record<string, string> = {}): PageResult {
  const matched = filterRows(listRows(key), filters)
  return { items: matched, total: matched.length, page: 1, size: matched.length }
}

export function createEntry(key: string, values: Record<string, string>): ActionResult {
  const meta = moduleMeta(key)
  const missing = domainFor(key).validate(values)
  if (missing.length) {
    return { ok: false, message: `缺少必填字段：${missing.join('、')}` }
  }
  const rows = listRows(key)
  const id = Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
  const entry: EntryRow = {
    id,
    ...Object.fromEntries(meta.fields.map((field) => [field, values[field]?.trim() ?? ''])),
    status: meta.statuses[0],
    pending: true,
    abnormal: false,
  }
  saveRows(key, [...rows, entry])
  return { ok: true, message: `${meta.entity}已登记` }
}

export type DraftBatchItem = {
  /** 离线草稿 id，用于把逐条结果映射回草稿状态 */
  draftId: string
  values: Record<string, string>
}

export type DraftBatchResult = {
  draftId: string
  ok: boolean
  /** 落库（或幂等命中）的业务记录 id */
  entryId?: number
  /** 业务自然编号，如维修任务编号 LB-0 */
  businessKey?: string
  message?: string
}

/**
 * 离线草稿批量登记：
 * - 整个批次只做一次校验、一次 id 分配、一次 localStorage 落盘，
 *   避免 90 条草稿逐条全量序列化造成的同步阻塞；
 * - 按模块首个业务编号（维修任务即「任务编号」）做幂等：
 *   同步中断后重试同一条原草稿时，若原编号记录已存在则直接查回复用，
 *   不会重复登记，任务数量保持准确。
 */
export function registerDraftBatch(key: string, items: DraftBatchItem[]): DraftBatchResult[] {
  const meta = moduleMeta(key)
  const naturalField = meta.fields[0]
  const rows = listRows(key)

  const existingByKey = new Map<string, EntryRow>()
  for (const row of rows) {
    const code = String(row[naturalField] ?? '').trim()
    if (code && !existingByKey.has(code)) existingByKey.set(code, row)
  }

  const nextRows = [...rows]
  let nextId = Math.max(0, ...rows.map((row) => Number(row.id) || 0))
  const batchKeys = new Map<string, EntryRow>()
  const results: DraftBatchResult[] = []

  for (const item of items) {
    const values = item.values ?? {}
    const missing = domainFor(key).validate(values)
    const businessKey = String(values[naturalField]?.trim() ?? '')

    if (missing.length > 0) {
      results.push({ draftId: item.draftId, ok: false, message: `缺少必填字段：${missing.join('、')}` })
      continue
    }

    const reused =
      (businessKey ? existingByKey.get(businessKey) : undefined) ??
      (businessKey ? batchKeys.get(businessKey) : undefined)
    if (reused) {
      // 原草稿重试：原任务编号已查回当时的记录，只记一次。
      results.push({ draftId: item.draftId, ok: true, entryId: Number(reused.id), businessKey })
      continue
    }

    nextId += 1
    const entry: EntryRow = {
      id: nextId,
      ...Object.fromEntries(meta.fields.map((field) => [field, values[field]?.trim() ?? ''])),
      status: meta.statuses[0],
      pending: true,
      abnormal: false,
    }
    nextRows.push(entry)
    if (businessKey) {
      existingByKey.set(businessKey, entry)
      batchKeys.set(businessKey, entry)
    }
    results.push({ draftId: item.draftId, ok: true, entryId: nextId, businessKey })
  }

  // 即使全部命中幂等也写一次（无新增时内容等价）；有新增时整批一次落盘。
  saveRows(key, nextRows)
  return results
}

export function runAction(key: string, id: number, action: string): ActionResult {
  const meta = moduleMeta(key)
  const target = domainFor(key).actionTarget(action)
  if (!target) {
    return { ok: false, message: `${meta.entity}没有登记「${action}」这个动作` }
  }
  const rows = listRows(key)
  const index = rows.findIndex((row) => Number(row.id) === id)
  if (index < 0) {
    return { ok: false, message: `没有找到编号为 ${id} 的${meta.entity}` }
  }
  // 跨模块约束：遍历所有 hold 规则
  for (const hold of meta.hold) {
    if (action !== hold.action) continue
    const linkValue = rows[index][hold.match_field]
    if (!linkValue && linkValue !== 0) {
      return { ok: false, message: hold.message }
    }
    const sourceRows = listRows(hold.source)
    if (hold.check_mode === 'exists') {
      const found = sourceRows.some(
        (row) => String(row[hold.match_field]) === String(linkValue) && row.status === hold.source_status,
      )
      if (!found) {
        return { ok: false, message: hold.message }
      }
    } else if (hold.check_mode === 'missing') {
      const hasUnresolved = sourceRows.some(
        (row) => String(row[hold.match_field]) === String(linkValue) && row.status !== hold.source_status,
      )
      if (!hasUnresolved) {
        return { ok: false, message: hold.message }
      }
    } else {
      const blocked = sourceRows.some(
        (row) => String(row[hold.match_field]) === String(linkValue) && row.status === hold.source_status,
      )
      if (blocked) {
        return { ok: false, message: hold.message }
      }
    }
  }

  // 领域层跨模块校验（如维修任务→腐蚀检测联动、回执验收核对）
  const domainModule = domainFor(key) as unknown as DomainHooks
  const crossResult = domainModule.crossCheck ? domainModule.crossCheck(key, rows[index], action) : null
  if (crossResult) {
    // 拦截时领域层可要求落盘状态补丁（如派发资格不足 → 待检测 + 具体原因）。
    if (!crossResult.ok && crossResult.patch) {
      persistActionPatch(key, id, crossResult.patch)
    }
    return crossResult
  }
  const lastStatus = meta.statuses[meta.statuses.length - 1]
  const updated: EntryRow = {
    ...rows[index],
    status: target,
    pending: target !== lastStatus && target !== '已确认',
    abnormal: NEGATIVE_ACTIONS.some((verb) => action.startsWith(verb)),
  }
  const next = [...rows]
  next[index] = updated
  saveRows(key, next)
  // 动作成功后的领域副作用（如派发结果回写维修回执、验收状态对齐）。
  domainModule.afterAction?.(key, updated, action)
  return { ok: true, message: `${meta.entity}已${action}，当前状态「${target}」` }
}

/** 把领域拦截结果附带的状态补丁落盘到指定记录。 */
function persistActionPatch(key: string, id: number, patch: Record<string, string | number | boolean>): void {
  const current = listRows(key)
  const index = current.findIndex((row) => Number(row.id) === id)
  if (index < 0) return
  const patched: EntryRow = { ...current[index], ...patch }
  const next = [...current]
  next[index] = patched
  saveRows(key, next)
}

export function resetModule(key: string): PageResult {
  resetRows(key)
  return listEntries(key)
}

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value)
  if (/^[=+@-]/.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

export function exportEntries(
  key: string,
  filters: Record<string, string> = {},
): { filename: string; content: string } {
  const meta = moduleMeta(key)
  const header = ['id', ...meta.fields, 'status']
  const lines = [header.map(csvCell).join(',')]
  for (const row of filterRows(listRows(key), filters)) {
    lines.push([row.id, ...meta.fields.map((field) => row[field] ?? ''), row.status].map(csvCell).join(','))
  }
  return { filename: `${meta.key}.csv`, content: `\uFEFF${lines.join('\n')}` }
}

export function downloadEntries(key: string, filters: Record<string, string> = {}): void {
  const { filename, content } = exportEntries(key, filters)
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}

export function loadOverview(): OverviewResult {
  const rows = allRows()
  const modules = [...MODULE_BY_KEY.values()].map((meta) => {
    const entries = rows[meta.key] ?? []
    return {
      name: meta.name,
      created: entries.length,
      pending: entries.filter((row) => row.pending).length,
      abnormal: entries.filter((row) => row.abnormal).length,
    }
  })
  const cards = [
    { label: '业务模块', value: modules.length },
    { label: '登记总量', value: modules.reduce((sum, item) => sum + item.created, 0) },
    { label: '待处理', value: modules.reduce((sum, item) => sum + item.pending, 0) },
    { label: '异常量', value: modules.reduce((sum, item) => sum + item.abnormal, 0) },
  ]
  return { cards, modules }
}
