import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // የ backend አድራሻ ከ VITE_API_URL ይወሰዳል (ያለ መንገድ፣ origin ብቻ)
  const env = loadEnv(mode, ".", "");
  const backend = env.VITE_API_URL
    ? new URL(env.VITE_API_URL).origin
    : "http://localhost:3000";

  return {
    plugins: [react(), tailwindcss()],
    server: {
      proxy: {
        // የተሰቀሉ ፋይሎች (local storage driver) ከ backend ይመጣሉ
        "/files": { target: backend, changeOrigin: true },
      },
    },
  };
});
