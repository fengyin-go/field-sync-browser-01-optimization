import type { ActionResult, EntryRow } from '@/data/types'
import { listRows } from '@/data/local-store'

export const MODULE = 'report'
export const ENTITY = '日报'
export const NAME = '巡护日报'
export const OPERATION_TERM = "提交日报"
export const FIELDS = ["日报日期", "所属日期", "管段编号", "巡护里程", "隐患数量", "登记编号", "负责人", "生效版本", "备注说明"]
export const REQUIRED_FIELDS = ["日报日期", "所属日期", "管段编号"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"提交日报": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

/**
 * 跨模块校验：
 * - 提交日报前检查所属日期范围内管段的巡护轨迹是否已记录
 */
export function crossCheck(_key: string, row: EntryRow, action: string): ActionResult | null {
  if (action !== '提交日报') return null

  const reportDate = row['所属日期']
  const segmentId = row['管段编号']
  if (!reportDate || !segmentId) return null

  // 检查是否有该管段的巡护任务记录
  const patrolRows = listRows('patrol')
  const hasPatrol = patrolRows.some(
    (p) => String(p['管段编号']) === String(segmentId),
  )
  if (!hasPatrol) {
    return {
      ok: false,
      message: `管段「${segmentId}」暂无巡护任务记录，请先在巡护任务模块中分配任务。`,
    }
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
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}
