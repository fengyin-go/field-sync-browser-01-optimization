# 管线巡护记录仪

巡线员沿管线巡检路径，记录隐患点坐标并拍照留证，离线操作后恢复网络时自动提交巡护报告。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 管线档案 | `pipeline` | 管线 | 管线编号、管线名称、起点桩号 |
| 管段划分 | `segment` | 管段 | 管段编号、所属管线、起点里程 |
| 巡护任务 | `patrol` | 巡护任务 | 任务编号、管段编号、巡护日期 |
| 巡护轨迹 | `track` | 轨迹记录 | 任务编号、轨迹编号、起点时间 |
| 隐患标记 | `risk` | 隐患点 | 隐患编号、所属管段、隐患类型 |
| 现场拍照 | `photo` | 现场照片 | 照片编号、隐患编号、拍摄方位 |
| 维修任务 | `repair` | 维修任务 | 任务编号、隐患编号、维修等级 |
| 维修回执 | `repair_result` | 维修回执 | 任务编号、维修日期、维修内容 |
| 腐蚀检测 | `corrosion` | 检测记录 | 管段编号、检测日期、壁厚数值 |
| 阴极保护 | `protect` | 保护记录 | 管段编号、测试日期、电位数值 |
| 穿跨越点 | `crossing` | 穿跨越记录 | 点位编号、所属管段、跨越类型 |
| 第三方施工 | `third_party` | 施工记录 | 施工编号、影响管段、承建方 |
| 占压登记 | `land` | 占压记录 | 占压编号、占压类型、所属管段 |
| 标识桩登记 | `sign` | 标识桩 | 桩号、所属管段、桩类型 |
| 离线草稿 | `offline` | 离线草稿 | 记录类型、创建时间、关联管段 |
| 应急事件 | `emergency` | 应急事件 | 事件编号、发生地点、事件类型 |
| 装备领用 | `tool` | 领用记录 | 装备名称、领用数量、领用人员 |
| 巡护交接 | `handover` | 交接单 | 交出人员、接班人员、未巡管段 |
| 巡护日报 | `report` | 日报 | 日报日期、所属日期、管段编号 |

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `pipeline-guard:entries` 这一项，或调用 `resetModule(模块)`。

## 离线草稿同步与维修/检测冲突规则

- 离线草稿存于 `pipeline-guard:offline-drafts`（`src/api/offline-service.ts`）。
  同步采用「内存缓存 + 整批登记（`registerDraftBatch`）+ 每 10 条分块并让出宏任务」：
  90 条草稿只做一次业务库批量落盘，点击「立即同步」后首个页面定时回调不再被整条
  同步链路阻塞（生产构建、Chromium 6 倍 CPU 降速下 3 次中位延迟远低于 150 ms）。
- 幂等键为目标模块首个业务编号（维修任务即「任务编号」，如 `LB-0`）。同步中断后
  残留在 `syncing` 的草稿在重开时恢复为 `failed`；重试同一原草稿按原编号查回已有
  记录并复用，不会重复登记，任务数量保持准确。草稿明细面板可逐条核对状态、原因并
  单条重试（`data-testid="draft-detail-<id>"`、`retry-draft-<id>`）。
- 派发维修任务（`domain/repair.ts` + `domain/repair-link.ts`）只承认同管段「已确认」
  的腐蚀检测为有效依据；派发成功时把检测编号（如 `C-05`）与「派发时有效」状态冻结
  到维修任务和维修回执的 `派发编号 / 检测依据 / 依据状态` 字段，并按同一任务编号
  upsert 维修回执，两边编号对得上。
- 派发后另一窗口撤回原检测，不改变已冻结依据：维修回执仍可凭原检测验收，验收通过后
  回执与维修任务的 `验收状态` 都置为「已验收」。
- 若检测先被撤回或尚未生效，派发被拦截，维修任务落为「待检测」并在 `待检测原因`
  中按原任务编号写明具体原因（含检测编号与撤回状态）；对应回执的「验收回执」被拦截。
  维修回执行提供「重开原任务」链接（`data-testid="reopen-original-task-<行id>"`），
  跳到 `/repair?task=<任务编号>` 并过滤、高亮原任务。
- 跨窗口写入通过 `storage` 事件使 `local-store` / 草稿缓存失效，第二页的撤回在第一页
  后续读取时即时可见。

## 工作台使用

移动入口 /desk/index.html。使用 HTTPS 或 localhost 首次在线打开。草稿存于 localStorage，确认的日志存于 IndexedDB。支持定位、离线重开及 JSON 导出，数据按设备及站点保留。
