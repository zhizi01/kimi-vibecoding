import { createRouter, createWebHashHistory } from 'vue-router'
import LaunchView from './views/LaunchView.vue'
import SettingsView from './views/SettingsView.vue'

// hash 模式兼容 Electron 打包后的 file:// 加载
export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'launch', component: LaunchView },
    { path: '/settings', name: 'settings', component: SettingsView },
  ],
})
