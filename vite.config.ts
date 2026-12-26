import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 开发期由 server/index.mjs 以 middlewareMode 挂载到同一个 http server；
// 此处仅声明构建与插件配置，端口/HMR 由服务端统一控制。
export default defineConfig({
  plugins: [react()],
  appType: 'custom',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    cssCodeSplit: true,
    chunkSizeWarningLimit: 700,
  },
});
