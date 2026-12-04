import { defineConfig } from "tsup";

export default defineConfig({
  entry: [
    "db/index.ts",
    "schemas/index.ts",
    "pricing/index.ts",
    "utils/index.ts",
  ],
  format: ["cjs", "esm"],
  dts: true,
  clean: true,
});
