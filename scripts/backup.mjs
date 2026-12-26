// 매일 백업과 되돌리기.
// 켜져 있는 기록 파일을 그냥 베끼면 깨질 수 있어, 백업은 서버(worker 의 /api/backup)가 한순간의 내용을 읽어 준 것을 받아 적는다.
// 되돌리기는 프로그램이 꺼져 있을 때만 하고, 되돌리기 직전의 기록도 백업으로 남긴다.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { HOME, root } from "./pc.mjs";

export const BACKUPS = join(HOME, "backup");
const KEEP = { daily: 30, before: 5 };
const FILE = /^(daily|before)-(\d{4}-\d{2}-\d{2})-(\d{2})(\d{2})(\d{2})\.json\.gz$/;
const STATE = join(root, ".wrangler", "state");
const two = n => String(n).padStart(2, "0");
const day = d => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const q = name => `"${String(name).replaceAll('"', '""')}"`;

/** 새것부터. kind 는 daily(매일) 또는 before(되돌리기 직전) */
export function listBackups() {
  let names = [];
  try { names = readdirSync(BACKUPS); } catch { return []; }
  return names.flatMap(name => {
    const m = FILE.exec(name);
    return m ? [{ name, path: join(BACKUPS, name), kind: m[1], day: m[2], at: `${m[2]} ${m[3]}:${m[4]}`, key: `${m[2]}${m[3]}${m[4]}${m[5]}` }] : [];
  }).sort((a, b) => (a.key < b.key ? 1 : -1));
}

/** 백업 파일을 읽고 모양을 확인한다. 끝까지 적히지 않았거나 다른 파일이면 오류를 낸다. */
export function readBackup(path) {
  let v;
  try { v = JSON.parse(gunzipSync(readFileSync(path)).toString("utf8")); } catch { throw new Error("백업 파일을 읽을 수 없어요"); }
  if (v?.app !== "pt-daily-report" || !Array.isArray(v.schema) || !v.rows?.members?.length) throw new Error("업무보고의 백업 파일이 아니에요");
  return v;
}

/** 다 적고 다시 읽어 본 뒤에만 이름을 붙인다. 오래된 것은 새 백업이 잘 만들어진 다음에 지운다. */
function save(kind, dump, when = new Date()) {
  mkdirSync(BACKUPS, { recursive: true });
  const path = join(BACKUPS, `${kind}-${day(when)}-${two(when.getHours())}${two(when.getMinutes())}${two(when.getSeconds())}.json.gz`), part = `${path}.part`;
  writeFileSync(part, gzipSync(JSON.stringify({ app: "pt-daily-report", ...dump })), { flush: true });
  try { readBackup(part); } catch (e) { rmSync(part, { force: true }); throw e; }
  renameSync(part, path);
  for (const old of listBackups().filter(b => b.kind === kind).slice(KEEP[kind])) rmSync(old.path, { force: true });
  return path;
}

let retryAt = 0;
/** 오늘 백업이 없으면 만든다. dev.mjs 가 1분마다 부른다. 실패하면 10분 뒤에 다시 한다. */
export async function backupDaily(api, key) {
  const today = day(new Date());
  if (Date.now() < retryAt || listBackups().some(b => b.kind === "daily" && b.day === today)) return;
  try {
    const r = await fetch(`${api}/api/backup`, { method: "POST", headers: { "x-backup-key": key }, signal: AbortSignal.timeout(50_000) });
    if (!r.ok) throw new Error(`서버 응답 ${r.status}`);
    save("daily", await r.json());
    console.log(`오늘 백업을 만들었어요: ${BACKUPS}`);
  } catch (e) {
    retryAt = Date.now() + 600_000;
    console.error(`백업하지 못했어요 (${e.message}). 10분 뒤에 다시 할게요.`);
  }
}

// ── 아래는 프로그램이 꺼져 있을 때만 부른다. 기록 파일을 직접 연다. ──

/** 기록 파일. wrangler 가 따로 두는 metadata.sqlite 는 뺀다. */
function dbFile() {
  const dir = join(STATE, "v3", "d1", "miniflare-D1DatabaseObject");
  let names = [];
  try { names = readdirSync(dir).filter(f => f.endsWith(".sqlite") && f !== "metadata.sqlite"); } catch { /* 폴더가 없으면 기록도 없다 */ }
  if (names.length > 1) throw new Error("기록 파일이 여러 개라 어느 것인지 알 수 없어요");
  return names.length ? join(dir, names[0]) : null;
}
async function open(path) {
  let sqlite;
  process.removeAllListeners("warning"); // 아직 시험 기능이라는 영어 안내가 되돌리기 화면에 섞이지 않게 한다.
  try { sqlite = await import("node:sqlite"); } catch { throw new Error("Node.js 가 오래된 버전이에요. https://nodejs.org 에서 LTS 버전을 설치한 뒤 다시 해 주세요"); }
  return new sqlite.DatabaseSync(path, { enableForeignKeyConstraints: false });
}
const OWN = "name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\'";
const schemaOf = db => db.prepare(`SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND ${OWN} ORDER BY type = 'table' DESC, rowid`).all();

async function saveBefore() {
  const file = dbFile();
  if (!file) return null;
  const db = await open(file);
  try {
    const schema = schemaOf(db), rows = {};
    for (const t of schema) if (t.type === "table") rows[t.name] = db.prepare(`SELECT * FROM ${q(t.name)}`).all();
    return save("before", { schema, rows, seq: db.prepare("SELECT name, seq FROM sqlite_sequence").all() });
  } finally { db.close(); }
}

async function fill({ schema, rows, seq = [] }) {
  const file = dbFile();
  if (!file) throw new Error("새 기록 파일을 만들지 못했어요");
  const db = await open(file);
  try {
    db.exec("BEGIN IMMEDIATE");
    for (const t of schemaOf(db)) if (t.type === "table") db.exec(`DROP TABLE ${q(t.name)}`);
    for (const t of schema) db.exec(t.sql);
    for (const t of schema) {
      if (t.type !== "table" || !rows[t.name]?.length) continue;
      const cols = Object.keys(rows[t.name][0]);
      const put = db.prepare(`INSERT INTO ${q(t.name)} (${cols.map(q).join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`);
      for (const r of rows[t.name]) put.run(...cols.map(c => r[c]));
    }
    // 지운 줄의 번호가 다시 쓰이지 않게, 다음 번호도 백업한 때로 맞춘다.
    for (const s of seq) {
      db.prepare("DELETE FROM sqlite_sequence WHERE name = ?").run(s.name);
      db.prepare("INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)").run(s.name, s.seq);
    }
    db.exec("COMMIT");
    for (const t of schema) {
      if (t.type === "table" && db.prepare(`SELECT COUNT(*) AS n FROM ${q(t.name)}`).get().n !== (rows[t.name]?.length ?? 0)) throw new Error(`${t.name} 의 줄 수가 백업과 달라요`);
    }
  } finally { db.close(); }
}

/** 백업을 이 폴더의 기록으로 만든다. 도중에 실패하면 원래 기록을 그대로 돌려놓는다. */
export async function restore(dump) {
  let kept = null;
  try { kept = await saveBefore(); } catch (e) { console.warn(`지금 기록은 읽을 수 없어 폴더째 남겨 둘게요 (${e.message}).`); }
  const old = `${STATE}-before-${Date.now()}`;
  let moved = false;
  try { renameSync(STATE, old); moved = true; } catch (e) { if (e.code !== "ENOENT") throw new Error(`기록 파일을 다른 프로그램이 쓰고 있어요 (${e.code}). PC를 다시 시작한 뒤 해 주세요`); }
  try {
    const r = spawnSync(process.execPath, ["scripts/db-init.mjs"], { cwd: root, encoding: "utf8", env: { ...process.env, CI: "1" } });
    if (r.status !== 0) throw new Error(`새 기록 파일을 만들지 못했어요\n${r.stderr ?? ""}`);
    await fill(dump);
  } catch (e) {
    rmSync(STATE, { recursive: true, force: true });
    if (moved) renameSync(old, STATE);
    throw e;
  }
  // 직전 기록을 백업으로 남겼으면 폴더째 남긴 것은 필요 없다.
  if (moved && kept) rmSync(old, { recursive: true, force: true });
  return kept ? basename(kept) : moved ? old : "";
}

export const describe = d => `팀원 ${d.rows.members.length}명, 보고 ${d.rows.reports?.length ?? 0}건`;
export const sizeOf = path => `${Math.max(1, Math.round(statSync(path).size / 1024)).toLocaleString()}KB`;
