import type { ActionResult, EntryRow } from '@/data/types'
import { applyAcceptanceWriteback, checkReceiptAcceptance } from './repair-link'

export const MODULE = 'repair_result'
export const ENTITY = '维修回执'
export const NAME = '维修回执'
export const OPERATION_TERM = "验收回执"
export const FIELDS = ["任务编号", "维修日期", "维修内容", "验收结论", "登记编号", "负责人", "生效版本", "备注说明", "派发编号", "检测依据", "依据状态", "派发状态", "验收状态"]
export const REQUIRED_FIELDS = ["任务编号", "维修日期", "维修内容"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"验收回执": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

/**
 * 验收前按维修任务原编号核对：实际派发是否生效、当时的腐蚀检测依据是否冻结。
 * 已生效派发凭原检测验收（即使检测后来在另一窗口被撤回）；
 * 未生效 / 待检测的维修，回执不能验收并返回具体原因。
 */
export function crossCheck(_key: string, row: EntryRow, action: string): ActionResult | null {
  if (action !== '验收回执') return null
  return checkReceiptAcceptance(row)
}

/** 验收通过后，把验收状态对齐回维修任务。 */
export function afterAction(_key: string, row: EntryRow, action: string): void {
  if (action !== '验收回执') return
  applyAcceptanceWriteback(row)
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
