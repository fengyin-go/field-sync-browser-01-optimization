import type { EntryRow } from '@/data/types'

export const MODULE = 'risk'
export const ENTITY = '隐患点'
export const NAME = '隐患标记'
export const OPERATION_TERM = "标记隐患"
export const FIELDS = ["隐患编号", "所属管段", "隐患类型", "风险等级", "所属日期", "登记编号", "负责人", "生效版本", "备注说明"]
export const REQUIRED_FIELDS = ["隐患编号", "所属管段", "隐患类型"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"标记隐患": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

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
