/**
 * Starts the built site and asks it a few questions, without any service or
 * database. It finds errors that appear only when the server loads its code:
 *
 *   npm run build && npm run test:start
 */
import { spawn } from "node:child_process";
import { readdirSync } from "node:fs";
import { createServer } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";

async function freePort(): Promise<number> {
  const server = createServer().listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const address = server.address();
  await new Promise((resolve) => server.close(resolve));
  if (!address || typeof address === "string") throw new Error("No free port");
  return address.port;
}

const port = await freePort();
const base = `http://127.0.0.1:${port}`;
let output = "";
const site = spawn(
  process.execPath,
  ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", `${port}`],
  { stdio: ["ignore", "pipe", "pipe"] }
);
site.stdout.on("data", (data) => {
  output += data;
});
site.stderr.on("data", (data) => {
  output += data;
});

const problems: string[] = [];
async function check(
  path: string,
  expected: number,
  init?: RequestInit
): Promise<void> {
  try {
    const response = await fetch(base + path, {
      ...init,
      signal: AbortSignal.timeout(15_000),
    });
    await response.arrayBuffer();
    const nosniff = response.headers.get("x-content-type-options") === "nosniff";
    const ok = response.status === expected && nosniff;
    console.log(`${ok ? "ok  " : "FAIL"} ${path} ${response.status}`);
    if (!ok) problems.push(path);
  } catch (error) {
    console.log(`FAIL ${path}`, error);
    problems.push(path);
  }
}

try {
  let started = false;
  for (let i = 0; i < 60 && !started && site.exitCode === null; i++) {
    started = await fetch(base, { signal: AbortSignal.timeout(5_000) }).then(
      () => true,
      () => false
    );
    if (!started) await sleep(500);
  }
  if (!started) problems.push("The site did not start");
  else {
    const post = {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    };
    await Promise.all([
      ...["/", "/explore", "/launch", "/api", "/terms", "/privacy"].map(
        (path) => check(path, 200)
      ),
      check("/no-such-page", 404),
      check("/api/v1/faucet", 410, post),
      // a link without a signature
      check("/api/unsubscribe", 400),
      // every route must load its code and ask for a key
      ...readdirSync("src/pages/api/v1", { recursive: true, encoding: "utf8" })
        .filter((file) => file.endsWith(".ts") && file !== "faucet.ts")
        .map((file) => check(`/api/v1/${file.slice(0, -3)}`, 401, post)),
    ]);
  }
} finally {
  site.kill();
}
if (problems.length > 0) {
  console.error(output.slice(-5_000));
  throw new Error(`Failed: ${problems.join(", ")}`);
}
