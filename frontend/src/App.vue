<template>
  <div class="app-shell">
    <aside class="app-side">
      <h1 class="app-title">管线巡护记录仪</h1>
      <nav class="nav-list">
        <RouterLink v-for="item in navItems" :key="item.path" :to="item.path" class="nav-item">
          {{ item.label }}
        </RouterLink>
      </nav>
    </aside>
    <main class="app-main">
      <header class="app-head">
        <span class="head-desc">巡线员沿管线巡检路径，记录隐患点坐标并拍照留证，离线操作后恢复网络时自动提交巡护报告。</span>
      </header>
      <RouterView :key="$route.path" />
    </main>
  </div>
</template>

<script setup lang="ts">
const navItems = [{ label: "运营概览", path: "/" }, { label: "管线档案", path: "/pipeline" }, { label: "管段划分", path: "/segment" }, { label: "巡护任务", path: "/patrol" }, { label: "巡护轨迹", path: "/track" }, { label: "隐患标记", path: "/risk" }, { label: "现场拍照", path: "/photo" }, { label: "维修任务", path: "/repair" }, { label: "维修回执", path: "/repair_result" }, { label: "腐蚀检测", path: "/corrosion" }, { label: "阴极保护", path: "/protect" }, { label: "穿跨越点", path: "/crossing" }, { label: "第三方施工", path: "/third_party" }, { label: "占压登记", path: "/land" }, { label: "标识桩登记", path: "/sign" }, { label: "离线草稿", path: "/offline" }, { label: "应急事件", path: "/emergency" }, { label: "装备领用", path: "/tool" }, { label: "巡护交接", path: "/handover" }, { label: "巡护日报", path: "/report" }]
</script>
