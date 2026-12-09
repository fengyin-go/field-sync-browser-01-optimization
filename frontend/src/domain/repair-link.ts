/**
 * 维修任务 ↔ 隐患点 ↔ 管段 ↔ 腐蚀检测 / 维修回执 的跨模块核对逻辑。
 *
 * 关键业务规则（LB-0 / C-05 冲突场景）：
 * 1. 派发维修任务时，只承认「当时已正式生效（状态=已确认）」的腐蚀检测作为依据；
 * 2. 派发一旦生效，就把检测编号与冻结状态抄到维修任务和维修回执上，
 *    之后另一窗口撤回原检测，不影响已生效派发凭「原检测依据」继续验收；
 * 3. 若检测先被撤回 / 尚未生效，派发不得生效，维修任务保持「待检测」，
 *    并按原任务编号留下可核对的具体原因；
 * 4. 维修回执按维修任务原编号核对实际派发与冻结依据，验收状态与维修任务对齐。
 */

import { listRows, saveRows } from '@/data/local-store'
import type { ActionResult, EntryRow } from '@/data/types'

export const PENDING_DETECTION_STATUS = '待检测'
export const EFFECTIVE_DETECTION_STATUS = '已确认'
export const WITHDRAWN_DETECTION_STATUS = '已撤回'

/** 检测记录对外的核对编号：优先登记编号（测试中的 C-05 落在该字段），退回管段编号。 */
export function detectionCode(detection: EntryRow): string {
  return String(detection['登记编号'] || detection['管段编号'] || detection.id)
}

/** 取一组同管段检测中最新的一条（id 随登记顺序递增）。 */
function newestDetections(rows: EntryRow[]): EntryRow | undefined {
  if (!rows.length) return undefined
  return [...rows].sort((a, b) => (Number(b.id) || 0) - (Number(a.id) || 0))[0]
}

/**
 * 沿 维修任务.隐患编号 → 隐患点.所属管段 追溯维修任务对应的管段编号。
 * 也兼容直接在维修行上带「所属管段」的情况。
 */
export function resolveSegmentForRepair(repair: EntryRow): string | null {
  const direct = repair['所属管段']
  if (direct !== undefined && String(direct).trim() !== '') return String(direct).trim()

  const hiddenCode = repair['隐患编号']
  if (hiddenCode !== undefined && String(hiddenCode).trim() !== '') {
    const risk = listRows('risk').find((r) => String(r['隐患编号']) === String(hiddenCode))
    const segmentId = risk?.['所属管段']
    if (segmentId !== undefined && String(segmentId).trim() !== '') {
      return String(segmentId).trim()
    }
  }
  return null
}

/** 某管段下的全部腐蚀检测记录。 */
export function detectionsForSegment(segmentId: string): EntryRow[] {
  return listRows('corrosion').filter((c) => String(c['管段编号']) === segmentId)
}

/** 当前正式生效的腐蚀检测（已确认），取最新一条。 */
export function findEffectiveCorrosion(segmentId: string): EntryRow | undefined {
  return newestDetections(
    detectionsForSegment(segmentId).filter((c) => c.status === EFFECTIVE_DETECTION_STATUS),
  )
}

/**
 * 派发前的资格核对。
 * 返回 null 表示可以派发；否则返回带 patch 的失败结果，
 * local-service 会把「待检测 + 具体原因」落盘到维修任务行。
 */
export function checkDispatchGuard(repair: EntryRow): ActionResult | null {
  const taskNo = String(repair['任务编号'] ?? repair.id)
  const segmentId = resolveSegmentForRepair(repair)

  if (!segmentId) {
    const reason =
      `维修任务「${taskNo}」未关联隐患点或管段，无法核对腐蚀检测依据，派发未生效，` +
      '维修任务保持待检测，请按原任务编号补全隐患与管段关联。'
    return {
      ok: false,
      message: reason,
      patch: { status: PENDING_DETECTION_STATUS, pending: true, 待检测原因: reason },
    }
  }

  const detections = detectionsForSegment(segmentId)
  const effective = findEffectiveCorrosion(segmentId)
  if (effective) return null

  const withdrawn = newestDetections(
    detections.filter((c) => c.status === WITHDRAWN_DETECTION_STATUS),
  )
  const notEffective = newestDetections(
    detections.filter((c) => c.status !== WITHDRAWN_DETECTION_STATUS),
  )

  let reason: string
  if (withdrawn) {
    reason =
      `管段「${segmentId}」的腐蚀检测「${detectionCode(withdrawn)}」已被撤回，` +
      `派发时未取得有效检测依据，维修任务「${taskNo}」保持待检测；` +
      '可按原任务编号核对撤回原因，重新取得有效检测后再派发。'
  } else if (notEffective) {
    reason =
      `管段「${segmentId}」的腐蚀检测「${detectionCode(notEffective)}」当前状态为「${notEffective.status}」，` +
      `尚未正式生效，维修任务「${taskNo}」保持待检测。`
  } else {
    reason =
      `管段「${segmentId}」暂无腐蚀检测记录，维修任务「${taskNo}」保持待检测，` +
      '请先在腐蚀检测模块完成检测并确认。'
  }

  return {
    ok: false,
    message: reason,
    patch: {
      status: PENDING_DETECTION_STATUS,
      pending: true,
      待检测原因: reason,
      检测依据: '',
      依据状态: '',
    },
  }
}

/**
 * 派发成功后的回写：
 * - 把派发编号（= 原任务编号，保证维修任务与回执对得上）和当时的检测依据
 *   冻结抄写到维修任务行；
 * - 在维修回执工作台按同一任务编号 upsert 一条回执，携带同样的派发编号与依据。
 * 之后腐蚀检测被撤回也不会改写这份冻结依据。
 */
export function applyDispatchWriteback(repair: EntryRow): void {
  const taskNo = String(repair['任务编号'] ?? '')
  if (!taskNo) return

  const segmentId = resolveSegmentForRepair(repair)
  const basis = segmentId ? findEffectiveCorrosion(segmentId) : undefined
  const basisCode = basis ? detectionCode(basis) : String(repair['检测依据'] ?? '')
  const frozenBasisStatus = '派发时有效（已确认）'

  // 1) 回写维修任务本身
  const repairs = listRows('repair')
  const repairIndex = repairs.findIndex((r) => String(r['任务编号']) === taskNo)
  if (repairIndex >= 0) {
    const current = repairs[repairIndex]
    repairs[repairIndex] = {
      ...current,
      派发编号: taskNo,
      检测依据: basisCode || String(current['检测依据'] ?? ''),
      依据状态: basisCode ? frozenBasisStatus : String(current['依据状态'] ?? ''),
      验收状态: String(current['验收状态'] || '待验收'),
      待检测原因: '',
      pending: false,
    }
    saveRows('repair', [...repairs])
  }

  // 2) 回写维修回执工作台（按原任务编号对齐，已有回执则更新而不是新建）
  const receipts = listRows('repair_result')
  const receiptIndex = receipts.findIndex((r) => String(r['任务编号']) === taskNo)
  const commonBasis = {
    任务编号: taskNo,
    派发编号: taskNo,
    检测依据: basisCode,
    依据状态: basisCode ? frozenBasisStatus : '',
    派发状态: '已派发',
  }
  if (receiptIndex >= 0) {
    const currentReceipt = receipts[receiptIndex]
    receipts[receiptIndex] = {
      ...currentReceipt,
      ...commonBasis,
      验收状态: String(currentReceipt['验收状态'] || '待验收'),
    }
    saveRows('repair_result', [...receipts])
    return
  }

  const maxId = Math.max(0, ...receipts.map((r) => Number(r.id) || 0)) + 1
  const receiptFields = [
    '任务编号', '维修日期', '维修内容', '验收结论', '登记编号', '负责人', '生效版本', '备注说明',
    '派发编号', '检测依据', '依据状态', '派发状态', '验收状态',
  ]
  const newReceipt: EntryRow = {
    id: maxId,
    ...Object.fromEntries(receiptFields.map((field) => [field, ''])),
    维修日期: new Date().toISOString().slice(0, 10),
    维修内容: `维修任务 ${taskNo} 已正式派发，腐蚀检测依据：${basisCode || '—'}（派发时有效）。`,
    登记编号: taskNo,
    负责人: String(repair['负责人'] ?? ''),
    生效版本: 'V1.0',
    备注说明: '派发结果由维修任务回写',
    ...commonBasis,
    验收状态: '待验收',
    status: '草稿',
    pending: true,
    abnormal: false,
  }
  saveRows('repair_result', [...receipts, newReceipt])
}

/**
 * 维修回执验收前核对：
 * - 必须能按原任务编号找到维修任务；
 * - 维修任务必须已正式派发（状态=已确认且有派发编号/冻结依据）；
 * - 已生效派发凭冻结的原检测依据即可验收，不再受检测当前撤回状态影响。
 */
export function checkReceiptAcceptance(receipt: EntryRow): ActionResult | null {
  const taskNo = String(receipt['任务编号'] ?? '')
  const repair = listRows('repair').find((r) => String(r['任务编号']) === taskNo)

  if (!repair) {
    return {
      ok: false,
      message: `按原任务编号「${taskNo}」未找到对应维修任务，请先在维修任务中完成登记与派发。`,
    }
  }

  // 维修任务的「已确认」即派发生效（动作 派发任务 → 已确认），
  // 新流程还会带上派发编号与冻结检测依据。
  const isDispatched = repair.status === '已确认' &&
    (String(repair['派发编号'] ?? '') !== '' || String(repair['检测依据'] ?? '') !== '')

  if (!isDispatched) {
    const reason = String(repair['待检测原因'] ?? '').trim()
    return {
      ok: false,
      message:
        `维修回执「${taskNo}」尚不能验收：维修任务「${taskNo}」未取得已生效派发` +
        (reason ? `。${reason}` : `（当前状态：${repair.status}）。`),
    }
  }

  // 有冻结依据直接放行；历史数据没有冻结依据时，尝试用当前有效检测补核对。
  if (String(repair['检测依据'] ?? '').trim() === '') {
    const segmentId = resolveSegmentForRepair(repair)
    const effective = segmentId ? findEffectiveCorrosion(segmentId) : undefined
    if (!effective) {
      return {
        ok: false,
        message:
          `维修任务「${taskNo}」缺少派发当时的腐蚀检测依据，` +
          '无法核对实际派发与检测依据，维修回执暂不能验收。',
      }
    }
  }

  return null
}

/** 回执验收通过后，把验收状态对齐回维修任务与回执本身。 */
export function applyAcceptanceWriteback(receipt: EntryRow): void {
  const taskNo = String(receipt['任务编号'] ?? '')

  const receipts = listRows('repair_result')
  const receiptIndex = receipts.findIndex((r) => Number(r.id) === Number(receipt.id))
  if (receiptIndex >= 0) {
    receipts[receiptIndex] = { ...receipts[receiptIndex], 验收状态: '已验收' }
    saveRows('repair_result', [...receipts])
  }

  if (!taskNo) return
  const repairs = listRows('repair')
  const repairIndex = repairs.findIndex((r) => String(r['任务编号']) === taskNo)
  if (repairIndex >= 0) {
    repairs[repairIndex] = { ...repairs[repairIndex], 验收状态: '已验收' }
    saveRows('repair', [...repairs])
  }
}
