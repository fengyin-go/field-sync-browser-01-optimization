/** 工作台的记录、分页结果与操作回执。 */

export type EntryRow = {
  id: number
  status: string
  pending: boolean
  abnormal: boolean
  [field: string]: string | number | boolean
}

export type HoldRule = {
  action: string
  source: string
  match_field: string
  source_status: string
  message: string
  /** 当 check_mode 为 "missing" 时，source 模块中不存在 match_field 匹配的记录则阻止 */
  check_mode?: 'exists' | 'missing'
}

/** 工作台行内的跨模块跳转链接（如维修回执 → 重开原维修任务） */
export type RowLink = {
  /** 按钮文案 */
  label: string
  /** data-testid 前缀，实际为 `${testId}-${row.id}` */
  testId: string
  /** 目标模块 key */
  toModule: string
  /** 取当前行哪个字段作为查询值（通常是原业务编号） */
  queryField: string
  /** 路由 query 参数名 */
  queryKey: string
}

export type ModuleMeta = {
  key: string
  name: string
  entity: string
  desc: string
  fields: string[]
  statuses: string[]
  actions: string[]
  actionTargets: Record<string, string>
  hold: HoldRule[]
  metrics: string[]
  /** 行尾附加的跨模块链接 */
  rowLinks?: RowLink[]
}

export type PageResult = {
  items: EntryRow[]
  total: number
  page: number
  size: number
}

export type ActionResult = {
  ok: boolean
  message: string
  /**
   * 动作被领域规则拦截时，需要顺手落盘的状态补丁。
   * 例如派发资格不足时把维修任务标成「待检测」并记录具体原因。
   */
  patch?: Record<string, string | number | boolean>
}

export type OverviewResult = {
  cards: { label: string; value: number }[]
  modules: { name: string; created: number; pending: number; abnormal: number }[]
}
