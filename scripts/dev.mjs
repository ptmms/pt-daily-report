// 미리보기: 화면(vite, 5173)을 바로 띄우고, 로컬 D1 준비 → wrangler dev(8787, /api)는 그 뒤에 병렬로.
// dist 가 없으면 wrangler 가 assets.directory 오류로 죽으므로 먼저 만든다. 한쪽이 죽어도 다른 쪽은 유지한다.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { backupDaily } from "./backup.mjs";
import { syncDefaults } from "./defaults.mjs";
import { ensureInstalled } from "./install.mjs";

if (!ensureInstalled()) process.exit(1);

mkdirSync("dist", { recursive: true });
// 백업 내용에는 환자 정보가 있으므로, 켤 때마다 새로 만든 열쇠를 아는 이 프로그램만 받을 수 있게 한다.
const KEY = randomBytes(32).toString("hex"), API = "http://127.0.0.1:8787";
const procs = [];
const run = (cmd, args, stdin = "inherit") => { const p = spawn(cmd, args, { stdio: [stdin, "inherit", "inherit"] }); procs.push(p); return p; };
run(process.execPath, ["node_modules/vite/bin/vite.js", "--strictPort"]);
run(process.execPath, ["scripts/db-init.mjs"]).on("exit", code => {
  if (code) console.error(`db-init exited ${code}; starting the API anyway`);
  // wrangler 가 키보드를 잡으면 Ctrl+C 가 wrangler 만 끄고 나머지는 켜진 채 남으므로 키보드를 주지 않는다.
  run(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "dev", "--ip", "0.0.0.0", "--port", "8787", "--var", `BACKUP_KEY:${KEY}`], "ignore");
});
// 자동 문자: 켜져 있는 동안 1분마다 서버에 시각을 확인하게 한다. 서버가 아직 안 떴거나 실패하면 다음 번에 다시 한다.
// 매일 백업도 같은 때에 확인한다. 그날 백업이 없을 때만 만들므로, 밤새 켜져 있으면 자정 직후에, 꺼져 있었으면 켠 뒤 1분쯤에 만들어진다.
const tick = setInterval(() => {
  fetch(`${API}/api/sms-tick`, { method: "POST", signal: AbortSignal.timeout(50_000) }).catch(() => {});
  void backupDaily(API, KEY);
}, 60_000);
// 설정 기본값은 켠 직후에 한 번 맞춘다. 서버가 뜰 때까지 2초마다 다시 묻는다.
let first = 0, tries = 0;
const start = () => { first = setTimeout(async () => { if (!await syncDefaults(API, KEY) && ++tries < 90) start(); }, 2000); };
start();
const stop = () => { clearInterval(tick); clearTimeout(first); for (const p of procs) p.kill("SIGTERM"); process.exit(0); };
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
