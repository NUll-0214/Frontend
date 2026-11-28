import { defineConfig } from "vitest/config";
import { loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath, URL } from "node:url";

// /api 는 FastAPI로 프록시한다. 같은 출처가 되므로 쪽 그림·녹음·휴대폰(측면 카메라)도 주소 하나로 접속된다.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  // 붙을 백엔드. 비우면 내 컴퓨터의 8000번. 공유 백엔드는 .env.local 의 VITE_PROXY_TARGET 으로 정한다(.env.example 참고).
  const proxyTarget = env.VITE_PROXY_TARGET || "http://127.0.0.1:8000";
  return {
    plugins: [react()],
    resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
    server: {
      port: 5173,
      // Tailscale(tailnet 안에서만 열리는 https 주소)로 휴대폰에서 응시해 볼 수 있게 허용한다.
      allowedHosts: [".ts.net"],
      proxy: { "/api": { target: proxyTarget, changeOrigin: true } },
    },
    test: {
      environment: "jsdom",
      globals: true,
      setupFiles: ["./src/test/setup.ts"],
      css: false,
    },
  };
});
