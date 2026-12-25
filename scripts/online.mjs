// 인터넷 서버(Cloudflare)에 올리고, PC 의 기록을 옮기고, 백업을 받는다. 「인터넷 서버 올리기.bat」이 부른다.
// 올릴 때마다 데이터베이스를 이름으로 찾으므로, 새 버전을 새 폴더에 받아 실행해도 같은 서버에 올라간다.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { ensureInstalled } from "./install.mjs";
import { readWranglerConfig } from "./wrangler-config.mjs";

const NAME = "pt-daily-report", LOCAL = "app", CONFIG = "wrangler.online.json", STATE = ".wrangler/online.json", BACKUP = "백업";
/** 옮기지 않는 표: 로그인 상태와 시도 횟수는 새로 시작한다. */
const SKIP = ["sessions", "rate_limit"];
const TABLES = [...readFileSync("schema.sql", "utf8").matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)].map(m => m[1]).filter(t => !SKIP.includes(t));

class Stop extends Error {}
const say = (...l) => console.log(l.join("\n"));
const rl = createInterface({ input: process.stdin, output: process.stdout });
const ask = async q => (await rl.question(q)).trim();

/** wrangler 를 부른다. quiet 이면 답을 돌려주고, 아니면 화면에 그대로 보인다. */
function wrangler(args, { quiet = false, env = {}, why = "" } = {}) {
  const r = spawnSync(process.execPath, ["node_modules/wrangler/bin/wrangler.js", ...args], { stdio: quiet ? ["ignore", "pipe", "pipe"] : "inherit", encoding: "utf8", maxBuffer: 64 * 1024 * 1024, env: { ...process.env, ...env } });
  if (r.status !== 0 && why) throw new Stop(`${why}${quiet ? `\n${(r.stderr || r.stdout || "").trim().slice(-1500)}` : " 바로 위의 오류를 확인해 주세요."}`);
  return { ok: r.status === 0, out: r.stdout ?? "" };
}
/** 안내 글이 섞여 나와도 JSON 만 골라 읽는다. */
function json(out) {
  const i = out.search(/^\s*[[{]/m);
  try { return JSON.parse(out.slice(Math.max(0, i))); } catch { throw new Stop(`Cloudflare 의 답을 읽지 못했어요.\n${out.slice(0, 500)}`); }
}
const query = (where, sql) => json(wrangler(["d1", "execute", where === "--local" ? LOCAL : NAME, where, ...(where === "--local" ? [] : ["-c", CONFIG]), "--json", "--command", sql], { quiet: true, why: "기록을 읽지 못했어요." }).out)[0].results[0];
const counts = where => query(where, `SELECT ${TABLES.map(t => `(SELECT COUNT(*) FROM ${t}) AS ${t}`).join(", ")}`);

const readState = () => { try { return JSON.parse(readFileSync(STATE, "utf8")); } catch { return {}; } };
const saveState = patch => { mkdirSync(".wrangler", { recursive: true }); writeFileSync(STATE, JSON.stringify({ ...readState(), ...patch }, null, 2)); };

function login() {
  if (wrangler(["whoami", "--json"], { quiet: true }).ok) return;
  say("", "브라우저에서 Cloudflare 화면이 열려요. 로그인하고 「Allow(허용)」를 눌러 주세요.", "");
  wrangler(["login"], { why: "Cloudflare 에 로그인하지 못했어요." });
}

const findDb = () => json(wrangler(["d1", "list", "--json"], { quiet: true, why: "Cloudflare 의 데이터베이스 목록을 읽지 못했어요." }).out).find(d => d.name === NAME)?.uuid;
/** 인터넷용 설정. PC 용 wrangler.jsonc 에 데이터베이스 번호, 1분마다의 자동 문자, ONLINE 표시를 더한다. */
function writeConfig(id) {
  const base = readWranglerConfig();
  writeFileSync(CONFIG, JSON.stringify({ ...base, name: NAME, workers_dev: true, preview_urls: false, d1_databases: [{ binding: "DB", database_name: NAME, database_id: id }], vars: { ...base.vars, ONLINE: "1" }, triggers: { crons: ["* * * * *"] } }, null, 2));
}
function connect() {
  login();
  const id = findDb();
  if (!id) throw new Stop("인터넷 서버에 아직 올리지 않았어요. 먼저 1번을 해 주세요.");
  writeConfig(id);
}

/** 이메일 인증(Access)이 앞을 막고 있는가. 로그인하지 않은 채 불러서 Cloudflare 로그인 화면으로 넘기는지 본다. */
async function guarded(url) {
  let r;
  try { r = await fetch(`${url}/api/members`, { redirect: "manual", signal: AbortSignal.timeout(20_000) }); } catch (e) { throw new Stop(`${url} 에 연결하지 못했어요 (${e.cause?.code ?? e.message}). 몇 분 뒤에 다시 하거나, 병원 인터넷이 이 주소를 막는지 확인해 주세요.`); }
  try { return r.status >= 300 && r.status < 400 && new URL(r.headers.get("location") ?? "").hostname.endsWith(".cloudflareaccess.com"); } catch { return false; }
}
const NEED_GUARD = "이메일 인증(Access)이 아직 켜져 있지 않아요. 안내서의 「이메일 인증 켜기」를 먼저 해 주세요.";

async function upload() {
  login();
  let id = findDb();
  if (!id) {
    say("", "기록을 담을 데이터베이스를 만들어요(아시아 태평양 지역 희망).");
    wrangler(["d1", "create", NAME, "--location", "apac"], { quiet: true, why: "데이터베이스를 만들지 못했어요." });
    id = findDb();
    if (!id) throw new Stop("만든 데이터베이스를 찾지 못했어요. 1분 뒤에 다시 해 주세요.");
  }
  writeConfig(id);
  say("", "화면을 만들고 있어요.");
  const b = spawnSync(process.execPath, ["node_modules/vite/bin/vite.js", "build", "--logLevel", "warn"], { stdio: "inherit" });
  if (b.status !== 0) throw new Stop("화면을 만들지 못했어요. 바로 위의 오류를 확인해 주세요.");
  wrangler(["d1", "execute", NAME, "--remote", "-c", CONFIG, "-y", "--file", "schema.sql"], { why: "표를 만들지 못했어요." });
  const log = ".wrangler/deploy.ndjson";
  mkdirSync(".wrangler", { recursive: true });
  rmSync(log, { force: true });
  wrangler(["deploy", "-c", CONFIG], { env: { WRANGLER_OUTPUT_FILE_PATH: log }, why: "올리지 못했어요." });
  const targets = existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l)).filter(l => l.type === "deploy").flatMap(l => l.targets ?? []) : [];
  rmSync(log, { force: true });
  const host = targets.find(t => t.includes("workers.dev")), url = host ? (host.startsWith("http") ? host : `https://${host}`).replace(/\/$/, "") : readState().url;
  if (!url) throw new Stop("올리기는 끝났는데 주소를 찾지 못했어요. 위에 나온 workers.dev 주소를 알려 주세요.");
  saveState({ url });
  say("", "올렸어요. 접속 주소:", `  ${url}`, "");
  let safe = false;
  try { safe = await guarded(url); } catch (e) { say(`[확인 못 함] ${e.message}`); return; }
  say(safe ? "이메일 인증이 켜져 있어요." : `[주의] ${NEED_GUARD}\n켜기 전에는 이 주소에서 환자 정보를 적지 마세요.`);
}

function backup() {
  mkdirSync(BACKUP, { recursive: true });
  const at = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 19).replace("T", "_").replace(/:/g, ""), file = `${BACKUP}/업무보고_${at}.sql`;
  wrangler(["d1", "export", NAME, "--remote", "-c", CONFIG, "-y", "--output", file], { why: "백업을 받지 못했어요." });
  say("", `백업을 받았어요: ${file}`, "환자 이름과 전화번호가 들어 있어요. 메일이나 메신저로 보내지 말고 안전한 곳에 두세요.");
}

async function running() {
  try { await fetch("http://127.0.0.1:8787/api/health", { signal: AbortSignal.timeout(2000) }); return true; } catch { return false; }
}
async function move() {
  if (await running()) throw new Stop("「업무보고 실행」이 켜져 있어요. 그 검은 창을 닫고 다시 해 주세요.");
  connect();
  const { url } = readState();
  if (!url) throw new Stop("접속 주소를 몰라요. 1번을 한 번 더 한 뒤에 해 주세요.");
  if (!(await guarded(url))) throw new Stop(`${NEED_GUARD}\n인증 없이 환자 정보를 올리지 않도록 멈췄어요.`);
  // 예전 버전에서 쓰던 기록에는 없는 표가 있을 수 있어 먼저 더한다.
  wrangler(["d1", "execute", LOCAL, "--local", "-y", "--file", "schema.sql"], { quiet: true, why: "이 PC 의 기록을 열지 못했어요." });
  const mine = counts("--local"), there = counts("--remote");
  if (!mine.members || !mine.reports) throw new Stop("이 폴더에는 보고 기록이 없어요. 쓰던 폴더의 .wrangler 폴더를 이 폴더에 복사한 뒤 다시 해 주세요.");
  say("", `이 PC: 팀원 ${mine.members}명, 보고 ${mine.reports}건, 휴가 ${mine.leaves}건, 환자 연락처 ${mine.noshow_patients}건`, `인터넷 서버: 보고 ${there.reports}건`, "");
  if (there.reports || there.noshow_patients || there.leaves || there.journal) {
    say("[주의] 인터넷 서버에 이미 기록이 있어요. 계속하면 그 기록을 모두 지우고 이 PC 의 기록으로 바꿔요. 바꾸기 전에 백업을 받아 둬요.");
    if ((await ask("그래도 하려면 바꾸기 라고 적고 Enter: ")) !== "바꾸기") throw new Stop("옮기지 않았어요.");
    backup();
  } else if ((await ask("환자 정보가 Cloudflare 로 올라가요. 병원의 허락을 받았으면 옮기기 라고 적고 Enter: ")) !== "옮기기") throw new Stop("옮기지 않았어요.");
  const file = ".wrangler/move.sql";
  try {
    wrangler(["d1", "export", LOCAL, "--local", "-y", "--no-schema", ...TABLES.flatMap(t => ["--table", t]), "--output", file], { quiet: true, why: "이 PC 의 기록을 꺼내지 못했어요." });
    const rows = readFileSync(file, "utf8");
    if (rows.split("\n").some(l => Buffer.byteLength(l) > 99_000)) throw new Stop("너무 긴 보고가 한 건 있어 옮길 수 없어요. 이 글을 보내 주시면 고쳐 드릴게요.");
    writeFileSync(file, `${[...TABLES, ...SKIP].map(t => `DELETE FROM ${t};`).join("\n")}\n${rows}`);
    // 도중에 실패하면 Cloudflare 가 옮기기 전으로 되돌린다.
    wrangler(["d1", "execute", NAME, "--remote", "-c", CONFIG, "-y", "--file", file], { why: "기록을 옮기지 못했어요. 이 PC 의 기록은 그대로예요." });
  } finally { rmSync(file, { force: true }); }
  const after = counts("--remote"), bad = TABLES.filter(t => after[t] !== mine[t]);
  if (bad.length) throw new Stop(`옮긴 수가 맞지 않아요: ${bad.map(t => `${t} ${mine[t]} -> ${after[t]}`).join(", ")}. 다시 해 주세요. 이 PC 의 기록은 그대로예요.`);
  saveState({ moved: true });
  say("", `모두 옮겼어요. 표 ${TABLES.length}개의 수가 이 PC 와 같아요.`, `이제부터 ${url} 에서만 적어 주세요. 이 PC 의 기록은 지우지 않았어요.`);
}

const JOBS = { 1: upload, 2: move, 3: async () => { connect(); backup(); } };
try {
  if (!ensureInstalled()) throw new Stop("필요한 파일을 설치하지 못했어요.");
  say("", "업무보고 - 인터넷 서버(Cloudflare)", "", "  1. 프로그램 올리기 (처음 올릴 때, 새 버전으로 바꿀 때)", "  2. 이 PC 의 기록 옮기기 (처음 한 번만)", "  3. 인터넷 서버의 기록 백업 받기", "");
  const job = JOBS[await ask("번호를 적고 Enter: ")];
  if (!job) throw new Stop("1, 2, 3 가운데 하나를 적어 주세요.");
  await job();
} catch (e) {
  process.exitCode = 1;
  say("", `[멈춤] ${e instanceof Stop ? e.message : e.stack}`, "");
} finally { rl.close(); }
