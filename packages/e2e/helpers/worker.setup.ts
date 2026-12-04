import { config } from "dotenv";
import { spawn } from "node:child_process";
import path from "node:path";

config({ path: path.resolve(__dirname, "../../../.env") });

export default async function globalSetup() {
  const e2eDbUrl = process.env.E2E_DATABASE_URL;
  if (!e2eDbUrl) {
    throw new Error("Missing E2E_DATABASE_URL in root .env");
  }

  const serverDir = path.resolve(__dirname, "../../server");

  const worker = spawn("node", ["dist/worker.js"], {
    cwd: serverDir,
    env: {
      ...process.env,
      DATABASE_URL: e2eDbUrl,
      REDIS_DB: process.env.E2E_REDIS_DB ?? "1",
      ORDER_EXPIRATION_MS: process.env.E2E_ORDER_EXPIRATION_MS ?? "6000",
      SIMULATE_EMAIL_FAILURE_ONCE: "true",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error("Timed out waiting for BullMQ worker to start"));
    }, 15_000);

    worker.stdout?.on("data", (chunk: Buffer) => {
      const text = chunk.toString();
      process.stdout.write(`[e2e-worker] ${text}`);
      if (text.includes("Background worker started")) {
        clearTimeout(timeout);
        resolve();
      }
    });

    worker.stderr?.on("data", (chunk: Buffer) => {
      process.stderr.write(`[e2e-worker] ${chunk.toString()}`);
    });

    worker.once("exit", (code) => {
      clearTimeout(timeout);
      reject(new Error(`BullMQ worker exited prematurely with code ${code}`));
    });
  });

  return async () => {
    if (!worker.killed) {
      worker.kill("SIGTERM");
    }
  };
}
