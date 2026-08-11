import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// https://vite.dev/config/
export default defineConfig({
  plugins: [vue()],
  server: {
    // 必须与 electron/main.js 的 DEV_SERVER_URL 一致。strictPort 让端口被占时
    // 直接失败，而不是悄悄换一个 —— 否则 electron 会连到一个不存在的地址，
    // 只报 ERR_CONNECTION_REFUSED，很难看出是端口漂移。
    port: 5173,
    strictPort: true,
  },
})
