import path from "node:path";
import { defineConfig } from "vitest/config";

// The "@/" alias the app uses (so route handlers can be imported by tests), and a Node 21 shim so @solana/web3.js loads (see test-stubs/preload.cjs).
export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: { pool: "forks", poolOptions: { forks: { execArgv: ["--require", path.resolve(__dirname, "test-stubs/preload.cjs")] } } },
});
