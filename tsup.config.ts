import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  dts: true,
  sourcemap: true,
  clean: true,
  target: "es2022",
  // Peer deps must never be bundled.
  external: ["ai", "zod", "@1claw/sdk"],
});
