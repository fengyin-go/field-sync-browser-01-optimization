import type { ActionResult, EntryRow } from '@/data/types'
import { listRows } from '@/data/local-store'

export const MODULE = 'repair'
export const ENTITY = '维修任务'
export const NAME = '维修任务'
export const OPERATION_TERM = "派发任务"
export const FIELDS = ["任务编号", "隐患编号", "维修等级", "完成期限", "登记编号", "负责人", "生效版本", "备注说明"]
export const REQUIRED_FIELDS = ["任务编号", "隐患编号", "维修等级"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"派发任务": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

/**
 * 跨模块业务约束校验：
 * - 派发维修任务前，必须存在对应管段的腐蚀检测记录（维修任务与腐蚀检测联动）
 *   通过 隐患编号→隐患点→所属管段→腐蚀检测.管段编号 追溯关联
 */
export function crossCheck(_key: string, row: EntryRow, action: string): ActionResult | null {
  if (action !== '派发任务') return null

  const hiddenCode = row['隐患编号']
  if (!hiddenCode) return null

  const riskRows = listRows('risk')
  const relatedRisk = riskRows.find((r) => r['隐患编号'] === hiddenCode)
  if (!relatedRisk) {
    return { ok: false, message: `隐患编号「${hiddenCode}」未找到关联隐患点，请先在隐患标记中登记。` }
  }

  const segmentId = relatedRisk['所属管段']
  if (!segmentId) {
    return { ok: false, message: `隐患点「${hiddenCode}」未关联管段，请先在隐患标记中补充所属管段。` }
  }

  const corrosionRows = listRows('corrosion')
  const hasCorrosion = corrosionRows.some(
    (c) => c['管段编号'] === segmentId && c.status !== '草稿',
  )
  if (!hasCorrosion) {
    return {
      ok: false,
      message: `管段「${segmentId}」暂无腐蚀检测记录，派发维修任务前请先在腐蚀检测模块中完成壁厚检测，确认管道安全后方可派发。`,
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
