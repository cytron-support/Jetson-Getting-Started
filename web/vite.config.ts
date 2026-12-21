/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as {
  version: string;
};

// The built app is served by Flask at / (static/app). During development the Vite
// dev server proxies /api to the Flask dev server on 5050 (5000 is taken by AirPlay on macOS).
export default defineConfig({
  base: "/",
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  build: {
    outDir: "../static/app",
    emptyOutDir: true,
    // three.js is one lazy chunk (~150 kB gzip) that only the Home page loads.
    chunkSizeWarningLimit: 650,
  },
  server: {
    proxy: {
      "/api": {
        target: "http://127.0.0.1:5050",
        changeOrigin: false,
      },
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    css: false,
  },
});
