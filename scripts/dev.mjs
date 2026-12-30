// 미리보기: 화면(vite, 5173)을 바로 띄우고, 로컬 D1 준비 → wrangler dev(8787, /api)는 그 뒤에 병렬로.
// dist 가 없으면 wrangler 가 assets.directory 오류로 죽으므로 먼저 만든다.
// 한쪽이 죽으면 그것만 다시 켠다. 죽은 채로 두면 다음에 실행 파일을 눌러도 켜진 것도 꺼진 것도 아니어서 끝없이 기다리게 된다.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createServer } from "node:net";
import { backupDaily } from "./backup.mjs";
import { syncDefaults } from "./defaults.mjs";
import { ensureInstalled } from "./install.mjs";

if (!ensureInstalled()) process.exit(1);

mkdirSync("dist", { recursive: true });
// 백업 내용에는 환자 정보가 있으므로, 켤 때마다 새로 만든 열쇠를 아는 이 프로그램만 받을 수 있게 한다.
const KEY = randomBytes(32).toString("hex");
/** 8787 을 쓴다. 윈도우가 그 번호를 막아 두었거나 다른 프로그램이 쓰면 비어 있는 다른 번호를 쓴다. */
const free = port => new Promise(ok => {
  const s = createServer();
  s.once("error", () => ok(0));
  s.listen(port, "0.0.0.0", () => { const p = s.address().port; s.close(() => ok(p)); });
});
const PORT = await free(8787) || await free(0) || 8787, API = `http://127.0.0.1:${PORT}`;
if (PORT !== 8787) console.log(`8787 을 쓸 수 없어 ${PORT} 을 써요.`);
// 병원에서 인터넷이 막혀 있으면 접속 위치를 물어보느라 켤 때마다 늦어진다. 쓰지 않는 정보라 묻지 않는다.
const env = { ...process.env, PT_API_PORT: String(PORT), CLOUDFLARE_CF_FETCH_ENABLED: "false", WRANGLER_SEND_METRICS: "false" };
const procs = new Set();
let stopping = false;
const run = (args, stdin = "inherit") => {
  const p = spawn(process.execPath, args, { stdio: [stdin, "inherit", "inherit"], env });
  procs.add(p);
  p.once("exit", () => procs.delete(p)).once("error", e => { procs.delete(p); console.error(e.message); });
  return p;
};
/** 켜 두고, 저절로 꺼지면 다시 켠다. 계속 꺼지면 쉬는 시간을 2초에서 30초까지 늘린다. */
function keep(name, args, stdin) {
  let fails = 0, at = 0, now = null;
  const go = () => {
    if (stopping) return;
    at = Date.now();
    const p = now = run(args, stdin);
    let ended = false;
    const end = code => {
      if (ended || stopping) return;
      ended = true;
      fails = Date.now() - at > 60_000 ? 1 : fails + 1;
      const s = Math.min(30, 2 ** fails);
      console.error(`${name} 이(가) 꺼져서 ${s}초 뒤에 다시 켜요 (${code}).`);
      setTimeout(go, s * 1000);
    };
    p.once("exit", (code, sig) => end(code ?? sig)).once("error", e => end(e.code));
  };
  go();
  return () => now?.kill("SIGTERM");
}
/** 표 만들기. 이미 있는 기록은 건드리지 않는다. 2분이 넘게 끝나지 않으면 그만두고 넘어간다. */
const init = () => new Promise(ok => {
  const p = run(["scripts/db-init.mjs"], "ignore"), t = setTimeout(() => { console.error("표를 확인하는 일이 끝나지 않아 멈췄어요."); p.kill("SIGKILL"); }, 120_000);
  const end = v => { clearTimeout(t); ok(v); };
  p.once("exit", c => end(c === 0)).once("error", () => end(false));
});
keep("화면(vite)", ["node_modules/vite/bin/vite.js", "--strictPort"]);
let again = null;
void (async () => {
  if (!await init() && !stopping && !await init()) console.error("표를 확인하지 못했지만 서버는 켜요.");
  // wrangler 가 키보드를 잡으면 Ctrl+C 가 wrangler 만 끄고 나머지는 켜진 채 남으므로 키보드를 주지 않는다.
  if (!stopping) again = keep("기록 서버(wrangler)", ["node_modules/wrangler/bin/wrangler.js", "dev", "--ip", "0.0.0.0", "--port", String(PORT), "--var", `BACKUP_KEY:${KEY}`], "ignore");
})();
// 켜져 있는데 대답이 없는 서버도 다시 켠다. 오류라도 대답하면 살아 있는 것이다.
let silent = 0;
const watch = async () => {
  if (!again) return;
  try { await (await fetch(`${API}/api/health`, { signal: AbortSignal.timeout(30_000) })).arrayBuffer(); silent = 0; }
  catch { if (++silent >= 3) { silent = 0; console.error("기록 서버가 3분 동안 대답하지 않아 다시 켜요."); again(); } }
};
// 자동 문자: 켜져 있는 동안 1분마다 서버에 시각을 확인하게 한다. 서버가 아직 안 떴거나 실패하면 다음 번에 다시 한다.
// 매일 백업도 같은 때에 확인한다. 그날 백업이 없을 때만 만들므로, 밤새 켜져 있으면 자정 직후에, 꺼져 있었으면 켠 뒤 1분쯤에 만들어진다.
const tick = setInterval(() => {
  fetch(`${API}/api/sms-tick`, { method: "POST", signal: AbortSignal.timeout(50_000) }).catch(() => {});
  void backupDaily(API, KEY);
  void watch();
}, 60_000);
// 설정 기본값은 켠 직후에 한 번 맞춘다. 서버가 뜰 때까지 2초마다 다시 묻는다.
let first = 0, tries = 0;
const start = () => { first = setTimeout(async () => { if (!await syncDefaults(API, KEY) && ++tries < 90) start(); }, 2000); };
start();
const stop = () => { stopping = true; clearInterval(tick); clearTimeout(first); for (const p of procs) p.kill("SIGTERM"); process.exit(0); };
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
