import type { EntryRow } from '@/data/types'

export const MODULE = 'track'
export const ENTITY = '轨迹记录'
export const NAME = '巡护轨迹'
export const OPERATION_TERM = "上传轨迹"
export const FIELDS = ["任务编号", "轨迹编号", "起点时间", "终点时间", "登记编号", "负责人", "生效版本", "备注说明"]
export const REQUIRED_FIELDS = ["任务编号", "轨迹编号", "起点时间"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"上传轨迹": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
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
