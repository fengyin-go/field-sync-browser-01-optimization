import type { ActionResult, EntryRow } from '@/data/types'
import { applyDispatchWriteback, checkDispatchGuard } from './repair-link'

export const MODULE = 'repair'
export const ENTITY = '维修任务'
export const NAME = '维修任务'
export const OPERATION_TERM = "派发任务"
export const FIELDS = ["任务编号", "隐患编号", "维修等级", "完成期限", "登记编号", "负责人", "生效版本", "备注说明", "派发编号", "检测依据", "依据状态", "验收状态", "待检测原因"]
export const REQUIRED_FIELDS = ["任务编号", "隐患编号", "维修等级"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回", "待检测"]
export const ACTION_RULES: Record<string, string> = {"派发任务": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

/**
 * 跨模块业务约束校验：
 * 派发维修任务前，必须存在对应管段「已正式生效」的腐蚀检测记录
 * （维修任务→隐患编号→隐患点→所属管段→腐蚀检测.管段编号 追溯）。
 * 检测被撤回或尚未生效时拦截派发，并把任务置为「待检测」、记录具体原因。
 */
export function crossCheck(_key: string, row: EntryRow, action: string): ActionResult | null {
  if (action !== '派发任务') return null
  return checkDispatchGuard(row)
}

/**
 * 动作落盘后的领域副作用：
 * 派发成功即冻结当时的腐蚀检测依据，并把派发结果回写到维修回执工作台，
 * 两边用同一个原任务编号（派发编号）对齐。
 */
export function afterAction(_key: string, row: EntryRow, action: string): void {
  if (action !== '派发任务') return
  applyDispatchWriteback(row)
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
