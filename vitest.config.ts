import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Node አካባቢ፦ የ WebCrypto እና structuredClone መኖር አስተማማኝ ነው፤ localStorage በ setup ይመሰላል
    environment: "node",
    include: ["src/**/*.test.ts"],
    setupFiles: ["./src/test/setup.ts"],
  },
});
