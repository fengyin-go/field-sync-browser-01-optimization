import type { EntryRow } from '@/data/types'

export const MODULE = 'third_party'
export const ENTITY = '施工记录'
export const NAME = '第三方施工'
export const OPERATION_TERM = "确认施工"
export const FIELDS = ["施工编号", "影响管段", "承建方", "作业期限", "登记编号", "负责人", "生效版本", "备注说明"]
export const REQUIRED_FIELDS = ["施工编号", "影响管段", "承建方"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"确认施工": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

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
