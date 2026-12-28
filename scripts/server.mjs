// 창 없이 뒤에서 업무보고를 켜 둔다. start.mjs 가 부르고, 부른 창이 닫혀도 계속 돈다.
// 이 프로그램은 콘솔이 없이 켜진다(detached). dev.mjs 는 창이 숨겨진 콘솔(windowsHide)로 켜서, 그 아래 vite·wrangler·workerd 도
// 새 창을 띄우지 않고 그 콘솔을 물려받게 한다. dev.mjs 까지 detached 로 켜면 workerd 의 검은 창이 뜬다.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFileSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { HOME, root, takeLock, writeRunning } from "./pc.mjs";
import { ACCESS, writeAccess } from "./share.mjs";

export const LOG = join(HOME, "run.log");
const MAX = 1_000_000;
let size = 0;
/** 켤 때마다, 그리고 1MB 를 넘으면 새로 적는다. 바로 앞의 것 하나만 run.old.log 로 남겨 몇 달을 켜 둬도 커지지 않는다. */
function turn() {
  size = 0;
  try { statSync(LOG); rmSync(join(HOME, "run.old.log"), { force: true }); renameSync(LOG, join(HOME, "run.old.log")); } catch { /* 처음 */ }
}
function write(data) {
  try {
    if (size + data.length > MAX) turn();
    size += data.length;
    appendFileSync(LOG, data);
  } catch { /* 기록을 못 적어도 업무보고는 켜 둔다 */ }
}
const note = text => write(Buffer.from(`[${new Date().toLocaleString("sv-SE")}] ${text}\n`));

async function run() {
  mkdirSync(HOME, { recursive: true });
  let dev, unlock, stopping = false;
  const stop = () => { if (stopping) return; stopping = true; note("끄는 중"); if (dev) dev.kill("SIGTERM"); else process.exit(0); };
  const key = randomBytes(32).toString("hex");
  unlock = await takeLock({ key, onStop: stop });
  if (!unlock) return; // 이미 켜져 있다.
  turn();
  writeRunning({ key, folder: root });
  note(`켜는 중: ${root}`);
  // 요청마다 적는 줄에는 주소에 환자 이름이 섞일 수 있고 끝없이 쌓이므로, 경고와 오류만 적게 한다.
  dev = spawn(process.execPath, [join(root, "scripts", "dev.mjs")], { cwd: root, stdio: ["ignore", "pipe", "pipe"], windowsHide: true, env: { ...process.env, WRANGLER_LOG: "warn" } });
  dev.stdout.on("data", write);
  dev.stderr.on("data", write);
  for (const s of ["SIGINT", "SIGTERM"]) process.on(s, stop);
  // 켜져 있는 동안 주소가 바뀌거나 늦게 연결돼도 접속 파일이 맞게 한다.
  let ips = "";
  const share = async () => {
    const now = (await writeAccess()).join(", ");
    if (now && now !== ips) note(`이 PC의 주소: ${now} (「${ACCESS}」)`);
    ips = now || ips;
  };
  const again = () => void share().catch(e => note(e.message));
  again();
  setInterval(again, 60_000).unref();
  const code = await new Promise(ok => { dev.on("exit", c => ok(c ?? 0)); dev.on("error", e => { note(e.message); ok(1); }); });
  note(`꺼졌어요 (${code})`);
  await unlock();
  process.exit(stopping ? 0 : code);
}

if (process.argv.includes("--run")) run().catch(e => { note(`켜지 못했어요: ${e.stack ?? e}`); process.exit(1); });
