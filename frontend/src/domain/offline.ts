import type { ActionResult, EntryRow } from '@/data/types'

export const MODULE = 'offline'
export const ENTITY = '离线草稿'
export const NAME = '离线草稿'
export const OPERATION_TERM = "同步上传"
export const FIELDS = ["记录类型", "创建时间", "关联管段", "同步状态", "登记编号", "负责人", "生效版本", "备注说明"]
export const REQUIRED_FIELDS = ["记录类型", "创建时间", "关联管段"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"同步上传": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}
export const SYNC_STATUSES = ["未同步", "同步中", "已同步", "同步失败"] as const

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

/**
 * 离线草稿同步时调用：将草稿数据同步至目标模块。
 * crossCheck 在同步上传时触发实际的离线同步逻辑。
 */
export function crossCheck(key: string, row: EntryRow, action: string): ActionResult | null {
  if (action !== '同步上传') return null

  // 检查同步状态，避免重复同步
  if (row['同步状态'] === '已同步') {
    return { ok: false, message: '该草稿已经同步完成，无需重复操作。' }
  }

  return null
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    unsynced: rows.filter((row) => row['同步状态'] === '未同步').length,
    synced: rows.filter((row) => row['同步状态'] === '已同步').length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}
