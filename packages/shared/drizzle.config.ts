import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";
import path from "node:path";

config({ path: path.resolve(__dirname, "../../.env") });

const isE2e = process.env.DRIZZLE_TARGET === "e2e";
const url = isE2e ? process.env.E2E_DATABASE_URL : process.env.DATABASE_URL;

if (!url) {
  throw new Error(
    isE2e
      ? "Missing E2E_DATABASE_URL in root .env"
      : "Missing DATABASE_URL in root .env",
  );
}

export default defineConfig({
  schema: "./db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: { url },
});
