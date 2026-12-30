// Runs the API and the Vite dev server together.
import { spawn } from "node:child_process";
import { createServer } from "vite";

const api = spawn(process.execPath, ["--watch-path=server", "--watch-path=shared", "server/index.mjs"], { stdio: "inherit", env: { ...process.env, PORT: "4181", API_ONLY: "1" } });
const vite = await createServer({ server: { port: Number(process.env.PORT ?? 5173), strictPort: true } });
await vite.listen();
vite.printUrls();
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => { api.kill(); vite.close().then(() => process.exit()); });
process.on("exit", () => api.kill());
