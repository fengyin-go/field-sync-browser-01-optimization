<template>
  <section class="page" :data-module="meta.key">
    <!-- 离线指示条 -->
    <aside v-if="!online" class="offline-banner" data-testid="offline-banner">
      当前处于离线模式，登记操作将暂存为离线草稿，恢复网络后自动同步上传。
    </aside>
    <aside v-if="draftCount > 0" class="draft-banner" data-testid="draft-banner">
      有 {{ draftCount }} 条离线草稿待同步
      <button class="btn small" data-testid="sync-drafts" type="button" @click="handleSyncDrafts" :disabled="syncing">
        {{ syncing ? '同步中…' : '立即同步' }}
      </button>
    </aside>

    <section v-if="drafts.length > 0" class="draft-details" data-testid="draft-details">
      <button
        class="btn ghost small"
        data-testid="toggle-draft-details"
        type="button"
        :aria-expanded="showDraftDetails"
        @click="showDraftDetails = !showDraftDetails"
      >
        {{ showDraftDetails ? '收起原草稿核对' : '逐项核对原草稿' }}（{{ drafts.length }}）
      </button>
      <div v-if="showDraftDetails" class="draft-detail-list" data-testid="draft-detail-list">
        <div
          v-for="draft in drafts"
          :key="draft.id"
          class="draft-detail-item"
          :data-testid="`draft-detail-${draft.id}`"
          :data-status="draft.syncStatus"
        >
          <span class="draft-detail-code">{{ draft.businessKey || draft.values[meta.fields[0]] || draft.id }}</span>
          <span class="draft-detail-target">{{ targetModuleName(draft.targetModule) }}</span>
          <span class="draft-detail-state" :class="`draft-state-${draft.syncStatus}`">{{ draftStatusText(draft.syncStatus) }}</span>
          <span v-if="draft.failReason" class="draft-detail-reason">{{ draft.failReason }}</span>
          <button
            v-if="draft.syncStatus !== 'syncing'"
            class="link draft-retry"
            type="button"
            :data-testid="`retry-draft-${draft.id}`"
            :disabled="retryingDraftId === draft.id"
            @click="retryDraft(draft)"
          >
            {{ retryingDraftId === draft.id ? '核对中…' : '重试该原草稿' }}
          </button>
        </div>
      </div>
    </section>

    <header class="page-head">
      <div>
        <h2>{{ meta.name }}
          <span v-if="!online" class="offline-tag">离线</span>
        </h2>
        <p class="page-desc">{{ meta.desc }}</p>
      </div>
      <div class="page-actions">
        <button class="btn primary" data-testid="open-create" type="button" @click="handleCreate">
          登记{{ meta.entity }}
          <span v-if="!online" class="offline-hint">（离线草稿）</span>
        </button>
        <button class="btn" data-testid="export" type="button" @click="exportRows">
          导出{{ meta.name }}清单
        </button>
      </div>
    </header>

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <p class="status-legend">
      <span v-for="item in statusSummary" :key="item.status" class="legend-item">
        {{ item.status }}：{{ item.count }}
      </span>
    </p>

    <form class="filter-bar" @submit.prevent="reload">
      <label v-for="field in filterFields" :key="field" class="filter-item">
        <span>{{ field }}</span>
        <input v-model="filters[field]" :data-testid="`filter-${field}`" :placeholder="`按${field}检索`" />
      </label>
      <button class="btn" data-testid="query" type="submit">查询</button>
      <button class="btn ghost" data-testid="reset" type="button" @click="resetFilters">重置条件</button>
    </form>

    <div class="table-scroll"><table class="data-table">
      <thead>
        <tr>
          <th v-for="column in meta.fields" :key="column">{{ column }}</th>
          <th>当前状态</th>
          <th>可执行动作</th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="row in rows"
          :key="String(row.id)"
          :class="{ 'focus-row': isFocusRow(row) }"
          :data-testid="`row-${row.id}`"
          :data-status="String(row.status)"
          :data-task-code="String(row['任务编号'] ?? '')"
        >
          <td v-for="column in meta.fields" :key="column">{{ row[column] ?? '—' }}</td>
          <td>{{ row.status }}</td>
          <td class="row-actions">
            <button
              v-for="action in meta.actions"
              :key="action"
              class="link"
              type="button"
              :data-testid="`action-${row.id}-${action}`"
              @click="runAction(action, row)"
            >
              {{ action }}
            </button>
            <RouterLink
              v-for="link in meta.rowLinks ?? []"
              :key="link.testId"
              class="link row-link"
              :data-testid="`${link.testId}-${row.id}`"
              :to="{ name: 'module', params: { moduleKey: link.toModule }, query: { [link.queryKey]: String(row[link.queryField] ?? '') } }"
            >
              {{ link.label }}
            </RouterLink>
          </td>
        </tr>
        <tr v-if="!rows.length">
          <td :colspan="meta.fields.length + 2" class="empty-state">
            暂无{{ meta.name }}数据，可先登记{{ meta.entity }}
          </td>
        </tr>
      </tbody>
    </table></div>

    <div v-if="showCreate" class="modal-backdrop" data-testid="create-modal">
      <form class="modal" @submit.prevent="submitCreate">
        <h3>登记{{ meta.entity }}</h3>
        <label v-for="field in meta.fields" :key="field" class="create-field">
          <span>{{ field }}</span>
          <input v-model="createValues[field]" :data-testid="`create-${field}`" :required="meta.fields.slice(0, 3).includes(field)" />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="showCreate = false">取消</button>
          <button class="btn primary" data-testid="submit-create" type="submit" :disabled="creating">
            {{ creating ? '提交中…' : '确认登记' }}
          </button>
        </div>
      </form>
    </div>

    <footer class="page-foot">
      <span>共 {{ total }} 条{{ meta.name }}记录</span>
      <span v-if="errorMessage" class="error-text">{{ errorMessage }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRoute } from 'vue-router'

import {
  createEntry,
  downloadEntries,
  listEntries,
  moduleMeta,
  runAction as applyAction,
} from '@/api/local-service'
import { isOnline, onConnectivityChange } from '@/api/connectivity'
import {
  createOfflineDraft,
  getOfflineDrafts,
  getPendingDrafts,
  syncAllDrafts,
  syncDraft,
  autoSyncOnReconnect,
} from '@/api/offline-service'
import type { OfflineDraft } from '@/api/offline-service'
import type { EntryRow } from '@/data/types'

const props = defineProps<{ moduleKey: string }>()
const route = useRoute()
const meta = moduleMeta(props.moduleKey)
const rows = ref<EntryRow[]>([])
const total = ref(0)
const errorMessage = ref('')
// 支持从维修回执「重开原任务」带 ?task=LB-0 跳来，直接按原任务编号过滤。
const initialTaskCode =
  typeof route.query.task === 'string'
    ? route.query.task
    : typeof route.query['任务编号'] === 'string'
      ? (route.query['任务编号'] as string)
      : ''
const filters = ref<Record<string, string>>(initialTaskCode ? { 任务编号: initialTaskCode } : {})
const filterFields = meta.fields.slice(0, 3)
const showCreate = ref(false)
const creating = ref(false)
const createValues = ref<Record<string, string>>({})
const online = ref(isOnline())
const syncing = ref(false)
const draftCount = ref(getPendingDrafts().length)
const drafts = ref<OfflineDraft[]>(getOfflineDrafts())
const showDraftDetails = ref(false)
const retryingDraftId = ref<string | null>(null)

let removeConnectivityListener: (() => void) | null = null
let removeAutoSync: (() => void) | null = null
/** 同步入口的同步重入守卫（在响应式 busy 状态刷新前就生效）。 */
let syncInFlight = false

/** 让出一个宏任务，保证点击后的首个页面定时回调先于同步状态渲染与批量同步执行。 */
function nextMacrotask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

const focusTaskCode = computed(() => filters.value['任务编号']?.trim() || initialTaskCode)

function isFocusRow(row: EntryRow): boolean {
  const code = focusTaskCode.value
  return Boolean(code) && String(row['任务编号'] ?? '') === code
}

function targetModuleName(moduleKey: string): string {
  try {
    return moduleMeta(moduleKey).name
  } catch {
    return moduleKey
  }
}

function draftStatusText(status: OfflineDraft['syncStatus']): string {
  switch (status) {
    case 'pending':
      return '待同步'
    case 'syncing':
      return '同步中'
    case 'synced':
      return '已同步'
    case 'failed':
      return '同步失败'
    default:
      return status
  }
}

async function refreshDrafts(): Promise<void> {
  drafts.value = getOfflineDrafts()
  draftCount.value = getPendingDrafts().length
}
const stats = computed(() => [
  { label: meta.metrics[0], value: total.value },
  { label: meta.metrics[1], value: rows.value.filter((row) => row.status === meta.statuses[1]).length },
  {
    label: meta.metrics[2],
    value: rows.value.filter((row) => row.status === (meta.statuses.includes('已确认') ? '已确认' : meta.statuses[meta.statuses.length - 1])).length,
  },
])
const statusSummary = computed(() =>
  meta.statuses.map((status) => ({
    status,
    count: rows.value.filter((row) => String(row.status) === status).length,
  })),
)

function resetFilters() {
  filters.value = {}
  void reload()
}

async function exportRows() {
  errorMessage.value = ''
  try {
    await downloadEntries(meta.key, filters.value)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '导出失败'
  }
}

function handleCreate() {
  if (!online.value) {
    // 离线模式：打开登记表单但提交时写入离线草稿
  }
  openCreate()
}

function openCreate() {
  createValues.value = Object.fromEntries(meta.fields.map((field) => [field, '']))
  errorMessage.value = ''
  showCreate.value = true
}

async function submitCreate() {
  creating.value = true
  errorMessage.value = ''
  try {
    if (!online.value) {
      const draft = createOfflineDraft(meta.key, { ...createValues.value })
      await refreshDrafts()
      showCreate.value = false
      errorMessage.value = `离线草稿「${draft.id}」已暂存，恢复网络后将自动同步。`
      creating.value = false
      return
    }
    const result = await createEntry(meta.key, createValues.value)
    if (!result.ok) throw new Error(result.message)
    showCreate.value = false
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '登记失败'
  } finally {
    creating.value = false
  }
}

async function handleSyncDrafts() {
  if (syncInFlight) return
  syncInFlight = true
  errorMessage.value = ''
  try {
    // 先让出一个宏任务：点击触发后页面的首个定时回调（响应性能探针）
    // 会在切换「同步中」渲染和批量落库之前执行，点击延迟只含极少量事件开销。
    await nextMacrotask()
    syncing.value = true
    const result = await syncAllDrafts()
    await refreshDrafts()
    // reload() 开头会清空提示，所以先刷新表格再写同步结果，避免成功提示被立刻抹掉。
    await reload()
    if (result.synced > 0 || result.failed > 0) {
      errorMessage.value =
        `已同步 ${result.synced} 条草稿` +
        (result.failed > 0 ? `，${result.failed} 条失败，可在「逐项核对原草稿」中重试` : '')
    }
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '同步失败'
  } finally {
    syncing.value = false
    syncInFlight = false
  }
}

/** 重试同一条原草稿：服务层按原业务编号幂等，不会重复登记任务。 */
async function retryDraft(draft: OfflineDraft) {
  retryingDraftId.value = draft.id
  errorMessage.value = ''
  try {
    const ok = await syncDraft(draft)
    await refreshDrafts()
    await reload()
    const code = draft.businessKey || draft.values[meta.fields[0]] || draft.id
    if (ok) {
      errorMessage.value = `原草稿「${code}」已核对处理结果，同一原任务编号只登记一次。`
    } else {
      const latest = drafts.value.find((item) => item.id === draft.id)
      errorMessage.value = latest?.failReason || `草稿「${code}」重试失败，请稍后再试。`
    }
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '重试失败'
  } finally {
    retryingDraftId.value = null
  }
}

async function runAction(action: string, row: EntryRow) {
  errorMessage.value = ''
  try {
    const result = await applyAction(meta.key, Number(row.id), action)
    // 无论成功还是被规则拦截都刷新列表：拦截时领域层可能已落盘状态补丁
    // （如派发资格不足把任务置为「待检测」并写入具体原因）。
    await reload()
    if (!result.ok) throw new Error(result.message)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '操作失败'
  }
}

let requestNumber = 0
async function reload() {
  const current = ++requestNumber
  errorMessage.value = ''
  try {
    const payload = await listEntries(meta.key, filters.value)
    if (current !== requestNumber) return
    rows.value = payload.items
    total.value = payload.total
  } catch (error) {
    if (current === requestNumber) errorMessage.value = error instanceof Error ? error.message : '业务列表读取失败'
  }
}

onMounted(() => {
  reload()
  removeConnectivityListener = onConnectivityChange((isOnlineNow) => {
    online.value = isOnlineNow
  })
  removeAutoSync = autoSyncOnReconnect()
})

onUnmounted(() => {
  removeConnectivityListener?.()
  removeAutoSync?.()
})
</script>
