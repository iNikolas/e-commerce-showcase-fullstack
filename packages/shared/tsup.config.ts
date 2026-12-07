import { defineConfig } from "tsup";

export default defineConfig((options) => ({
  entry: [
    "db/index.ts",
    "schemas/index.ts",
    "pricing/index.ts",
    "utils/index.ts",
  ],
  format: ["cjs", "esm"],
  dts: true,
  clean: !options.watch,
}));
