import { spawn } from "node:child_process";
import { createServer } from "vite";

const server = await createServer({ configFile: "vite.config.ts" });
await server.listen();
const url = `http://localhost:${server.config.server.port}`;
await new Promise((res, rej) =>
  spawn(process.execPath, ["scripts/build-electron.mjs"], { stdio: "inherit" }).on("exit", (c) => (c === 0 ? res() : rej(new Error("electron build failed")))),
);
const electronPath = (await import("electron")).default;
const child = spawn(electronPath, ["."], { stdio: "inherit", env: { ...process.env, VITE_DEV_SERVER_URL: url } });
child.on("exit", async () => { await server.close(); process.exit(0); });
