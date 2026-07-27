<script setup>
import { onMounted, ref } from 'vue'
import { Folder, File, ChevronRight, ChevronDown } from 'lucide-vue-next'

// 项目文件树：单层懒加载，点击目录展开/收起
const props = defineProps({
  rootPath: { type: String, required: true },
})

// nodes: Map<dirPath, { expanded, loading, children }>
const tree = ref([{ name: props.rootPath, path: props.rootPath, isDir: true, depth: 0 }])
const state = ref(new Map())

async function toggle(node) {
  if (!node.isDir) return
  const s = state.value.get(node.path) ?? { expanded: false, loading: false, children: null }
  if (s.expanded) {
    s.expanded = false
    state.value = new Map(state.value.set(node.path, s))
    return
  }
  s.expanded = true
  if (!s.children) {
    s.loading = true
    state.value = new Map(state.value.set(node.path, s))
    s.children = await window.kimiAPI.listFiles(node.path, props.rootPath)
    s.loading = false
  }
  state.value = new Map(state.value.set(node.path, s))
}

// 按展开状态拍平成可见列表
function visibleNodes() {
  const out = []
  const walk = (nodes, depth) => {
    for (const n of nodes) {
      out.push({ ...n, depth })
      const s = state.value.get(n.path)
      if (n.isDir && s?.expanded && s.children) walk(s.children, depth + 1)
    }
  }
  const rootState = state.value.get(props.rootPath)
  if (rootState?.expanded && rootState.children) walk(rootState.children, 0)
  return out
}

onMounted(() => toggle(tree.value[0]))
</script>

<template>
  <div class="file-tree">
    <div v-if="visibleNodes().length === 0" class="empty">空目录</div>
    <button
      v-for="n in visibleNodes()"
      :key="n.path"
      class="node"
      :class="{ ignored: n.ignored }"
      :style="{ paddingLeft: 10 + n.depth * 14 + 'px' }"
      :title="n.ignored ? `${n.path}（.gitignore 已忽略）` : n.path"
      @click="toggle(n)"
    >
      <span v-if="n.isDir" class="chev" aria-hidden="true">
        <ChevronDown v-if="state.get(n.path)?.expanded" :size="13" />
        <ChevronRight v-else :size="13" />
      </span>
      <span v-else class="chev"></span>
      <Folder v-if="n.isDir" :size="14" class="icon dir" aria-hidden="true" />
      <File v-else :size="14" class="icon" aria-hidden="true" />
      <span class="name">{{ n.name }}</span>
    </button>
  </div>
</template>

<style scoped>
.file-tree {
  overflow-y: auto;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 6px;
}

.node {
  display: flex;
  align-items: center;
  gap: 5px;
  min-height: 30px;
  padding: 0 10px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--text);
  font-family: var(--sans);
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
  transition: background-color 150ms ease;
}

.node:hover {
  background: var(--surface-hover);
}

/* .gitignore 屏蔽项灰度化展示 */
.node.ignored {
  opacity: 0.42;
  filter: grayscale(1);
}

.node.ignored:hover {
  opacity: 0.65;
}

.chev {
  width: 14px;
  display: inline-flex;
  justify-content: center;
  color: var(--text-muted);
  flex-shrink: 0;
}

.icon {
  color: var(--text-muted);
  flex-shrink: 0;
}

.icon.dir {
  color: var(--info);
}

.name {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.empty {
  padding: 20px;
  text-align: center;
  color: var(--text-muted);
  font-size: 12px;
}
</style>
