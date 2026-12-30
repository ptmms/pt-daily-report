// /api 는 여기서, 나머지 화면은 정적 파일(ASSETS)이 처리한다.
import { Hono, type Context, type MiddlewareHandler } from "hono";
import { LIMIT_DEFAULT } from "../src/noshow";
import { applyDefaults, keepDefaults, readDefaults, renewDefaults } from "./defaults";
import { type Config, type EndReport, type Fills, type DoneRow, type Leave, type StartReport, ADMIN_VIEWS, DUTY_KEYS, FILL_KEYS, dutyId, fillId, metrics, isWorkday, meanFills, type ActivityMark, type DateRange, type JournalRepeat, type Grant, GRANTS, OTHER, activityBasis, nameKey, normalizeEnd, type Half, type View, type Views, DEFAULT_PIN, MAIN_TX, PARTS, REPORT_VIEWS, SEED_MEMBERS, VIEW_MENUS, addDays, activityProposal, carryStart, cleanIds, cleanMenuColors, cleanPrefs, cleanRepeat, cleanTotals, cleanUi, cleanViews, cleanWidth, equipUses, menuOrder, mergeConfig, normalizeStart, rangeDates, shiftMonth, storedViews, todayKst, toggleDay, viewsOf } from "../src/domain";
import { type Env, type Me, bad, bearerToken, checkSecret, clean, describeError, hashSecret, isDate, now, rateLimited, realDate, writeSetting } from "./lib";
import { autoTick, noshowRoutes } from "./noshow";
import { LUNAR_YEARS, monthDays } from "../src/lunar";
import { EVERY, FIXED_MAX, type Fixed, applyFixed, dowOf, isOn } from "../src/fixed";
import { type Loaded, type LoadedItem, addLoaded, cleanLoaded, followLoaded, listOf, turnLoaded } from "../src/lib/schedule";
import { type DischargeStat, type StayStat, dischargeStats, stayStats, stayWindow } from "../src/stay";
import { saturdayRoutes } from "./saturday";
import { compRoutes } from "./comp";
import { jobRoutes, todoRoutes } from "./job";
import { externalRoutes } from "./external";


const app = new Hono<Env>().basePath("/api");
const KINDS = ["start", "end"];

app.use("*", async (c, next) => {
  await next();
  c.header("cache-control", "no-store");
  c.header("x-robots-tag", "noindex");
});

// 첫 요청 때 팀원 명단을 만든다(팀원이 하나도 없을 때만). 처음 요청이 한꺼번에 와도 명단이 두 번 들어가지 않게, 한 줄마다 지금 인원이 차례와 맞을 때만 넣는다.
let seeded = false;
app.use("*", async (c, next) => {
  if (!seeded) {
    const row = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM members").first<{ n: number }>();
    if (!row?.n) {
      const stmts = [];
      for (const [i, m] of SEED_MEMBERS.entries())
        stmts.push(c.env.DB.prepare("INSERT INTO members (name, part, role, pin_hash, sort) SELECT ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM members) = ?").bind(m.name, m.part, m.role, await hashSecret(DEFAULT_PIN), i, i));
      await c.env.DB.batch(stmts);
    }
    // 새 버전에 맞추는 일이다. 하나가 안 되더라도 모두가 못 쓰게 되지 않도록, 적어 두고 넘어간다. 다음에 켤 때 다시 한다.
    for (const [name, job] of Object.entries({ prepare, keepConfig, keepDefaults, renewDefaults }))
      try { await job(c.env.DB); } catch (e) { console.error(`[start] ${name}\n${describeError(e)}`); }
    seeded = true;
  }
  await next();
});

/**
 * 휴가·반차가 있는 날의 시작 전 보고는 오전반휴·오후반휴를 휴가 메뉴와 똑같이 맞춘다(휴가는 둘 다, 반차는 그쪽만). 휴가가 없는 날은 건드리지 않는다.
 * where 는 reports 의 줄을 고르는 고정된 조건 글이고, 값은 binds 로만 넣는다.
 */
function syncOff(db: D1Database, where: string, ...binds: unknown[]) {
  const all = "EXISTS (SELECT 1 FROM leaves l WHERE l.member_id = reports.member_id AND reports.work_date BETWEEN l.start_date AND l.end_date)";
  const half = (h: string) => `EXISTS (SELECT 1 FROM half_leaves h WHERE h.member_id = reports.member_id AND h.day = reports.work_date AND h.half IN (${h}))`;
  const on = (h: string) => `(${all} OR ${half(h)})`, is = (k: string) => `COALESCE(json_extract(data, '$.${k}'), 0)`;
  return db.prepare(`UPDATE reports SET data = json_set(data, '$.halfAm', json(CASE WHEN ${on("'am'")} THEN 'true' ELSE 'false' END), '$.halfPm', json(CASE WHEN ${on("'pm'")} THEN 'true' ELSE 'false' END)), updated_at = ?
    WHERE kind = 'start' AND ${where} AND ${on("'am', 'pm'")} AND (${is("halfAm")} <> ${on("'am'")} OR ${is("halfPm")} <> ${on("'pm'")})`).bind(now(), ...binds);
}
/** 새 버전으로 처음 켤 때: 예전에 넣은 휴가를 오늘부터의 보고에 맞추고, 본인이 낸 지난 보고로 사본(own_starts)을 한 번 채운다. */
const prepare = (db: D1Database) => db.batch([
  syncOff(db, "work_date >= ?", todayKst()),
  // 다른 사람이 고친 보고는 본인이 낸 내용이 남아 있지 않아 넣지 않는다. submitted_at 이 빈 것은 엑셀로 넣은 보고다.
  db.prepare(`INSERT OR IGNORE INTO own_starts (member_id, work_date, data, saved_at) SELECT member_id, work_date, data, submitted_at FROM reports
    WHERE kind = 'start' AND edited_by = '' AND submitted_at <> '' AND NOT EXISTS (SELECT 1 FROM app_config WHERE key = 'own_starts_ready')`),
  db.prepare("INSERT OR IGNORE INTO app_config (key, value, updated_at) VALUES ('own_starts_ready', '1', ?)").bind(now()),
  // 메뉴 순서의 처음 값: 이 버전을 처음 켤 때 팀장이 보고 있던 순서(바꾼 적이 없으면 null = MENUS). 한 번만 적는다.
  db.prepare(`INSERT OR IGNORE INTO app_config (key, value, updated_at) SELECT 'menu_default', COALESCE((SELECT CASE WHEN json_valid(p.value) THEN json_extract(p.value, '$.menu') END
    FROM members m JOIN member_prefs p ON p.member_id = m.id WHERE m.role = 'leader' AND m.active = 1 ORDER BY m.sort, m.id LIMIT 1), 'null'), ?`).bind(now()),
  // 주시환자 기준을 3회 또는 30% 로 한 번 맞춘다(민상의 요청). 그 뒤에 바꾼 기준은 건드리지 않는다.
  db.prepare(`INSERT INTO app_config (key, value, updated_at) SELECT 'noshow_limit', ?, ? WHERE NOT EXISTS (SELECT 1 FROM app_config WHERE key = 'noshow_limit_set')
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`).bind(JSON.stringify(LIMIT_DEFAULT), now()),
  db.prepare("INSERT OR IGNORE INTO app_config (key, value, updated_at) VALUES ('noshow_limit_set', '1', ?)").bind(now()),
]);

/** 지금 쓰는 설정값을 빠짐없이 한 번 적어 둔다. 손대지 않아 코드의 처음 값을 따르던 항목도, 새 버전에서 처음 값이 바뀌어도 그대로 남는다. */
async function keepConfig(db: D1Database) {
  const { results } = await db.prepare("SELECT key, value FROM app_config WHERE key IN ('config', 'config_kept')").all<{ key: string; value: string }>(), raw = results.find(r => r.key === "config")?.value;
  if (results.some(r => r.key === "config_kept")) return;
  let old: object | null = null;
  try { old = raw ? JSON.parse(raw) : null; } catch { return; /* 읽지 못하는 설정은 덮지 않는다 */ }
  // 그 사이 누가 설정을 바꿨으면 덮지 않게, 읽었던 값 그대로일 때만 바꾼다.
  await db.batch([
    db.prepare("INSERT INTO app_config (key, value, updated_at) VALUES ('config', ?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at WHERE app_config.value = ?3").bind(JSON.stringify(mergeConfig(old)), now(), raw ?? ""),
    db.prepare("INSERT OR IGNORE INTO app_config (key, value, updated_at) VALUES ('config_kept', '1', ?)").bind(now()),
  ]);
}

app.get("/health", c => c.json({ ok: true }));
// 「업무보고 접속.bat」이 쓰던 크롬에 탭으로 연 뒤, 화면이 정말 열렸는지 확인하는 번호표. 이 컴퓨터의 메모리에만 잠깐 둔다.
const opened = new Set<string>();
const ticket = (v: string | undefined) => (/^\d{1,12}$/.test(v ?? "") ? v! : "");
app.get("/open", c => {
  const k = ticket(c.req.query("k"));
  if (k) { opened.add(k); if (opened.size > 100) opened.delete(opened.values().next().value!); }
  c.header("cache-control", "no-store");
  return c.redirect("/");
});
app.get("/opened", c => { c.header("cache-control", "no-store"); return opened.has(ticket(c.req.query("k"))) ? c.json({ ok: true }) : bad(c, "아직 열리지 않았어요", 404); });

async function isDelegate(db: D1Database, memberId: number) {
  const t = todayKst();
  const r = await db.prepare("SELECT id FROM delegations WHERE member_id = ? AND revoked_at IS NULL AND start_date <= ? AND (end_date IS NULL OR end_date >= ?) LIMIT 1").bind(memberId, t, t).first();
  return !!r;
}

const auth: MiddlewareHandler<Env> = async (c, next) => {
  const token = bearerToken(c.req.header("authorization"));
  if (!token) return bad(c, "로그인이 필요해요", 403);
  const me = await c.env.DB.prepare("SELECT m.id, m.name, m.part, m.role, m.must_change FROM sessions s JOIN members m ON m.id = s.member_id WHERE s.token = ? AND s.expires_at > ? AND m.active = 1")
    .bind(token, Date.now()).first<Me>();
  if (!me) return bad(c, "로그인이 필요해요", 403);
  const leader = me.role === "leader";
  c.set("me", me);
  c.set("leader", leader);
  const admin = leader || (await isDelegate(c.env.DB, me.id));
  c.set("admin", admin);
  const own = leader ? [] : viewsOf(await readViews(c.env.DB), me.id);
  c.set("views", VIEW_MENUS.filter(k => leader || own.includes(k) || (admin && (ADMIN_VIEWS as readonly View[]).includes(k))));
  await next();
};
const adminOnly: MiddlewareHandler<Env> = async (c, next) => {
  // 현황판·통계·분석·엑셀은 같은 자료(range)를 읽으므로 그중 하나의 보기 권한만 있어도 된다.
  if (c.req.method === "GET" && (c.req.path === "/api/admin/range" || c.req.path === "/api/admin/version")) return c.get("views").some(k => (REPORT_VIEWS as readonly View[]).includes(k)) ? next() : bad(c, "관리자만 볼 수 있어요", 403);
  if (c.req.method === "GET" && c.req.path === "/api/admin/settings") return c.get("views").includes("settings") ? next() : bad(c, "설정 보기 권한이 없어요", 403);
  return c.get("admin") ? next() : bad(c, "관리자만 볼 수 있어요", 403);
};
/** 일일 보고(보고서, 지시사항)는 보기 권한에서 뺀 사람이 쓸 수 없다. 내 이력은 늘 볼 수 있다. */
const reportAccess: MiddlewareHandler<Env> = async (c, next) =>
  c.get("views").includes("report") || c.req.path === "/api/reports/history" ? next() : bad(c, "일일 보고 보기 권한이 없어요", 403);

async function readViews(db: D1Database): Promise<Views> {
  const r = await db.prepare("SELECT value FROM app_config WHERE key = 'viewers'").first<{ value: string }>();
  try { return storedViews(r ? JSON.parse(r.value) : null); } catch { return {}; }
}
/** 설정에서 따로 켜 주는 권한(GRANTS)을 받은 팀원 id. */
async function readEditors(db: D1Database, key: Grant): Promise<number[]> {
  const r = await db.prepare("SELECT value FROM app_config WHERE key = ?").bind(key).first<{ value: string }>();
  try { return cleanIds(r ? JSON.parse(r.value) : null); } catch { return []; }
}
/** 전체스케줄에서 모두의 환자를 고칠 수 있는가: 팀장, 위임 관리자, 설정에서 권한을 받은 팀원 */
const canEditAll = async (c: Context<Env>) => c.get("admin") || (await readEditors(c.env.DB, "schedule_editors")).includes(c.get("me").id);
const leaderOnly: MiddlewareHandler<Env> = async (c, next) => (c.get("leader") ? next() : bad(c, "팀장만 바꿀 수 있어요", 403));

// 팀장일지는 보기 권한을 받은 사람도 읽을 수 있고, 쓰기는 팀장만 한다.
const journalAccess: MiddlewareHandler<Env> = async (c, next) =>
  c.get("leader") || (c.req.method === "GET" && c.get("views").includes("journal")) ? next() : bad(c, "팀장만 할 수 있어요", 403);

const body = async (c: Context) => (await c.req.json().catch(() => ({}))) as Record<string, unknown>;

/**
 * 날마다의 평균(meanFills). 기간의 마감 보고에서 사람마다의 건수만 읽는다. 앞날은 넣지 않는다.
 * 점심은 줄 수를 세되, 외래환자는 이름이 같으면 하루 한 번이다(onceOut 과 같은 기준).
 */
async function readFills(db: D1Database, from: string, to: string, cfg: Config): Promise<Fills> {
  const end = [to, todayKst()].sort()[0];
  if (end < from || !FILL_KEYS.some(k => cfg.roomFill[k])) return meanFills([], [], [], new Set(), cfg);
  const name = "CASE WHEN j.type = 'object' THEN REPLACE(COALESCE(json_extract(j.value, '$.name'), ''), ' ', '') ELSE '' END";
  const [r, m, l, w] = await db.batch([
    db.prepare(`SELECT r.work_date, r.member_id, CAST(COALESCE(json_extract(r.data, '$.d3'), 0) AS REAL) d3, CAST(COALESCE(json_extract(r.data, '$.tetrax'), 0) AS REAL) tetrax,
      (SELECT COUNT(DISTINCT CASE WHEN ${name} = '' THEN NULL WHEN json_extract(j.value, '$.type') = '외래' THEN ${name} ELSE '#' || j.key END) FROM json_each(r.data, '$.lunch') j) lunch, COALESCE(json_extract(r.data, '$.lunchDuty'), 0) duty
      FROM reports r WHERE r.kind = 'end' AND r.work_date BETWEEN ? AND ?`).bind(from, end),
    db.prepare("SELECT id, part, role, active, created_at FROM members"),
    db.prepare("SELECT id, member_id, start_date, end_date FROM leaves WHERE start_date <= ? AND end_date >= ?").bind(end, from),
    db.prepare("SELECT DISTINCT work_date FROM reports WHERE work_date BETWEEN ? AND ?").bind(from, end),
  ]);
  return meanFills(r.results as DoneRow[], m.results as { id: number; part: string; role: string; active: number; created_at: string }[], l.results as Leave[], new Set((w.results as { work_date: string }[]).map(x => x.work_date)), cfg);
}
async function readConfig(db: D1Database) {
  const r = await db.prepare("SELECT value FROM app_config WHERE key = 'config'").first<{ value: string }>();
  const s = await readStay(db);
  return { ...mergeConfig(r ? JSON.parse(r.value) : null), stayAuto: s.days, stayRx: s.rx.days };
}
type Stay = StayStat & { rx: DischargeStat };
/** 지난해(1년이 안 되면 최초 기록일부터 최근 기록일까지)의 입원환자 평균 치료일수와 추가처방 후 퇴원일까지의 평균. 하루에 한 번만 계산해 두고 쓴다. */
let stay: { day: string; stat: Stay } | null = null;
async function readStay(db: D1Database): Promise<Stay> {
  const today = todayKst();
  if (stay?.day === today) return stay.stat;
  const r = await db.prepare("SELECT MIN(work_date) f, MAX(work_date) t FROM reports WHERE kind = 'start' AND work_date <= ?").bind(today).first<{ f: string | null; t: string | null }>();
  let stat: Stay = { days: 0, patients: 0, from: "", to: "", whole: false, rx: { days: 0, patients: 0, open: 0 } };
  if (r?.f && r.t) {
    const w = stayWindow(r.f, r.t, today), cfg = await db.prepare("SELECT value FROM app_config WHERE key = 'config'").first<{ value: string }>(), lunch = mergeConfig(cfg ? JSON.parse(cfg.value) : null).lunch;
    // 연말에 처방받고 새해에 퇴원한 환자도 셀 수 있게 스케줄은 석 달 더 본다. 앞날에 미리 낸 스케줄은 뺀다.
    const after = addDays(w.to, 90), end = after < today ? after : today;
    type Raw = { work_date: string; member_id: number; data: string };
    const [a, b] = await db.batch([
      db.prepare("SELECT work_date, member_id, data FROM reports WHERE kind = 'start' AND work_date BETWEEN ? AND ?").bind(w.from, end),
      db.prepare("SELECT work_date, member_id, data FROM reports WHERE kind = 'end' AND work_date BETWEEN ? AND ? AND json_array_length(data, '$.extra') > 0").bind(w.from, w.to),
    ]);
    const parse = (l: unknown[]) => (l as Raw[]).map(x => ({ ...x, data: JSON.parse(x.data) as unknown })), starts = parse(a.results);
    stat = { ...stayStats(starts.filter(x => x.work_date <= w.to), lunch), ...w, rx: dischargeStats(starts, parse(b.results), lunch) };
  }
  stay = { day: today, stat };
  return stat;
}

// --- 권한이 바뀐 것 알리기 ---
/** 팀원마다의 지금 권한. 만료된 위임도 그날부터 빠진다. */
async function readAccess(db: D1Database, ids: number[]): Promise<Map<number, string[]>> {
  const t = todayKst(), [views, dels, ...lists] = await Promise.all([
    readViews(db),
    db.prepare("SELECT DISTINCT member_id FROM delegations WHERE revoked_at IS NULL AND start_date <= ? AND (end_date IS NULL OR end_date >= ?)").bind(t, t).all<{ member_id: number }>(),
    ...GRANTS.map(g => readEditors(db, g.key)),
  ]);
  return new Map(ids.map(id => [id, [...viewsOf(views, id).map(v => `view:${v}`), ...GRANTS.filter((_, i) => lists[i].includes(id)).map(g => `edit:${g.key}`), ...(dels.results.some(d => d.member_id === id) ? ["delegate"] : [])]]));
}
/** 권한을 바꾸기 바로 전에 부른다. 아직 한 번도 확인한 적이 없는 팀원도 바뀐 것을 알 수 있게 지금 권한을 적어 둔다. */
const beforeAccess: MiddlewareHandler<Env> = async (c, next) => {
  const { results } = await c.env.DB.prepare("SELECT id FROM members WHERE active = 1 AND role <> 'leader' AND id NOT IN (SELECT member_id FROM seen_access)").all<{ id: number }>();
  if (results.length) await c.env.DB.batch([...(await readAccess(c.env.DB, results.map(x => x.id)))].map(([id, l]) => c.env.DB.prepare("INSERT OR IGNORE INTO seen_access (member_id, value, updated_at) VALUES (?, ?, ?)").bind(id, JSON.stringify(l), now())));
  await next();
};

// --- 로그인 ---------------------------------------------------------------------------------
app.get("/members", async c => {
  const { results } = await c.env.DB.prepare("SELECT id, name, part, role, sort FROM members WHERE active = 1 ORDER BY sort, id").all();
  return c.json({ members: results });
});

app.post("/login", async c => {
  const b = await body(c);
  const id = Number(b.memberId), pin = clean(b.pin, 20);
  if (await rateLimited(c, `login:${id}`, 10, 600)) return bad(c, "비밀번호를 여러 번 틀렸어요. 10분 뒤에 다시 해 주세요", 429);
  const m = await c.env.DB.prepare("SELECT id, pin_hash FROM members WHERE id = ? AND active = 1").bind(id).first<{ id: number; pin_hash: string }>();
  if (!m || !pin || !(await checkSecret(m.pin_hash, pin))) return bad(c, "비밀번호가 맞지 않아요", 403);
  const token = [...crypto.getRandomValues(new Uint8Array(24))].map(x => x.toString(16).padStart(2, "0")).join("");
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(Date.now()),
    c.env.DB.prepare("INSERT INTO sessions (token, member_id, expires_at) VALUES (?, ?, ?)").bind(token, m.id, Date.now() + 14 * 3600e3),
  ]);
  return c.json({ token });
});

app.use("/me/*", auth);
app.use("/me", auth);
app.use("/config", auth);
app.use("/reports/*", auth, reportAccess);
app.use("/reports", auth, reportAccess);
app.use("/leaves/*", auth);
app.use("/leaves", auth);
app.use("/schedule", auth);
app.use("/schedule/*", auth);
app.use("/equip/*", auth, reportAccess);
app.use("/instructions", auth, reportAccess);
app.use("/instructions/*", auth, reportAccess);
app.use("/journal/*", auth, journalAccess);
app.use("/journal", auth, journalAccess);
app.use("/admin/*", auth, adminOnly);
app.use("/noshow/*", auth);
app.use("/noshow", auth);
app.use("/saturday/*", auth);
app.use("/saturday", auth);
app.route("/noshow", noshowRoutes({ readConfig, leaderOnly, grants: readEditors }));
app.route("/saturday", saturdayRoutes({ leaderOnly, editors: db => readEditors(db, "saturday_editors"), readConfig }));
for (const p of ["/comp", "/jobs", "/todos", "/external"]) { app.use(p, auth); app.use(`${p}/*`, auth); }
app.route("/comp", compRoutes({ editors: db => readEditors(db, "comp_editors") }));
app.route("/jobs", jobRoutes());
app.route("/external", externalRoutes());
app.route("/todos", todoRoutes());
// 로그인 없이 부르지만, 정해 둔 시각이 된 자동 문자를 확인하는 일만 한다.
app.post("/sms-tick", async c => { await autoTick(c.env, readConfig); return c.json({ ok: true }); });
/** 매일 백업. scripts/dev.mjs 가 켤 때마다 새로 만든 열쇠를 아는 곳에만 모든 표를 준다. 열쇠가 없는 곳(인터넷 서버)에서는 없는 주소다. */
const localOnly: MiddlewareHandler<Env> = async (c, next) => {
  const key = c.env.BACKUP_KEY, got = c.req.header("x-backup-key") ?? "";
  if (!key || got.length !== key.length) return c.notFound();
  let diff = 0;
  for (let i = 0; i < key.length; i++) diff |= key.charCodeAt(i) ^ got.charCodeAt(i);
  return diff ? c.notFound() : next();
};
// 설정 기본값(worker/defaults.ts)도 같은 열쇠로만 주고받는다.
app.get("/defaults", localOnly, async c => c.json({ defaults: await readDefaults(c.env.DB) }));
app.put("/defaults", localOnly, async c => c.json({ applied: await applyDefaults(c.env.DB, await body(c)) }));
app.post("/backup", localOnly, async c => {
  const schema = (await c.env.DB.prepare("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\' ORDER BY type = 'table' DESC, rowid").all<{ type: string; name: string; sql: string }>()).results;
  const tables = schema.filter(t => t.type === "table").map(t => t.name);
  // batch 는 한 번에 처리되므로 표마다 읽은 때가 어긋나지 않는다.
  const read = await c.env.DB.batch([...tables.map(t => `SELECT * FROM "${t.replaceAll('"', '""')}"`), "SELECT name, seq FROM sqlite_sequence"].map(q => c.env.DB.prepare(q)));
  return c.json({ schema, rows: Object.fromEntries(tables.map((t, i) => [t, read[i].results])), seq: read[tables.length].results });
});

/** 내가 받은 고치기 권한. 팀장은 모두 할 수 있으므로 표시하지 않는다. */
const ownGrants = async (c: Context<Env>): Promise<Grant[]> => {
  if (c.get("leader")) return [];
  const has = await Promise.all(GRANTS.map(async g => (await readEditors(c.env.DB, g.key)).includes(c.get("me").id)));
  return GRANTS.filter((_, i) => has[i]).map(g => g.key);
};
app.get("/me", async c => c.json({ me: c.get("me"), admin: c.get("admin"), leader: c.get("leader"), views: c.get("views"), grants: await ownGrants(c), ...(await Promise.all([readPrefs(c.env.DB, c.get("me").id), defaultMenu(c.env.DB)]).then(([p, first]) => ({ menu: menuOrder(p.menu ?? first), menuColors: cleanMenuColors(p.menuColors), journalWidth: cleanWidth(p.journalWidth), ui: cleanUi(p.ui) }))), today: todayKst() }));

// 마지막으로 확인한 뒤 내 권한에서 달라진 것. 처음 묻는 사람은 지금 권한을 적어 두기만 한다.
app.get("/me/access", async c => {
  const id = c.get("me").id, db = c.env.DB;
  if (c.get("leader")) return c.json({ added: [], removed: [], current: [] });
  const [current, r] = await Promise.all([readAccess(db, [id]).then(m => m.get(id)!), db.prepare("SELECT value FROM seen_access WHERE member_id = ?").bind(id).first<{ value: string }>()]);
  let seen: string[] = current;
  if (r) { try { seen = JSON.parse(r.value); } catch { /* 깨진 값은 바뀐 것이 없는 것으로 본다 */ } }
  else await db.prepare("INSERT OR IGNORE INTO seen_access (member_id, value, updated_at) VALUES (?, ?, ?)").bind(id, JSON.stringify(current), now()).run();
  return c.json({ added: current.filter(k => !seen.includes(k)), removed: seen.filter(k => !current.includes(k)), current });
});
/** 확인. 화면에 보여 준 권한(current)을 적어, 그 사이 또 바뀐 것은 다시 알린다. */
app.post("/me/access", async c => {
  const l = (await body(c)).current, current = (Array.isArray(l) ? l : []).map(k => clean(k, 40)).filter(Boolean).slice(0, 40);
  await c.env.DB.prepare("INSERT INTO seen_access (member_id, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(member_id) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").bind(c.get("me").id, JSON.stringify(current), now()).run();
  return c.json({ ok: true });
});

app.post("/me/logout", async c => {
  await c.env.DB.prepare("DELETE FROM sessions WHERE token = ?").bind(bearerToken(c.req.header("authorization"))).run();
  return c.json({ ok: true });
});

app.post("/me/pin", async c => {
  const b = await body(c), me = c.get("me");
  const current = clean(b.current, 20), next = clean(b.next, 20);
  if (!/^\d{4,8}$/.test(next)) return bad(c, "비밀번호는 숫자 4~8자리로 정해 주세요");
  if (next === DEFAULT_PIN) return bad(c, "처음 비밀번호와 다른 번호로 정해 주세요");
  const m = await c.env.DB.prepare("SELECT pin_hash FROM members WHERE id = ?").bind(me.id).first<{ pin_hash: string }>();
  if (!m || !(await checkSecret(m.pin_hash, current))) return bad(c, "지금 비밀번호가 맞지 않아요", 403);
  await c.env.DB.prepare("UPDATE members SET pin_hash = ?, must_change = 0 WHERE id = ?").bind(await hashSecret(next), me.id).run();
  return c.json({ ok: true });
});

app.get("/config", async c => c.json({ config: await readConfig(c.env.DB) }));

/** 메뉴를 끌어서 바꾼 적이 없는 사람에게 보일 순서 */
async function defaultMenu(db: D1Database): Promise<unknown> {
  const r = await db.prepare("SELECT value FROM app_config WHERE key = 'menu_default'").first<{ value: string }>();
  try { return r && JSON.parse(r.value); } catch { return null; }
}
// 개인 설정: 추가처방·토요외래·점심시간 치료의 묶음 버튼, 메뉴 순서(menu), 팀장일지 달력 너비(journalWidth). 따로 저장하고 서로 지우지 않는다.
async function readPrefs(db: D1Database, id: number): Promise<Record<string, unknown>> {
  const r = await db.prepare("SELECT value FROM member_prefs WHERE member_id = ?").bind(id).first<{ value: string }>();
  try { return (r && JSON.parse(r.value)) || {}; } catch { return {}; /* 깨진 값은 빈 설정으로 */ }
}
const writePrefs = (db: D1Database, id: number, v: unknown) =>
  db.prepare("INSERT INTO member_prefs (member_id, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(member_id) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
    .bind(id, JSON.stringify(v), now()).run();
// 설정이나 내 화면 설정이 바뀌었는지 짧게 묻는다. 달라졌을 때만 화면이 다시 읽는다(다른 PC 에서 바꾼 것이 켜 둔 화면에도 나온다).
app.get("/me/stamp", async c => {
  const [a, b] = await c.env.DB.batch<{ t: string }>([
    c.env.DB.prepare("SELECT updated_at t FROM app_config WHERE key = 'config'"),
    c.env.DB.prepare("SELECT updated_at t FROM member_prefs WHERE member_id = ?").bind(c.get("me").id),
  ]);
  return c.json({ stamp: `${a.results[0]?.t ?? ""}|${b.results[0]?.t ?? ""}` });
});
app.put("/me/ui", async c => {
  const id = c.get("me").id, old = await readPrefs(c.env.DB, id), ui = { ...cleanUi(old.ui), ...cleanUi((await body(c)).ui) };
  await writePrefs(c.env.DB, id, { ...old, ui });
  return c.json({ ui });
});
app.get("/me/prefs", async c => c.json({ prefs: cleanPrefs(await readPrefs(c.env.DB, c.get("me").id)) }));
app.put("/me/prefs", async c => {
  const id = c.get("me").id, prefs = cleanPrefs((await body(c)).prefs);
  await writePrefs(c.env.DB, id, { ...(await readPrefs(c.env.DB, id)), ...prefs });
  return c.json({ prefs });
});
app.put("/me/menu", async c => {
  const id = c.get("me").id, menu = menuOrder((await body(c)).menu);
  await writePrefs(c.env.DB, id, { ...(await readPrefs(c.env.DB, id)), menu });
  return c.json({ menu });
});
app.put("/me/menu-colors", async c => {
  const id = c.get("me").id, menuColors = cleanMenuColors((await body(c)).colors);
  await writePrefs(c.env.DB, id, { ...(await readPrefs(c.env.DB, id)), menuColors });
  return c.json({ menuColors });
});
app.put("/me/journal-width", async c => {
  const id = c.get("me").id, journalWidth = cleanWidth((await body(c)).width);
  await writePrefs(c.env.DB, id, { ...(await readPrefs(c.env.DB, id)), journalWidth });
  return c.json({ journalWidth });
});

// --- 휴가·반차·행사 --------------------------------------------------------------------------
// 누구나 전체 일정을 보고 자기 것을 넣고 고치고 지운다. 관리자는 모두의 것을 다룬다.
app.get("/leaves", async c => {
  const from = c.req.query("from"), to = c.req.query("to");
  if (!isDate(from) || !isDate(to)) return bad(c, "기간을 골라 주세요");
  const me = c.get("me").id, [l, h, e, n, y] = await c.env.DB.batch([
    c.env.DB.prepare(`SELECT l.id, l.member_id, l.start_date, l.end_date, l.edited_by, m.name, m.part FROM leaves l JOIN members m ON m.id = l.member_id
      WHERE m.active = 1 AND l.start_date <= ? AND l.end_date >= ? ORDER BY l.start_date, m.sort, l.id`).bind(to, from),
    c.env.DB.prepare(`SELECT h.id, h.member_id, h.day, h.half, m.name, m.part FROM half_leaves h JOIN members m ON m.id = h.member_id
      WHERE m.active = 1 AND h.day BETWEEN ? AND ? ORDER BY h.day, m.sort`).bind(from, to),
    c.env.DB.prepare(`SELECT e.id, e.member_id, e.start_date, e.end_date, e.text, COALESCE(m.name, '') name FROM team_events e LEFT JOIN members m ON m.id = e.member_id
      WHERE e.start_date <= ? AND e.end_date >= ? ORDER BY e.start_date, e.id`).bind(to, from),
    // 「나만 보기」 메모는 쓴 사람에게만 보낸다. 팀장에게도 보내지 않는다.
    c.env.DB.prepare(`SELECT e.id, e.member_id, e.start_date, e.end_date, e.text, e.shared, COALESCE(m.name, '') name FROM leave_memos e LEFT JOIN members m ON m.id = e.member_id
      WHERE e.start_date <= ? AND e.end_date >= ? AND (e.shared = 1 OR e.member_id = ?) ORDER BY e.start_date, e.id`).bind(to, from, me),
    c.env.DB.prepare("SELECT b.id, b.member_id, b.name, b.cal, b.month, b.day, b.yearly, b.year, COALESCE(m.name, '') by, p.birthday_id IS NOT NULL hidden FROM team_birthdays b LEFT JOIN members m ON m.id = b.member_id LEFT JOIN private_birthdays p ON p.birthday_id = b.id WHERE p.birthday_id IS NULL OR b.member_id = ? ORDER BY b.id").bind(me),
  ]);
  // 휴가 메뉴를 못 보는 사람에게는 일일 보고에 쓰는 자기 것만 준다.
  if (!c.get("views").includes("leave")) {
    const mine = (x: unknown) => (x as { member_id: number }).member_id === me;
    return c.json({ leaves: l.results.filter(mine), halves: h.results.filter(mine), events: [], memos: [], birthdays: [], memoEditor: false });
  }
  return c.json({ leaves: l.results, halves: h.results, events: e.results, memos: n.results, birthdays: y.results, memoEditor: await canEditMemos(c) });
});
/** 다른 사람이 쓴 「전체보기」 메모를 고치고 지울 수 있는가 */
const canEditMemos = async (c: Context<Env>) => c.get("leader") || (await readEditors(c.env.DB, "memo_editors")).includes(c.get("me").id);
// 한 해 전체 휴가수(설정에서 팀장이 정한다). 관리자는 모두의 것을, 팀원은 자기 것만 본다.
async function readLeaveTotals(db: D1Database): Promise<Record<string, number>> {
  const r = await db.prepare("SELECT value FROM app_config WHERE key = 'leave_totals'").first<{ value: string }>();
  try { return cleanTotals(r ? JSON.parse(r.value) : null); } catch { return {}; }
}
app.get("/leaves/totals", async c => {
  if (!c.get("views").includes("leave")) return bad(c, "휴가 보기 권한이 없어요", 403);
  const all = await readLeaveTotals(c.env.DB), id = c.get("me").id;
  return c.json({ totals: c.get("admin") ? all : id in all ? { [id]: all[id] } : {} });
});
app.on(["POST", "DELETE"], "/leaves/*", async (c, next) => (c.get("views").includes("leave") ? next() : bad(c, "휴가 보기 권한이 없어요", 403)));

// 생일. 행사처럼 누구나 넣고, 넣은 사람과 관리자가 고치고 지운다. 달력에 놓는 날(음력 환산)은 화면이 셈한다.
async function oldBirthday(c: Context<Env>, id: number): Promise<Response | null> {
  const r = await c.env.DB.prepare("SELECT b.member_id, p.birthday_id hidden FROM team_birthdays b LEFT JOIN private_birthdays p ON p.birthday_id = b.id WHERE b.id = ?").bind(id).first<{ member_id: number; hidden: number | null }>();
  // 남의 「나만보기」 생일은 있다는 것도 알리지 않는다.
  if (!r || (r.hidden !== null && r.member_id !== c.get("me").id)) return bad(c, "이미 지워진 생일이에요. 새로고침해 주세요", 404);
  return c.get("admin") || r.member_id === c.get("me").id ? null : bad(c, "내가 넣은 생일만 고치고 지울 수 있어요", 403);
}
app.post("/leaves/birthdays", async c => {
  const b = await body(c), me = c.get("me"), name = clean(b.name, 40), cal = b.cal === "lunar" ? "lunar" : "solar", month = Number(b.month), day = Number(b.day), year = Number(b.year), id = b.id === undefined ? 0 : Number(b.id);
  if (!name) return bad(c, "누구의 생일인지 이름을 적어 주세요");
  if (![month, day, year].every(Number.isInteger) || month < 1 || month > 12 || day < 1 || day > monthDays(cal, month) || !LUNAR_YEARS.includes(year)) return bad(c, "생일 날짜를 확인해 주세요");
  const v = [name, cal, month, day, b.yearly ? 1 : 0, year, me.name, now()];
  if (id) {
    const no = await oldBirthday(c, id);
    if (no) return no;
    // 보이는 범위는 넣은 사람만 바꾼다.
    const own = "SELECT id FROM team_birthdays WHERE id = ? AND member_id = ?";
    await c.env.DB.batch([c.env.DB.prepare("UPDATE team_birthdays SET name = ?, cal = ?, month = ?, day = ?, yearly = ?, year = ?, edited_by = ?, updated_at = ? WHERE id = ?").bind(...v, id),
      c.env.DB.prepare(b.hidden ? `INSERT OR IGNORE INTO private_birthdays (birthday_id) ${own}` : `DELETE FROM private_birthdays WHERE birthday_id IN (${own})`).bind(id, me.id)]);
  } else await c.env.DB.batch([c.env.DB.prepare("INSERT INTO team_birthdays (name, cal, month, day, yearly, year, edited_by, updated_at, member_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(...v, me.id),
    ...(b.hidden ? [c.env.DB.prepare("INSERT INTO private_birthdays (birthday_id) VALUES (last_insert_rowid())")] : [])]);
  return c.json({ ok: true }, 201);
});
app.delete("/leaves/birthdays/:id", async c => {
  const id = Number(c.req.param("id")), no = await oldBirthday(c, id);
  if (no) return no;
  await c.env.DB.batch([c.env.DB.prepare("DELETE FROM team_birthdays WHERE id = ?").bind(id), c.env.DB.prepare("DELETE FROM private_birthdays WHERE birthday_id = ?").bind(id)]);
  return c.json({ ok: true });
});

const LEAVE_TABLE = { leave: "leaves", half: "half_leaves", event: "team_events", memo: "leave_memos" } as const;
type LeaveType = keyof typeof LEAVE_TABLE;
type OldLeave = { type: LeaveType; id: number; member_id: number; start: string; end: string; half: Half | ""; shared?: number; edited_by: string };
/** 고치거나 지울 것을 읽고 권한을 확인한다. */
async function oldLeave(c: Context<Env>, type: unknown, id: number): Promise<{ res: Response; old?: undefined } | { res?: undefined; old: OldLeave }> {
  if (type !== "leave" && type !== "half" && type !== "event" && type !== "memo") return { res: bad(c, "잘못된 요청이에요") };
  const r = await c.env.DB.prepare(type === "half" ? "SELECT member_id, day start, day end, half, edited_by FROM half_leaves WHERE id = ?" : `SELECT member_id, start_date start, end_date end, '' half, ${type === "memo" ? "shared, " : ""}edited_by FROM ${LEAVE_TABLE[type]} WHERE id = ?`)
    .bind(id).first<Omit<OldLeave, "type" | "id">>();
  // 다른 사람의 「나만 보기」 메모는 있는지도 알리지 않는다.
  if (!r || (type === "memo" && !r.shared && r.member_id !== c.get("me").id)) return { res: bad(c, "이미 지워졌거나 바뀐 일정이에요. 새로고침해 주세요", 404) };
  if (type === "memo") return r.member_id === c.get("me").id || (await canEditMemos(c)) ? { old: { ...r, type, id } } : { res: bad(c, "내가 쓴 메모만 고치고 지울 수 있어요", 403) };
  if (!c.get("admin") && r.member_id !== c.get("me").id) return { res: bad(c, type === "event" ? "내가 넣은 행사만 고치고 지울 수 있어요" : "내 휴가만 고치고 지울 수 있어요", 403) };
  return { old: { ...r, type, id } };
}
/** id 를 주면 그 번호로 넣는다. 고친 휴가가 먼저 입력한 순서(번호 순)를 지키게 한다. */
const addLeave = (c: Context<Env>, memberId: number, r: DateRange, by = c.get("me").name, id: number | null = null) =>
  c.env.DB.prepare("INSERT INTO leaves (id, member_id, start_date, end_date, edited_by, updated_at) VALUES (?, ?, ?, ?, ?, ?)").bind(id, memberId, r.start, r.end, by, now());
/** 휴가·반차를 시작 전 보고의 오전반휴·오후반휴에 옮긴다. */
function markOff(c: Context<Env>, memberId: number, r: DateRange, halves: Half[], on: boolean) {
  const set = halves.map(h => `'$.${h === "am" ? "halfAm" : "halfPm"}', json('${on}')`).join(", ");
  return [c.env.DB.prepare(`UPDATE reports SET data = json_set(data, ${set}), updated_at = ? WHERE member_id = ? AND work_date BETWEEN ? AND ? AND kind = 'start'`).bind(now(), memberId, r.start, r.end)];
}
const BOTH: Half[] = ["am", "pm"];
/** 옛 일정을 없애는 문장들. day 를 주면 이어진 휴가에서 그날만 빼고 나머지는 남긴다. */
function dropOld(c: Context<Env>, o: OldLeave, day?: string) {
  const stmts = [c.env.DB.prepare(`DELETE FROM ${LEAVE_TABLE[o.type]} WHERE id = ?`).bind(o.id)];
  if (o.type === "leave" || o.type === "half") stmts.push(...markOff(c, o.member_id, day ? { start: day, end: day } : o, o.half ? [o.half] : BOTH, false));
  if (o.type === "leave" && day) stmts.push(...toggleDay([{ start: o.start, end: o.end }], day).map((r, i) => addLeave(c, o.member_id, r, o.edited_by, i ? null : o.id)));
  return stmts;
}

/**
 * 넣기와 고치기. kind: leave(휴가) / am·pm(반차) / event(행사) / memo(메모, shared 로 나만 보기·전체보기). 떨어진 날은 ranges 로 여러 묶음을 한 번에 보낸다.
 * from { type, id, day } 을 주면 그것을 바꾼다. day 까지 주면 이어진 휴가에서 그날만 바꾼다.
 */
app.post("/leaves", async c => {
  const b = await body(c), me = c.get("me"), db = c.env.DB, kind = b.kind ?? "leave";
  if (kind !== "leave" && kind !== "am" && kind !== "pm" && kind !== "event" && kind !== "memo") return bad(c, "휴가 종류를 골라 주세요");
  const raw = (Array.isArray(b.ranges) ? b.ranges : []) as Partial<DateRange>[], text = clean(b.text, kind === "memo" ? 500 : 100);
  if (!raw.length || raw.length > 200) return bad(c, "날짜를 골라 주세요");
  if (kind === "event" && !text) return bad(c, "행사 내용을 적어 주세요");
  if (kind === "memo" && !text) return bad(c, "메모 내용을 적어 주세요");
  const ranges: DateRange[] = [];
  for (const r of raw) {
    if (!realDate(r?.start) || !realDate(r.end) || r.end < r.start) return bad(c, "시작일과 종료일을 확인해 주세요");
    if (r.end > addDays(r.start, 365)) return bad(c, "한 번에 1년까지만 넣을 수 있어요");
    ranges.push({ start: r.start, end: r.end });
  }
  ranges.sort((x, y) => x.start.localeCompare(y.start));
  if (ranges.some((r, i) => i > 0 && r.start <= ranges[i - 1].end)) return bad(c, "고른 날짜가 서로 겹쳐요");

  const f = b.from as { type?: unknown; id?: unknown; day?: unknown } | undefined;
  let old: OldLeave | undefined, day: string | undefined;
  if (f) {
    const x = await oldLeave(c, f.type, Number(f.id));
    if (x.res) return x.res;
    old = x.old;
    const group = (k: unknown) => (k === "event" || k === "memo" ? k : "leave");
    if (group(old.type) !== group(kind)) return bad(c, "휴가, 행사, 메모는 서로 바꿀 수 없어요. 지우고 새로 넣어 주세요");
    if (f.day !== undefined) {
      if (old.type !== "leave" || !realDate(f.day) || f.day < old.start || f.day > old.end) return bad(c, "그날 휴가가 바뀌었어요. 새로고침해 주세요", 409);
      day = f.day;
    }
  }
  const drop = old ? dropOld(c, old, day) : [];
  // 고친 것은 처음 넣은 번호를 이어받아 달력에서의 순서가 바뀌지 않는다. 하루만 떼어 고칠 때는 남은 휴가가 번호를 갖는다.
  const keep = (type: LeaveType, i: number) => (i === 0 && old?.type === type && (!day || old.start === old.end) ? old.id : null);

  if (kind === "memo") {
    // 다른 사람이 쓴 메모를 고칠 때는 쓴 사람과 보이는 범위를 그대로 둔다.
    const own = !old || old.member_id === me.id, shared = own ? (b.shared ? 1 : 0) : 1;
    await db.batch([...drop, ...ranges.map((r, i) => db.prepare("INSERT INTO leave_memos (id, member_id, start_date, end_date, text, shared, edited_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(keep("memo", i), old?.member_id ?? me.id, r.start, r.end, text, shared, me.name, now()))]);
    return c.json({ ok: true }, 201);
  }
  if (kind === "event") {
    // 고칠 때는 처음 넣은 사람을 그대로 둔다.
    await db.batch([...drop, ...ranges.map((r, i) => db.prepare("INSERT INTO team_events (id, member_id, start_date, end_date, text, edited_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(keep("event", i), old?.member_id ?? me.id, r.start, r.end, text, me.name, now()))]);
    return c.json({ ok: true }, 201);
  }

  const memberId = b.memberId === undefined ? me.id : Number(b.memberId);
  if (!c.get("admin") && memberId !== me.id) return bad(c, "내 휴가만 넣고 고칠 수 있어요", 403);
  if (!(await db.prepare("SELECT id FROM members WHERE id = ? AND active = 1").bind(memberId).first())) return bad(c, "없는 팀원이에요", 404);
  const lo = ranges[0].start, hi = ranges[ranges.length - 1].end, hit = (s: string, e: string) => ranges.some(r => s <= r.end && e >= r.start);
  const [l, h] = await db.batch<{ id: number; s: string; e: string }>([
    db.prepare("SELECT id, start_date s, end_date e FROM leaves WHERE member_id = ? AND start_date <= ? AND end_date >= ? ORDER BY start_date").bind(memberId, hi, lo),
    db.prepare("SELECT id, day s, day e FROM half_leaves WHERE member_id = ? AND day BETWEEN ? AND ? ORDER BY day").bind(memberId, lo, hi),
  ]);
  const kept = l.results.flatMap(x => (old?.type !== "leave" || x.id !== old.id ? [x] : day ? toggleDay([{ start: x.s, end: x.e }], day).map(r => ({ s: r.start, e: r.end })) : []));
  const dup = kept.find(x => hit(x.s, x.e));
  if (dup) return bad(c, `이미 넣은 휴가(${dup.s} ~ ${dup.e})와 겹쳐요`, 409);
  const half = h.results.find(x => hit(x.s, x.e) && !(old?.type === "half" && old.id === x.id));
  if (half) return bad(c, `${half.s}에 이미 넣은 반차가 있어요. 반차를 먼저 고치거나 지워 주세요`, 409);
  if (kind === "leave") await db.batch([...drop, ...ranges.flatMap((r, i) => [addLeave(c, memberId, r, undefined, keep("leave", i)), ...markOff(c, memberId, r, BOTH, true)])]);
  else {
    const days = rangeDates(ranges);
    if (days.length > 60) return bad(c, "반차는 한 번에 60일까지만 넣을 수 있어요");
    await db.batch([...drop, ...days.flatMap((d, i) => [
      db.prepare("INSERT INTO half_leaves (id, member_id, day, half, edited_by, updated_at) VALUES (?, ?, ?, ?, ?, ?)").bind(keep("half", i), memberId, d, kind, me.name, now()),
      ...markOff(c, memberId, { start: d, end: d }, [kind], true),
    ])]);
  }
  return c.json({ ok: true }, 201);
});
app.delete("/leaves/:type/:id", async c => {
  const x = await oldLeave(c, c.req.param("type"), Number(c.req.param("id"))), day = c.req.query("day");
  if (x.res) return x.res;
  if (day !== undefined && (x.old.type !== "leave" || !realDate(day) || day < x.old.start || day > x.old.end)) return bad(c, "그날 휴가가 바뀌었어요. 새로고침해 주세요", 409);
  await c.env.DB.batch(dropOld(c, x.old, day));
  return c.json({ ok: true });
});

// --- 팀장일지 (쓰기는 팀장만) -------------------------------------------------------------------------
// 반복 일지는 시작일이 기간보다 앞이라도 같이 보낸다. 어느 날에 보일지는 화면(journalOn)이 정한다.
app.get("/journal", async c => {
  const from = c.req.query("from"), to = c.req.query("to");
  if (!isDate(from) || !isDate(to)) return bad(c, "기간을 골라 주세요");
  const db = c.env.DB;
  const [e, d] = await db.batch([
    db.prepare(`SELECT j.id, j.work_date, j.item, j.item_name, j.text, j.repeat, j.repeat_until, o.sort, t.time FROM journal j LEFT JOIN journal_time t ON t.entry_id = j.id
      LEFT JOIN journal_order o ON o.entry_id = j.id
      WHERE j.work_date BETWEEN ? AND ? OR (j.repeat <> '' AND j.work_date <= ? AND (j.repeat_until IS NULL OR j.repeat_until >= ?)) ORDER BY j.work_date, j.id`).bind(from, to, to, from),
    db.prepare("SELECT entry_id, day FROM journal_done WHERE day BETWEEN ? AND ?").bind(from, to),
  ]);
  // 실행 체크한 날들을 일지마다 묶는다.
  const checked = new Map<number, string[]>();
  for (const r of d.results as { entry_id: number; day: string }[]) checked.set(r.entry_id, [...(checked.get(r.entry_id) ?? []), r.day]);
  const entries = (e.results as { id: number }[]).map(x => ({ ...x, checked: checked.get(x.id) ?? [] }));
  return c.json({ entries });
});
// 팀장일지가 바뀌었는지 알아보는 짧은 표식. 화면은 이것만 자주 묻고, 달라졌을 때만 다시 읽는다.
app.get("/journal/stamp", async c => {
  const db = c.env.DB;
  const r = await db.batch([
    db.prepare("SELECT COUNT(*) n, COALESCE(MAX(updated_at), '') t FROM journal"),
    db.prepare("SELECT COUNT(*) n, COALESCE(MAX(updated_at), '') t FROM goals"),
    db.prepare("SELECT COUNT(*) n, COALESCE(SUM(sort), 0) t FROM journal_order"),
    db.prepare("SELECT COUNT(*) n, COALESCE(SUM(entry_id * CAST(julianday(day) AS INTEGER)), 0) t FROM journal_done"),
    db.prepare("SELECT COUNT(*) n, COALESCE(SUM(goal_id * CAST(julianday(period || '-01') AS INTEGER) * (CASE state WHEN 'done' THEN 1 ELSE 2 END)), 0) t FROM goal_state"),
    db.prepare("SELECT COUNT(*) n, COALESCE(SUM(sort * goal_id), 0) t FROM goal_order"),
  ]);
  return c.json({ stamp: r.map(x => { const v = (x.results[0] ?? {}) as { n?: number; t?: number | string }; return `${v.n ?? 0}:${v.t ?? ""}`; }).join("|") });
});
type JournalValues = [string, string, string, string, JournalRepeat, string | null, string];
/** 시각. 보내지 않았으면(undefined) 적어 둔 시각을 그대로 둔다. */
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/, timeOf = (v: unknown): string | undefined => (v === undefined ? undefined : clean(v, 5));
/** 저장할 값들. 잘못됐으면 까닭을 글로 돌려준다. */
function journalRows(b: Record<string, unknown>): JournalValues[] | string {
  // 새로 적을 때는 여러 날(dates)을 한꺼번에 보낼 수 있다. 날마다 따로 저장해 하나씩 고치고 지울 수 있게 한다.
  const dates = Array.isArray(b.dates) ? [...new Set(b.dates)] : [b.date], repeat = cleanRepeat(b.repeat), until = repeat && b.until ? b.until : null;
  const item = clean(b.item, 40), itemName = clean(b.itemName, 20), text = clean(b.text, 4000);
  if (!dates.length || !dates.every(realDate)) return "날짜를 골라 주세요";
  if (dates.length > 366) return "일지는 한 번에 366일까지만 넣을 수 있어요";
  if (!item || !itemName) return "항목을 골라 주세요";
  if (b.time && !HHMM.test(String(b.time))) return "시간을 09:30 처럼 적어 주세요";
  if (until !== null && (!realDate(until) || dates.some(d => until < d))) return "반복이 끝나는 날을 확인해 주세요";
  const t = now();
  return dates.map(d => [d, item, itemName, text, repeat, until, t]);
}
async function checkJournal(c: Context<Env>): Promise<{ res: Response; rows?: undefined; time?: undefined } | { res?: undefined; rows: JournalValues[]; time?: string }> {
  const b = await body(c), rows = journalRows(b);
  return typeof rows === "string" ? { res: bad(c, rows) } : { rows, time: timeOf(b.time) };
}
const addJournal = (db: D1Database, v: JournalValues, time?: string) => [
  db.prepare("INSERT INTO journal (work_date, item, item_name, text, repeat, repeat_until, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(...v),
  ...(time ? [db.prepare("INSERT OR REPLACE INTO journal_time (entry_id, time) SELECT MAX(id), ? FROM journal").bind(time)] : []),
];
const putJournal = (db: D1Database, v: JournalValues, id: number, time?: string) => [
  db.prepare(PUT_JOURNAL).bind(...v, id),
  ...(time === undefined ? [] : [time ? db.prepare("INSERT OR REPLACE INTO journal_time (entry_id, time) SELECT id, ? FROM journal WHERE id = ?").bind(time, id) : db.prepare("DELETE FROM journal_time WHERE entry_id = ?").bind(id)]),
];
const PUT_JOURNAL = "UPDATE journal SET work_date = ?, item = ?, item_name = ?, text = ?, repeat = ?, repeat_until = ?, updated_at = ? WHERE id = ?";
app.post("/journal", async c => {
  const x = await checkJournal(c);
  if (x.res) return x.res;
  await c.env.DB.batch(x.rows.flatMap(v => addJournal(c.env.DB, v, x.time)));
  return c.json({ ok: true }, 201);
});
/** 엑셀에서 고친 줄(id 있음)과 새 줄을 한꺼번에 저장한다. 하나라도 잘못되면 아무것도 저장하지 않는다. */
app.post("/journal/import", async c => {
  const b = await body(c), db = c.env.DB, t = now(), entries = (Array.isArray(b.entries) ? b.entries : []) as Record<string, unknown>[], goals = (Array.isArray(b.goals) ? b.goals : []) as Record<string, unknown>[];
  if (!entries.length && !goals.length) return bad(c, "반영할 내용이 없어요");
  if (entries.length > 500 || goals.length > 500) return bad(c, "한 번에 500건까지만 넣을 수 있어요");
  const stmts: D1PreparedStatement[] = [];
  for (const x of entries) {
    const v = journalRows(x);
    if (typeof v === "string") return bad(c, v);
    stmts.push(...(x.id === undefined ? addJournal(db, v[0], timeOf(x.time)) : putJournal(db, v[0], Number(x.id), timeOf(x.time))));
  }
  for (const g of goals) {
    const text = clean(g.text, 200);
    if (!ymOk(g.month) || !text) return bad(c, "중점사항의 달과 내용을 확인해 주세요");
    stmts.push(g.id === undefined ? db.prepare("INSERT INTO goals (month, text, yearly, updated_at) VALUES (?, ?, ?, ?)").bind(g.month, text, g.yearly ? 1 : 0, t)
      : db.prepare("UPDATE goals SET text = ?, yearly = ?, updated_at = ? WHERE id = ?").bind(text, g.yearly ? 1 : 0, t, Number(g.id)));
  }
  await db.batch(stmts);
  return c.json({ saved: entries.length + goals.length }, 201);
});
app.put("/journal/:id", async c => {
  const x = await checkJournal(c);
  if (x.res) return x.res;
  const [r] = await c.env.DB.batch(putJournal(c.env.DB, x.rows[0], Number(c.req.param("id")), x.time));
  return r.meta.changes ? c.json({ ok: true }) : bad(c, "이미 지워진 일지예요", 404);
});
app.delete("/journal/:id", async c => {
  const id = Number(c.req.param("id"));
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM journal WHERE id = ?").bind(id),
    c.env.DB.prepare("DELETE FROM journal_order WHERE entry_id = ?").bind(id),
    c.env.DB.prepare("DELETE FROM journal_done WHERE entry_id = ?").bind(id),
    c.env.DB.prepare("DELETE FROM journal_time WHERE entry_id = ?").bind(id),
  ]);
  return c.json({ ok: true });
});

// 끌어서 정한 일지 순서. ids 의 앞에서부터 1, 2, 3… 으로 저장한다.
app.post("/journal/sort", async c => {
  const b = await body(c);
  const ids = [...new Set(Array.isArray(b.ids) ? b.ids.map(Number) : [])].filter(Number.isInteger).slice(0, 1000);
  if (ids.length) await c.env.DB.batch(ids.map((id, i) => c.env.DB.prepare("INSERT INTO journal_order (entry_id, sort) VALUES (?, ?) ON CONFLICT(entry_id) DO UPDATE SET sort = excluded.sort").bind(id, i + 1)));
  return c.json({ ok: true });
});

// 일지를 그날 실행했는지 체크한다. 반복 일지는 날마다 따로 체크한다.
app.put("/journal/:id/done", async c => {
  const id = Number(c.req.param("id")), b = await body(c);
  if (!realDate(b.day)) return bad(c, "날짜를 확인해 주세요");
  if (b.done) await c.env.DB.prepare("INSERT OR IGNORE INTO journal_done (entry_id, day) VALUES (?, ?)").bind(id, b.day).run();
  else await c.env.DB.prepare("DELETE FROM journal_done WHERE entry_id = ? AND day = ?").bind(id, b.day).run();
  return c.json({ ok: true });
});

// --- 구글 캘린더 자동 연동 (팀장만) -----------------------------------------------------------------
// 구글과는 팀장 브라우저가 직접 주고받는다. 여기에는 클라이언트 ID(비밀값 아님)와 만든 달력 번호만 둔다.
async function readGoogle(db: D1Database): Promise<{ clientId: string; calendarId: string }> {
  const r = await db.prepare("SELECT value FROM app_config WHERE key = 'google'").first<{ value: string }>();
  try { const v = r ? JSON.parse(r.value) : {}; return { clientId: clean(v.clientId, 200), calendarId: clean(v.calendarId, 300) }; } catch { return { clientId: "", calendarId: "" }; }
}
const writeGoogle = (db: D1Database, v: { clientId: string; calendarId: string }) =>
  db.prepare("INSERT INTO app_config (key, value, updated_at) VALUES ('google', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").bind(JSON.stringify(v), now()).run();
app.get("/journal/google/setting", leaderOnly, async c => c.json({ clientId: (await readGoogle(c.env.DB)).clientId }));
app.put("/journal/google/setting", leaderOnly, async c => {
  const clientId = clean((await body(c)).clientId, 200), old = await readGoogle(c.env.DB);
  if (clientId && !/^[a-z0-9-]+\.apps\.googleusercontent\.com$/i.test(clientId)) return bad(c, "클라이언트 ID는 .apps.googleusercontent.com 으로 끝나요. 다시 확인해 주세요");
  // 다른 ID 로 바꾸면 예전 달력에는 손댈 수 없으므로 새로 만들게 한다.
  await writeGoogle(c.env.DB, { clientId, calendarId: clientId === old.clientId ? old.calendarId : "" });
  return c.json({ clientId });
});
app.put("/journal/google/calendar", leaderOnly, async c => {
  const calendarId = clean((await body(c)).calendarId, 300);
  if (!calendarId) return bad(c, "달력 번호가 없어요");
  await writeGoogle(c.env.DB, { ...(await readGoogle(c.env.DB)), calendarId });
  return c.json({ ok: true });
});
// 구글에 맞출 전체 일지와 중점사항. 실행 표시는 한 번짜리 일지와 그 달의 중점사항에만 붙인다.
app.get("/journal/google", leaderOnly, async c => {
  const db = c.env.DB;
  const [g, e, m] = await Promise.all([
    readGoogle(db),
    db.prepare(`SELECT j.id, j.work_date, j.item, j.item_name, j.text, j.repeat, j.repeat_until, t.time, d.day FROM journal j LEFT JOIN journal_time t ON t.entry_id = j.id
      LEFT JOIN journal_done d ON d.entry_id = j.id AND d.day = j.work_date ORDER BY j.id`).all<Record<string, unknown>>(),
    db.prepare("SELECT g.id, g.month, g.text, g.yearly, s.state FROM goals g LEFT JOIN goal_state s ON s.goal_id = g.id AND s.period = g.month ORDER BY g.id").all(),
  ]);
  return c.json({ ...g, entries: e.results.map(({ day, ...x }) => ({ ...x, checked: day ? [day] : [] })), goals: m.results });
});

// --- 월별 중점사항 ---------------------------------------------------------------------------
const ymOk = (v: unknown): v is string => typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
// 이 달에 보이는 중점사항: 그 달에 적은 것, 그리고 해마다 반복하는 것(같은 달이 돌아온 해).
app.get("/journal/goals", async c => {
  const m = c.req.query("month");
  if (!ymOk(m)) return bad(c, "달을 골라 주세요");
  const { results } = await c.env.DB.prepare(`SELECT g.id, g.month, g.text, g.yearly, s.state FROM goals g
    LEFT JOIN goal_state s ON s.goal_id = g.id AND s.period = ? LEFT JOIN goal_order o ON o.goal_id = g.id
    WHERE g.month = ? OR (g.yearly = 1 AND substr(g.month, 6, 2) = ? AND g.month < ?) ORDER BY o.sort IS NULL, o.sort, g.id`).bind(m, m, m.slice(5), m).all();
  return c.json({ goals: results });
});
app.post("/journal/goals", async c => {
  const b = await body(c), text = clean(b.text, 200);
  if (!ymOk(b.month)) return bad(c, "달을 골라 주세요");
  if (!text) return bad(c, "내용을 적어 주세요");
  await c.env.DB.prepare("INSERT INTO goals (month, text, yearly, updated_at) VALUES (?, ?, ?, ?)").bind(b.month, text, b.yearly ? 1 : 0, now()).run();
  return c.json({ ok: true }, 201);
});
// 끌어서 정한 중점사항 순서. 새로 적은 것은 늘 맨 뒤에 온다.
app.post("/journal/goals/sort", async c => {
  const b = await body(c), ids = [...new Set(Array.isArray(b.ids) ? b.ids.map(Number) : [])].filter(Number.isInteger).slice(0, 500);
  if (ids.length) await c.env.DB.batch(ids.map((id, i) => c.env.DB.prepare("INSERT INTO goal_order (goal_id, sort) VALUES (?, ?) ON CONFLICT(goal_id) DO UPDATE SET sort = excluded.sort").bind(id, i + 1)));
  return c.json({ ok: true });
});
app.put("/journal/goals/:id", async c => {
  const b = await body(c), text = typeof b.text === "string" ? clean(b.text, 200) : null;
  if (text === "") return bad(c, "내용을 적어 주세요");
  const yearly = typeof b.yearly === "boolean" ? (b.yearly ? 1 : 0) : null;
  if (text === null && yearly === null) return bad(c, "바꿀 내용이 없어요");
  const r = await c.env.DB.prepare("UPDATE goals SET text = COALESCE(?, text), yearly = COALESCE(?, yearly), updated_at = ? WHERE id = ?")
    .bind(text, yearly, now(), Number(c.req.param("id"))).run();
  return r.meta.changes ? c.json({ ok: true }) : bad(c, "이미 지워진 중점사항이에요", 404);
});
app.put("/journal/goals/:id/state", async c => {
  const id = Number(c.req.param("id")), b = await body(c);
  if (!ymOk(b.period) || (b.state !== "done" && b.state !== "open")) return bad(c, "잘못된 요청이에요");
  if (b.state === "done") await c.env.DB.prepare("INSERT OR REPLACE INTO goal_state (goal_id, period, state) VALUES (?, ?, 'done')").bind(id, b.period).run();
  else await c.env.DB.prepare("DELETE FROM goal_state WHERE goal_id = ? AND period = ?").bind(id, b.period).run();
  return c.json({ ok: true });
});
// 실행하지 못한 중점사항을 다음 달로 넘긴다. 매년 반복 항목은 이 달 것만 넘기고, 다음 달에 한 번짜리로 새로 넣는다.
app.post("/journal/goals/:id/carry", async c => {
  const id = Number(c.req.param("id")), b = await body(c), db = c.env.DB;
  const g = await db.prepare("SELECT id, month, text, yearly FROM goals WHERE id = ?").bind(id).first<{ id: number; month: string; text: string; yearly: number }>();
  if (!g) return bad(c, "이미 지워진 중점사항이에요", 404);
  if (!ymOk(b.period) || (!g.yearly && b.period !== g.month)) return bad(c, "달을 확인해 주세요");
  const next = shiftMonth(b.period, 1), t = now();
  if (g.yearly) await db.batch([
    db.prepare("INSERT OR REPLACE INTO goal_state (goal_id, period, state) VALUES (?, ?, 'carried')").bind(id, b.period),
    db.prepare("INSERT INTO goals (month, text, yearly, updated_at) VALUES (?, ?, 0, ?)").bind(next, g.text, t),
  ]);
  else await db.prepare("UPDATE goals SET month = ?, updated_at = ? WHERE id = ?").bind(next, t, id).run();
  return c.json({ ok: true, next });
});
app.delete("/journal/goals/:id", async c => {
  const id = Number(c.req.param("id"));
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM goal_state WHERE goal_id = ?").bind(id),
    c.env.DB.prepare("DELETE FROM goal_order WHERE goal_id = ?").bind(id),
    c.env.DB.prepare("DELETE FROM goals WHERE id = ?").bind(id),
  ]);
  return c.json({ ok: true });
});

const MARKS = "SELECT work_date, member_id, points, state, basis, decided_by FROM activity_marks WHERE work_date BETWEEN ? AND ?";

// --- 내 보고서 ------------------------------------------------------------------------------
const parseRow = (r: Record<string, unknown>) => ({ ...r, data: JSON.parse(String(r.data)) });

app.get("/reports", async c => {
  const date = c.req.query("date");
  if (!isDate(date)) return bad(c, "날짜를 골라 주세요");
  const { results } = await c.env.DB.prepare("SELECT * FROM reports WHERE member_id = ? AND work_date = ?").bind(c.get("me").id, date).all();
  return c.json({ reports: results.map(parseRow) });
});

app.get("/reports/last-start", async c => {
  // 본인이 로그인해서 가장 마지막에 제출한 스케줄. 보고 있는 날(date)에 이미 냈으면 그것도 든다. 환자가 한 명도 없는 것(휴가 날 등)은 건너뛴다.
  const date = c.req.query("date");
  if (!isDate(date)) return bad(c, "날짜를 골라 주세요");
  // loaded: 전체스케줄의 「스케줄 불러오기」로 이날 채워진 내 스케줄. 아직 내지도 적지도 않은 날의 처음 내용이 된다.
  const id = c.get("me").id, [report, loaded] = await Promise.all([lastStart(c.env.DB, id), date >= todayKst() ? loadedStart(c.env.DB, date, id) : null]);
  return c.json({ report, loaded });
});
async function lastStart(db: D1Database, id: number) {
  const { results } = await db.prepare("SELECT work_date, data, saved_at FROM own_starts WHERE member_id = ? ORDER BY saved_at DESC, work_date DESC LIMIT 30").bind(id).all();
  return results.map(parseRow).find(r => Object.values(normalizeStart(r.data).slots).some(l => l.some(p => p.name.trim()))) ?? null;
}

// 「고정」한 환자(src/fixed.ts). 본인의 것만 읽고 고친다.
async function readFixed(db: D1Database, id: number): Promise<Fixed[]> {
  const { results } = await db.prepare("SELECT dow, time, name, type, tx, equip FROM fixed_patients WHERE member_id = ? ORDER BY dow, time, updated_at").bind(id).all<{ dow: number; time: string; name: string; type: string; tx: string; equip: string }>();
  return results.map(({ equip, ...r }) => { let tx: unknown = []; try { tx = JSON.parse(r.tx); } catch { /* 못 읽는 값은 비운다 */ } return { ...r, type: r.type as Fixed["type"], tx: Array.isArray(tx) ? tx.map(String) : [], ...(equip ? { equip } : {}) }; });
}
app.get("/reports/fixed", async c => c.json({ fixed: await readFixed(c.env.DB, c.get("me").id) }));
/** remove 를 풀고 add 를 고정한다(옮기거나 고친 것은 둘 다 온다. 하나이거나 여러 개. dow 7 은 매일). 한 건씩 바꾸므로 다른 화면에서 고정한 것을 지우지 않는다. */
app.put("/reports/fixed", async c => {
  const b = await body(c), db = c.env.DB, id = c.get("me").id;
  const key = (v: unknown) => {
    const x = (v ?? {}) as Record<string, unknown>, dow = Number(x.dow), time = clean(x.time, 5), name = clean(x.name, 60);
    return Number.isInteger(dow) && dow >= 0 && dow <= EVERY && /^([01]\d|2[0-3]):[0-5]\d$/.test(time) && name ? { dow, time, name, x } : null;
  };
  const all = (v: unknown) => (Array.isArray(v) ? v : v ? [v] : []), offs = all(b.remove).map(key), ons = all(b.add).map(key);
  if ([...offs, ...ons].some(x => !x) || !(offs.length + ons.length) || offs.length + ons.length > 32) return bad(c, "고정할 환자를 확인해 주세요");
  for (const on of ons) {
    if (offs.some(x => x!.dow === on!.dow)) continue;
    const n = await db.prepare("SELECT COUNT(*) AS n FROM fixed_patients WHERE member_id = ? AND dow = ?").bind(id, on!.dow).first<{ n: number }>();
    if ((n?.n ?? 0) >= FIXED_MAX) return bad(c, `${on!.dow === EVERY ? "매일반복은" : "한 요일에"} ${FIXED_MAX}명까지 고정할 수 있어요`);
  }
  await db.batch([
    ...offs.map(off => db.prepare("DELETE FROM fixed_patients WHERE member_id = ? AND dow = ? AND time = ? AND name = ?").bind(id, off!.dow, off!.time, off!.name)),
    ...ons.map(o => o!).map(on => db.prepare("INSERT OR REPLACE INTO fixed_patients (member_id, dow, time, name, type, tx, equip, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(id, on.dow, on.time, on.name, on.x.type === "외래" || on.x.type === "입원" ? on.x.type : "", JSON.stringify(MAIN_TX.filter(t => Array.isArray(on.x.tx) && (on.x.tx as unknown[]).includes(t))), clean(on.x.equip, 40), now())),
  ]);
  return c.json({ fixed: await readFixed(db, id) });
});

/** 같은 환자의 미실시를 다른 팀원이 먼저 적어 둔 것. 그날 것이 먼저이고, 없으면 30일 안의 가장 최근 것. */
app.get("/reports/missed-hint", async c => {
  const date = c.req.query("date"), key = nameKey(clean(c.req.query("name"), 60)), me = c.get("me").id, db = c.env.DB;
  if (!isDate(date) || !key) return bad(c, "환자 이름과 날짜를 확인해 주세요");
  const from = addDays(date, -30);
  const [r, x] = await db.batch<Record<string, string>>([
    db.prepare(`SELECT r.work_date day, m.name staff, json_extract(r.data, '$.missed') missed FROM reports r JOIN members m ON m.id = r.member_id
      WHERE r.kind = 'end' AND r.member_id <> ? AND r.work_date BETWEEN ? AND ? ORDER BY r.work_date DESC, r.submitted_at`).bind(me, from, date),
    db.prepare("SELECT day, staff, name, type, reason FROM noshow_records WHERE day BETWEEN ? AND ? AND staff <> ? ORDER BY day DESC, id").bind(from, date, c.get("me").name),
  ]);
  type Hint = { day: string; staff: string; type: string; reason: string; etc: string };
  let best: Hint | null = null;
  const take = (h: Hint) => { if (h.reason && (!best || h.day > best.day)) best = h; };
  for (const y of r.results) {
    let missed: unknown = null;
    try { missed = JSON.parse(y.missed ?? "null"); } catch { continue; }
    const hit = normalizeEnd({ missed } as never).missed.find(k => nameKey(k.name) === key && k.reason);
    if (hit) { take({ day: y.day, staff: y.staff, type: hit.type, reason: hit.reason, etc: hit.etc }); break; }
  }
  const row = x.results.find(y => nameKey(y.name) === key && y.reason);
  if (row) take({ day: row.day, staff: row.staff, type: row.type, reason: row.reason, etc: "" });
  const hint = best as Hint | null;
  // 설정에서 빠진 사유는 고를 수 없으므로 「기타」에 글로 넣는다.
  if (hint && hint.reason !== OTHER && !(await readConfig(db)).missedReasons.includes(hint.reason)) { hint.etc = hint.reason; hint.reason = OTHER; }
  return c.json({ hint });
});

app.get("/reports/history", async c => {
  // 한 달치나 고른 기간(1년까지)만 읽는다.
  const id = c.get("me").id, m = c.req.query("month");
  const [from, to] = m === undefined ? [c.req.query("from"), c.req.query("to")] : [`${m}-01`, `${m}-31`];
  if (m === undefined) {
    if (!isDate(from) || !isDate(to) || from > to) return bad(c, "기간을 골라 주세요");
    if (to > addDays(from, 366)) return bad(c, "한 번에 1년까지만 볼 수 있어요");
  } else if (!ymOk(m)) return bad(c, "달을 골라 주세요");
  const [reports, att, leaves, worked, mine, halves, marks, board] = await c.env.DB.batch<Record<string, unknown>>([
    c.env.DB.prepare("SELECT work_date, kind, data, submitted_at, updated_at, edited_by FROM reports WHERE member_id = ? AND work_date BETWEEN ? AND ? ORDER BY work_date").bind(id, from, to),
    c.env.DB.prepare("SELECT work_date, score FROM attendance WHERE member_id = ? AND work_date BETWEEN ? AND ?").bind(id, from, to),
    c.env.DB.prepare("SELECT id, member_id, start_date, end_date FROM leaves WHERE member_id = ? AND start_date <= ? AND end_date >= ?").bind(id, to, from),
    c.env.DB.prepare("SELECT DISTINCT work_date FROM reports WHERE work_date BETWEEN ? AND ?").bind(from, to),
    c.env.DB.prepare("SELECT created_at FROM members WHERE id = ?").bind(id),
    c.env.DB.prepare("SELECT id, member_id, day, half FROM half_leaves WHERE member_id = ? AND day BETWEEN ? AND ?").bind(id, from, to),
    c.env.DB.prepare(MARKS + " AND member_id = ?").bind(from, to, id),
    c.env.DB.prepare("SELECT work_date, member_id, item_id, value FROM board_scores WHERE member_id = ? AND work_date BETWEEN ? AND ?").bind(id, from, to),
  ]);
  return c.json({ fills: await readFills(c.env.DB, from!, to!, await readConfig(c.env.DB)), reports: reports.results.map(parseRow), attendance: att.results, board: board.results, leaves: leaves.results, halves: halves.results, activities: marks.results, worked: worked.results.map(r => r.work_date), created_at: mine.results[0]?.created_at });
});

/** 전체스케줄·현황판에서 고칠 때의 사본. 본인이 고친 것은 이미 낸 날의 사본에 반영하고, 다른 사람이 고친 것은 반영하지 않고 잠근다. */
const copyStart = (db: D1Database, date: string, memberId: number, json: string, own: boolean) => own
  ? db.prepare("UPDATE own_starts SET data = ? WHERE member_id = ? AND work_date = ? AND locked = 0").bind(json, memberId, date)
  : db.prepare("UPDATE own_starts SET locked = 1 WHERE member_id = ? AND work_date = ?").bind(memberId, date);

/** 이 사람들이 그날 낸 시작 전 보고(없으면 null) */
async function startsOf(db: D1Database, date: string, ids: number[]) {
  const { results } = await db.prepare(`SELECT member_id id, data FROM reports WHERE work_date = ? AND kind = 'start' AND member_id IN (${ids.map(() => "?").join(", ")})`).bind(date, ...ids).all<{ id: number; data: string }>();
  return new Map<number, unknown>(ids.map(id => [id, readDraft(results.find(r => r.id === id)?.data ?? "null")]));
}

/** 보고를 냈거나 지웠으면 내기 전에 적어 둔 장비 목록은 쓰지 않는다. */
const dropUses = (db: D1Database, date: string, memberId: number) => db.prepare("DELETE FROM equip_drafts WHERE work_date = ? AND member_id = ?").bind(date, memberId);
async function saveReport(db: D1Database, date: string, memberId: number, kind: string, data: unknown, editor: string, /** 제출을 누른 것이 아니라 저절로 저장하는 것 */ auto = false) {
  const json = JSON.stringify(data ?? {});
  if (json.length > 100_000) throw new Error("too large");
  const t = now();
  await db.batch([
    db.prepare(`INSERT INTO reports (work_date, member_id, kind, data, submitted_at, updated_at, edited_by) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(work_date, member_id, kind) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, edited_by = excluded.edited_by`).bind(date, memberId, kind, json, t, t, editor),
    ...(kind !== "start" ? [] : [
      syncOff(db, "work_date = ? AND member_id = ?", date, memberId), dropUses(db, date, memberId),
      editor || auto ? copyStart(db, date, memberId, json, !editor)
        : db.prepare("INSERT INTO own_starts (member_id, work_date, data, saved_at) VALUES (?, ?, ?, ?) ON CONFLICT(member_id, work_date) DO UPDATE SET data = excluded.data, saved_at = excluded.saved_at, locked = 0").bind(memberId, date, json, t),
    ]),
  ]);
  return db.prepare("SELECT * FROM reports WHERE work_date = ? AND member_id = ? AND kind = ?").bind(date, memberId, kind).first();
}

app.put("/reports/:date/:kind", async c => {
  const { date, kind } = c.req.param();
  if (!realDate(date) || !KINDS.includes(kind)) return bad(c, "잘못된 보고서예요");
  if (!c.get("admin") && date < todayKst()) return bad(c, "지난 날짜 보고서는 팀장만 고칠 수 있어요", 403);
  if (date > addDays(todayKst(), 366)) return bad(c, "1년 뒤까지만 미리 낼 수 있어요");
  // 앞날의 스케줄은 미리 낼 수 있지만, 그날 한 일을 적는 마감 보고는 그날부터 낸다.
  if (kind === "end" && date > todayKst()) return bad(c, "마감 보고는 그날부터 낼 수 있어요");
  const b = await body(c);
  // base 를 보내면(저절로 저장할 때) 화면이 읽은 뒤 바뀌지 않았을 때만 저장한다.
  if (typeof b.base === "string") {
    const old = await c.env.DB.prepare("SELECT updated_at FROM reports WHERE work_date = ? AND member_id = ? AND kind = ?").bind(date, c.get("me").id, kind).first<{ updated_at: string }>();
    if ((old?.updated_at ?? "") !== b.base) return bad(c, "그 사이 다른 화면에서 보고가 바뀌었어요", 409);
  }
  const id = c.get("me").id, was = kind === "start" ? await startsOf(c.env.DB, date, [id]) : null;
  const row = await saveReport(c.env.DB, date, id, kind, b.data, "", typeof b.base === "string");
  if (was) { await absorbLoaded(c.env.DB, date, was); await settleLoaded(c.env.DB, date, id); }
  return c.json({ report: row ? parseRow(row) : null });
});

// --- 장비사용 --------------------------------------------------------------------------------
// 그날 장비를 쓰는 환자들. 낸 시작 전 보고에서 읽고, 아직 안 낸 사람은 적던 보고(equip_drafts)에서 읽는다.
// equip_drafts 는 장비를 고른, 아직 내지 않은 시작 전 보고다. 본인의 일일 보고와 전체스케줄의 장비사용이 같이 고치고, 낸 것으로 치지 않는다.
/** 장비 목록만 적어 두던 예전 값(배열)은 쓰지 않는다. */
const readDraft = (s: string): StartReport | null => { try { const d = JSON.parse(s); return d && typeof d === "object" && !Array.isArray(d) ? normalizeStart(d) : null; } catch { return null; } };
const putDraft = (db: D1Database, date: string, id: number, json: string, t: string) =>
  db.prepare("INSERT INTO equip_drafts (work_date, member_id, data, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(work_date, member_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at").bind(date, id, json, t);
app.get("/equip/:date", async c => {
  const { date } = c.req.param();
  if (!isDate(date)) return bad(c, "날짜를 골라 주세요");
  const db = c.env.DB, cfg = await readConfig(db), [r, d] = await db.batch<{ id: number; name: string; data: string }>([
    db.prepare("SELECT m.id, m.name, r.data FROM reports r JOIN members m ON m.id = r.member_id AND m.active = 1 WHERE r.work_date = ? AND r.kind = 'start'").bind(date),
    db.prepare("SELECT m.id, m.name, d.data FROM equip_drafts d JOIN members m ON m.id = d.member_id AND m.active = 1 WHERE d.work_date = ?").bind(date),
  ]);
  const sent = new Set(r.results.map(x => x.id)), read = (s: string): unknown => { try { return JSON.parse(s); } catch { return null; } };
  return c.json({ uses: [
    ...r.results.flatMap(x => equipUses(normalizeStart(read(x.data)), cfg.lunch).map(u => ({ ...u, member: x.id, staff: x.name }))),
    ...d.results.filter(x => !sent.has(x.id)).flatMap(x => { const s = readDraft(x.data); return s ? equipUses(s, cfg.lunch).map(u => ({ ...u, member: x.id, staff: x.name })) : []; }),
  ] });
});
app.get("/equip/:date/draft", async c => {
  const { date } = c.req.param();
  if (!isDate(date)) return bad(c, "날짜를 골라 주세요");
  const r = await c.env.DB.prepare("SELECT data, updated_at FROM equip_drafts WHERE work_date = ? AND member_id = ?").bind(date, c.get("me").id).first<{ data: string; updated_at: string }>(), data = r && readDraft(r.data);
  return c.json({ draft: data ? { data, updated_at: r.updated_at } : null });
});
/** 장비를 고른, 아직 내지 않은 내 시작 전 보고. 보고를 낸 것으로 치지 않는다. base 는 화면이 읽었던 updated_at 이다. */
app.put("/equip/:date", async c => {
  const { date } = c.req.param(), db = c.env.DB, id = c.get("me").id;
  if (!realDate(date) || date > addDays(todayKst(), 366)) return bad(c, "날짜를 골라 주세요");
  if (!c.get("admin") && date < todayKst()) return bad(c, "지난 날짜 보고서는 팀장만 고칠 수 있어요", 403);
  const b = await body(c), start = normalizeStart(b.data), json = JSON.stringify(start), t = now();
  if (json.length > 100_000) return bad(c, "내용이 너무 길어요");
  const [r, d] = await db.batch<{ data: string; updated_at: string }>([
    db.prepare("SELECT '' data, updated_at FROM reports WHERE work_date = ? AND member_id = ? AND kind = 'start'").bind(date, id),
    db.prepare("SELECT data, updated_at FROM equip_drafts WHERE work_date = ? AND member_id = ?").bind(date, id),
  ]);
  const old = d.results[0], have = old && readDraft(old.data) ? old.updated_at : "";
  if (r.results.length || have !== String(b.base ?? "")) return bad(c, "그 사이 다른 화면에서 보고가 바뀌었어요", 409);
  const keep = !!have || Object.values(start.slots).some(l => l.some(p => p.equip || p.memo));
  await db.batch([
    db.prepare("DELETE FROM equip_drafts WHERE work_date < ?").bind(addDays(todayKst(), -30)),
    ...(keep ? [putDraft(db, date, id, json, t)] : []),
  ]);
  return c.json({ updated_at: keep ? t : "" });
});

app.get("/instructions", async c => {
  const date = c.req.query("date");
  if (!isDate(date)) return bad(c, "날짜를 골라 주세요");
  const { results } = await c.env.DB.prepare("SELECT id, work_date, text, sent_by, sent_at, reply, reply_at FROM instructions WHERE member_id = ? AND work_date = ? ORDER BY id").bind(c.get("me").id, date).all();
  return c.json({ instructions: results });
});

app.put("/instructions/:id/reply", async c => {
  const reply = clean((await body(c)).reply, 2000), t = now();
  const r = await c.env.DB.prepare("UPDATE instructions SET reply = ?, reply_at = ?, updated_at = ? WHERE id = ? AND member_id = ?")
    .bind(reply, reply ? t : null, t, Number(c.req.param("id")), c.get("me").id).run();
  if (!r.meta.changes) return bad(c, "지시사항을 찾지 못했어요", 404);
  return c.json({ ok: true, reply_at: reply ? t : null });
});

// --- 전체스케줄 ------------------------------------------------------------------------------
// 하루치 시작 전 보고를 한꺼번에 본다. 일일 보고와 같은 reports 를 읽고 쓰므로 어느 쪽에서 고쳐도 서로 반영된다.
app.get("/schedule", async c => {
  const date = c.req.query("date");
  if (!c.get("views").includes("schedule")) return bad(c, "전체스케줄 보기 권한이 없어요", 403);
  if (!isDate(date)) return bad(c, "날짜를 골라 주세요");
  const db = c.env.DB, cfg = await readConfig(db), [m, r, l, h, e, q] = await db.batch([
    db.prepare("SELECT id, name, part, role, sort FROM members WHERE active = 1 ORDER BY sort, id"),
    db.prepare("SELECT member_id, data, submitted_at, updated_at, edited_by FROM reports WHERE work_date = ? AND kind = 'start'").bind(date),
    db.prepare("SELECT id, member_id, start_date, end_date, updated_at FROM leaves WHERE start_date <= ? AND end_date >= ?").bind(date, date),
    db.prepare("SELECT id, member_id, day, half, updated_at FROM half_leaves WHERE day = ?").bind(date),
    db.prepare("SELECT id, text FROM team_events WHERE start_date <= ? AND end_date >= ? ORDER BY id").bind(date, date),
    db.prepare("SELECT member_id, data, updated_at FROM equip_drafts WHERE work_date = ?").bind(date),
  ]);
  // 설정에서 전체스케줄의 「팀장 보여주기」를 껐으면 팀장을 뺀다. 팀장 본인에게는 늘 보인다. 장비사용은 팀이 함께 쓰는 것이라 뺀 사람(away)의 환자도 보인다.
  const everyone = m.results as { id: number; role: string }[], self = c.get("me").id, hidden = (x: { id: number; role: string }) => !cfg.leaderOn.schedule && x.role === "leader" && x.id !== self;
  const members = everyone.filter(x => !hidden(x)), sent = new Set((r.results as { member_id: number }[]).map(x => x.member_id));
  const all = await canEditAll(c), me = c.get("me").id;
  // 아직 안 낸 보고는 고칠 수 있는 사람에게만 통째로 주고, 나머지에게는 장비를 쓰는 환자와 전체스케줄에서 옮긴 환자만 준다.
  const drafts = (q.results as { member_id: number; data: string; updated_at: string }[]).filter(x => !sent.has(x.member_id)).flatMap(x => {
    const s = readDraft(x.data);
    if (!s) return [];
    return [{ member_id: x.member_id, updated_at: x.updated_at, data: all || x.member_id === me ? s : { ...s, slots: Object.fromEntries(Object.entries(s.slots as StartReport["slots"]).map(([t, list]) => [t, list.filter(p => p.equip || p.moved)])) } }];
  });
  const loaded = (await readLoaded(db, date)).filter(x => (x.list.length || !(x.only || sent.has(x.member_id))) && everyone.some(m => m.id === x.member_id && !hidden(m)));
  // 아직 안 낸 사람이 인수인계에 적어 둔 메모는 그 환자가 보이는 불러온 스케줄에 붙여 준다.
  if (loaded.length) {
    const memo = new Map((q.results as { member_id: number; data: string }[]).flatMap(x => Object.values(readDraft(x.data)?.slots ?? {}).flat().flatMap(p => (p.memo?.trim() ? [[`${x.member_id}|${nameKey(p.name)}`, p.memo] as const] : []))));
    for (const x of loaded) for (const i of x.list) { const m = memo.get(`${i.member}|${nameKey(i.p.name)}`); if (m) i.p = { ...i.p, memo: m }; }
  }
  return c.json({ loaded: loaded.map(({ hid: _, done: __, only: ___, ...x }) => x), members, away: everyone.filter(hidden), drafts, reports: (r.results as Record<string, unknown>[]).map(parseRow), leaves: l.results, halves: h.results, events: e.results, all });
});
/** 아직 시작 전 보고를 내지도 적지도 않은 사람의 처음 내용(마지막에 낸 스케줄). 장비사용의 빈 칸에 넣을 때, 일일 보고를 열었을 때와 같은 내용에서 시작한다. */
app.get("/schedule/bases", async c => {
  const date = c.req.query("date"), db = c.env.DB, me = c.get("me").id;
  if (!c.get("views").includes("schedule")) return bad(c, "전체스케줄 보기 권한이 없어요", 403);
  if (!isDate(date)) return bad(c, "날짜를 골라 주세요");
  const all = await canEditAll(c), lunch = (await readConfig(db)).lunch;
  const { results } = await db.prepare(`SELECT id FROM members m WHERE active = 1 ${all ? "" : "AND id = ?2"} AND NOT EXISTS (SELECT 1 FROM reports WHERE work_date = ?1 AND member_id = m.id AND kind = 'start')`).bind(...(all ? [date] : [date, me])).all<{ id: number }>();
  const rows = date >= todayKst() ? await readLoaded(db, date) : [];
  return c.json({ bases: await Promise.all(results.map(async x => { const l = rows.length ? await loadedStart(db, date, x.id, rows) : null; if (l) return { member_id: x.id, data: l }; const [r, fixed] = await Promise.all([lastStart(db, x.id), readFixed(db, x.id)]); return { member_id: x.id, data: (r || fixed.length) && date >= todayKst() ? applyFixed(carryStart(r?.data), r ? String((r as { work_date?: unknown }).work_date) : null, date, fixed, lunch) : null }; })) });
});
/**
 * 바꾼 사람들의 시작 전 보고를 한 번에 저장한다(다른 치료사에게 옮기면 두 건, 엑셀을 올리면 하루치 여러 건). base 는 화면이 읽었던 updated_at 이고 보고가 없었으면 빈 값이다.
 * 그 사이 누가 고쳤으면 아무것도 저장하지 않고 409 를 돌려준다.
 */
app.put("/schedule", async c => {
  const b = await body(c), date = b.date, me = c.get("me"), db = c.env.DB, t = now();
  if (!c.get("views").includes("schedule")) return bad(c, "전체스케줄 보기 권한이 없어요", 403);
  if (!realDate(date)) return bad(c, "날짜를 골라 주세요");
  const list = (Array.isArray(b.changes) ? b.changes : []).map((x: Record<string, unknown>) => ({ id: Number(x?.memberId), base: String(x?.base ?? ""), /** 아직 안 낸 보고를 장비사용에서 고친 것 */ draft: x?.draft === true, json: JSON.stringify(normalizeStart(x?.data)) }));
  if (!list.length || list.length > 100 || new Set(list.map(x => x.id)).size !== list.length || list.some(x => x.json.length > 100_000)) return bad(c, "잘못된 요청이에요");
  // 관리자와 설정에서 권한을 받은 팀원은 모두의 것을, 나머지는 자기 것만 오늘과 앞날에 고친다.
  if (!(await canEditAll(c))) {
    if (!c.get("views").includes("report")) return bad(c, "일일 보고 보기 권한이 없어 스케줄을 고칠 수 없어요", 403);
    if (list.some(x => x.id !== me.id)) return bad(c, "내 환자만 옮기고 고칠 수 있어요", 403);
    if (date < todayKst()) return bad(c, "지난 날짜 스케줄은 팀장만 고칠 수 있어요", 403);
  }
  if (date > addDays(todayKst(), 366)) return bad(c, "1년 뒤까지만 미리 넣을 수 있어요");
  const marks = list.map(() => "?").join(", "), ids = list.map(x => x.id);
  const [m, r, q] = await db.batch<{ id: number; at: string; data?: string }>([
    db.prepare(`SELECT id, '' at FROM members WHERE active = 1 AND id IN (${marks})`).bind(...ids),
    db.prepare(`SELECT member_id id, updated_at at FROM reports WHERE work_date = ? AND kind = 'start' AND member_id IN (${marks})`).bind(date, ...ids),
    db.prepare(`SELECT member_id id, updated_at at, data FROM equip_drafts WHERE work_date = ? AND member_id IN (${marks})`).bind(date, ...ids),
  ]);
  if (m.results.length !== list.length) return bad(c, "없는 팀원이에요", 404);
  const at = new Map(r.results.map(x => [x.id, x.at])), drafts = new Map(q.results.filter(x => readDraft(x.data ?? "")).map(x => [x.id, x.at]));
  if (list.some(x => (x.draft ? at.has(x.id) || (drafts.get(x.id) ?? "") !== x.base : (at.get(x.id) ?? "") !== x.base))) return bad(c, "그 사이 다른 곳에서 스케줄이 바뀌었어요. 새 내용을 불러왔으니 다시 해 주세요", 409);
  const full = list.filter(x => !x.draft).map(x => x.id), was = full.length ? await startsOf(db, date, full) : null;
  await db.batch(list.flatMap(x => x.draft ? [putDraft(db, date, x.id, x.json, t)] : [db.prepare(`INSERT INTO reports (work_date, member_id, kind, data, submitted_at, updated_at, edited_by) VALUES (?, ?, 'start', ?, ?, ?, ?)
    ON CONFLICT(work_date, member_id, kind) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, edited_by = excluded.edited_by`)
    .bind(date, x.id, x.json, t, t, x.id === me.id ? "" : me.name), syncOff(db, "work_date = ? AND member_id = ?", date, x.id), dropUses(db, date, x.id), copyStart(db, date, x.id, x.json, x.id === me.id)]));
  if (was) await absorbLoaded(db, date, was);
  // 본인이 자기 칸에 넣은 것도 보고를 낸 것이다.
  if (list.some(x => x.id === me.id && !x.draft)) await settleLoaded(db, date, me.id);
  return c.json({ ok: true });
});

// --- 스케줄 불러오기 -------------------------------------------------------------------------
// 그 사람이 마지막에 낸 스케줄과 그날의 고정 환자를 전체스케줄에 보이고, 아직 안 낸 일일 보고에도 채운다(loadedStart). 보고(reports)와 따로 두어 통계, 점수, 부도율에는 들어가지 않는다.
// 한 줄은 from_date 부터 다음 줄 앞까지 이어진다. 그날 옮기거나 지운 것은 그날의 줄로 남아 다음 날에도 이어진다. 평일에만 보이고, 불러온 날은 언제나 보인다.
const LOADED_AT = "FROM loaded_starts l WHERE from_date = (SELECT MAX(from_date) FROM loaded_starts x WHERE x.member_id = l.member_id AND x.from_date <= ?)";
/** 서버만 쓰는 것. only: 그날에만 보이는 줄(주인이 보고를 내서 옮긴 환자만 남음). done: 그날 놓인 치료사의 보고에 이미 들어간 환자들. hid: 그래서 지금 보이지 않는 환자 */
type LoadedRow = Loaded & { only?: string; done?: { date: string; keys: string[] }; hid: LoadedItem[] };
const loadedKey = (i: LoadedItem) => `${i.member}|${nameKey(i.p.name)}`;
async function readLoaded(db: D1Database, date: string, id?: number): Promise<LoadedRow[]> {
  const { results } = await db.prepare(`SELECT member_id, from_date, data, src_date, updated_at ${LOADED_AT} AND data IS NOT NULL ${id ? "AND member_id = ?" : ""}`).bind(...(id ? [date, id] : [date])).all<{ member_id: number; from_date: string; data: string; src_date: string; updated_at: string }>();
  const rows = results.filter(r => r.from_date === date || isWorkday(date));
  if (!rows.length) return [];
  const [cfg, [sent, drafts]] = await Promise.all([readConfig(db), db.batch<{ member_id: number; data: string }>([
    db.prepare("SELECT member_id, data FROM reports WHERE work_date = ? AND kind = 'start'").bind(date), db.prepare("SELECT member_id, data FROM equip_drafts WHERE work_date = ?").bind(date)])]);
  // 놓인 치료사의 보고(안 냈으면 전체스케줄에 이미 보이는 환자)에 같은 이름이 있으면 두 번 보이지 않게 뺀다. 본인이 보고를 냈으면 다른 치료사에게 옮긴 환자만 남는다.
  const has = new Set<string>(), done = new Set(sent.results.map(x => x.member_id));
  const see = (x: { member_id: number; data: string }, all: boolean) => { for (const p of Object.values(readDraft(x.data)?.slots ?? {}).flat()) if (all || p.moved) has.add(`${x.member_id}|${nameKey(p.name)}`); };
  sent.results.forEach(x => see(x, true)); drafts.results.forEach(x => { if (!done.has(x.member_id)) see(x, false); });
  return (await Promise.all(rows.map(async (r): Promise<LoadedRow[]> => {
    let d: Record<string, unknown>;
    try { d = JSON.parse(r.data); } catch { return []; }
    const only = typeof d?.only === "string" ? d.only : undefined, was = d?.done as LoadedRow["done"], done_ = was?.date === date && Array.isArray(was.keys) ? was : undefined;
    if (only && only !== date) return [];
    const x: Loaded = { member_id: r.member_id, updated_at: r.updated_at, src_date: r.src_date, interval: d?.interval === 20 ? 20 : 30, lunchOn: !!d?.lunchOn, list: cleanLoaded(d?.list) };
    const now = r.from_date === date ? x : turnLoaded(x, r.from_date, date, await readFixed(db, r.member_id), cfg.lunch), own = done.has(r.member_id);
    const rest = now.list.filter(i => !(own && i.member === r.member_id)), gone = (i: LoadedItem) => has.has(loadedKey(i)) || !!done_?.keys.includes(loadedKey(i)), list = rest.filter(i => !gone(i));
    return own && !rest.length ? [] : [{ ...now, list, hid: rest.filter(gone), ...(only ? { only } : {}), ...(done_ ? { done: done_ } : {}) }];
  }))).flat();
}
/** 불러온 스케줄로 채운 id 의 그날 시작 전 보고. 불러온 것도, 다른 사람의 것에서 옮겨 온 환자도 없으면 null. */
async function loadedStart(db: D1Database, date: string, id: number, rows?: LoadedRow[]): Promise<StartReport | null> {
  const all = rows ?? await readLoaded(db, date), own = all.find(x => x.member_id === id && !x.only), moved = all.filter(x => x !== own).flatMap(x => x.list.filter(i => i.member === id).map(i => ({ ...i, home: x.member_id })));
  if (!own && !moved.length) return null;
  const cfg = await readConfig(db);
  let s: StartReport;
  if (own) s = addLoaded({ interval: own.interval, halfAm: false, halfPm: false, lunchOn: own.lunchOn, slots: {} }, own.list.filter(i => i.member === id), id, cfg);
  else s = (await freshStart(db, date, id, cfg.lunch))?.start ?? { interval: 30, halfAm: false, halfPm: false, lunchOn: false, slots: {} };
  return addLoaded(s, moved, id, cfg);
}
/** 마지막에 낸 스케줄에 그날 요일의 고정 환자를 맞춘 것. 낸 적도 고정도 없으면 null. */
async function freshStart(db: D1Database, date: string, id: number, lunch: Config["lunch"]): Promise<{ start: StartReport; from: string } | null> {
  const [r, fixed] = await Promise.all([lastStart(db, id) as Promise<{ work_date?: unknown; data?: unknown } | null>, readFixed(db, id)]), from = r ? String(r.work_date ?? "") : "";
  return r || fixed.some(f => isOn(f, dowOf(date))) ? { start: applyFixed(carryStart(r?.data), from || null, date, fixed, lunch), from } : null;
}
/** 그날부터 없앤다. 그날 이어지고 있던 것만 끝내고, 뒷날에 새로 불러온 것은 그대로 둔다. */
const endLoaded = (db: D1Database, date: string, id: number, by = "") => db.prepare(`INSERT INTO loaded_starts (member_id, from_date, data, src_date, edited_by, updated_at)
  SELECT member_id, ?, NULL, '', ?, ? ${LOADED_AT} AND member_id = ? AND data IS NOT NULL
  ON CONFLICT(member_id, from_date) DO UPDATE SET data = NULL, src_date = '', edited_by = excluded.edited_by, updated_at = excluded.updated_at`).bind(date, by, now(), date, id).run();
/** id 의 그날 보고에 들어 있는(was 는 바뀌기 전의 보고) 불러온 환자를 적어 둔다. 그 뒤 보고에서 옮기거나 지워도 불러온 것이 다시 나타나지 않는다. */
async function absorbLoaded(db: D1Database, date: string, was: Map<number, unknown>) {
  const rows = await readLoaded(db, date);
  if (!rows.length) return;
  const old = new Set([...was].flatMap(([id, d]) => Object.values(normalizeStart(d).slots).flat().map(p => `${id}|${nameKey(p.name)}`)));
  const jobs = rows.flatMap(x => {
    const keys = [...new Set([...x.hid, ...x.list].map(loadedKey).filter(k => was.has(Number(k.split("|")[0])) && (old.has(k) || x.hid.some(i => loadedKey(i) === k)) && !x.done?.keys.includes(k)))];
    return keys.length ? [putLoaded(db, date, x.member_id, { ...x, list: [...x.list, ...x.hid], done: { date, keys: [...(x.done?.keys ?? []), ...keys] } }, "")] : [];
  });
  if (jobs.length) await db.batch(jobs);
}
/** 본인이 시작 전 보고를 냈을 때. 다른 치료사에게 옮긴 환자는 갈 곳을 잃지 않게 그날만 남기고, 다음 날부터 없앤다. */
async function settleLoaded(db: D1Database, date: string, id: number) {
  const [x] = await readLoaded(db, date, id), list = x ? [...x.list, ...x.hid].filter(i => i.member !== id) : [];
  if (x && list.some(i => x.list.includes(i))) await putLoaded(db, date, id, { ...x, list, only: date }, "").run(); else await endLoaded(db, date, id);
}
const putLoaded = (db: D1Database, date: string, id: number, x: Pick<Loaded, "interval" | "lunchOn" | "list" | "src_date"> & Pick<LoadedRow, "only" | "done">, by: string) =>
  db.prepare(`INSERT INTO loaded_starts (member_id, from_date, data, src_date, edited_by, updated_at) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(member_id, from_date) DO UPDATE SET data = excluded.data, src_date = excluded.src_date, edited_by = excluded.edited_by, updated_at = excluded.updated_at`)
    .bind(id, date, JSON.stringify({ interval: x.interval, lunchOn: x.lunchOn, list: cleanLoaded(x.list), only: x.only, done: x.done }), x.src_date, by, now());
/** 팀장, 위임 관리자, 설정에서 「모두의 스케줄 고치기」를 받은 사람만. 지난 날은 바꾸지 않는다. */
async function loadedGuard(c: Context<Env>, date: unknown): Promise<Response | null> {
  if (!c.get("views").includes("schedule") || !(await canEditAll(c))) return bad(c, "스케줄 불러오기는 팀장과 전체스케줄 권한을 받은 사람만 할 수 있어요", 403);
  if (!realDate(date)) return bad(c, "날짜를 골라 주세요");
  if ((date as string) < todayKst()) return bad(c, "지난 날짜에는 불러오거나 고칠 수 없어요");
  return (date as string) > addDays(todayKst(), 366) ? bad(c, "1년 뒤까지만 할 수 있어요") : null;
}
const pickedIds = (v: unknown) => [...new Set((Array.isArray(v) ? v : []).map(Number))].filter(n => Number.isInteger(n) && n > 0).slice(0, 100);
/** 고른 사람들의 마지막 제출 스케줄과 그날의 고정 환자를 그날부터 불러온다. 이미 그날 보고를 낸 사람과 낸 적이 없는 사람은 건너뛰고 이름을 알려 준다. */
app.post("/schedule/loaded", async c => {
  const b = await body(c), no = await loadedGuard(c, b.date), db = c.env.DB, date = b.date as string, ids = pickedIds(b.ids);
  if (no) return no;
  if (!ids.length) return bad(c, "불러올 직원을 골라 주세요");
  const [m, r] = await db.batch<{ id: number; name: string }>([
    db.prepare("SELECT id, name FROM members WHERE active = 1"),
    db.prepare("SELECT member_id id, '' name FROM reports WHERE work_date = ? AND kind = 'start'").bind(date),
  ]);
  const sent = new Set(r.results.map(x => x.id)), picked = m.results.filter(x => ids.includes(x.id)), done: string[] = [], has: string[] = [], none: string[] = [], jobs: D1PreparedStatement[] = [];
  const lunch = (await readConfig(db)).lunch, last = await Promise.all(picked.map(x => (sent.has(x.id) ? null : freshStart(db, date, x.id, lunch))));
  picked.forEach((x, i) => {
    if (sent.has(x.id)) { has.push(x.name); return; }
    const s = last[i]?.start;
    if (!s) { none.push(x.name); return; }
    done.push(x.name);
    jobs.push(db.prepare("DELETE FROM loaded_starts WHERE member_id = ? AND from_date > ?").bind(x.id, date),
      putLoaded(db, date, x.id, { interval: s.interval, lunchOn: s.lunchOn, src_date: last[i]!.from, list: listOf(s, x.id) }, c.get("me").name));
  });
  if (jobs.length) await db.batch(jobs);
  return c.json({ done, has, none });
});
/** 불러온 스케줄을 옮기거나 고치거나 지운 것. base 는 화면이 읽었던 updated_at 이다. */
app.put("/schedule/loaded", async c => {
  const b = await body(c), no = await loadedGuard(c, b.date), db = c.env.DB, date = b.date as string, id = Number(b.owner);
  if (no) return no;
  const [old] = Number.isInteger(id) && id > 0 ? await readLoaded(db, date, id) : [];
  if (!old || old.updated_at !== b.base) return bad(c, "그 사이 다른 곳에서 스케줄이 바뀌었어요. 새 내용을 불러왔으니 다시 해 주세요", 409);
  const list = cleanLoaded(b.list), t = now(), who = new Set([...old.list, ...list].map(i => i.member)), cfg = await readConfig(db);
  // 아직 안 냈지만 적어 둔 보고가 있는 사람에게는, 여기서 바뀐 환자만 그 보고에도 반영한다. 낸 보고는 바꾸지 않는다.
  const { results } = await db.prepare("SELECT member_id, data FROM equip_drafts d WHERE work_date = ?1 AND NOT EXISTS (SELECT 1 FROM reports r WHERE r.work_date = ?1 AND r.member_id = d.member_id AND r.kind = 'start')").bind(date).all<{ member_id: number; data: string }>();
  await db.batch([putLoaded(db, date, id, { ...old, list: [...list, ...old.hid] }, c.get("me").name), ...results.flatMap(d => {
    const s = who.has(d.member_id) ? readDraft(d.data) : null, next = s && followLoaded(s, old.list, list, d.member_id, id, cfg);
    return next ? [putDraft(db, date, d.member_id, JSON.stringify(normalizeStart(next)), t)] : [];
  })]);
  return c.json({ ok: true });
});
app.post("/schedule/loaded/clear", async c => {
  const b = await body(c), no = await loadedGuard(c, b.date), ids = pickedIds(b.ids);
  if (no) return no;
  for (const id of ids) { await endLoaded(c.env.DB, b.date as string, id, c.get("me").name); }
  return c.json({ ok: true });
});

// --- 관리자 ---------------------------------------------------------------------------------
app.get("/admin/range", async c => {
  const from = c.req.query("from"), to = c.req.query("to");
  if (!isDate(from) || !isDate(to)) return bad(c, "기간을 골라 주세요");
  const [m, r, a, i, l, h, k, s] = await c.env.DB.batch([
    c.env.DB.prepare("SELECT id, name, part, role, sort, active, created_at FROM members ORDER BY sort, id"),
    c.env.DB.prepare("SELECT * FROM reports WHERE work_date BETWEEN ? AND ? ORDER BY work_date").bind(from, to),
    c.env.DB.prepare("SELECT * FROM attendance WHERE work_date BETWEEN ? AND ?").bind(from, to),
    c.env.DB.prepare("SELECT * FROM instructions WHERE work_date BETWEEN ? AND ? ORDER BY id").bind(from, to),
    // 「내일도 휴가」 표시를 위해 다음 날까지 읽는다.
    c.env.DB.prepare("SELECT id, member_id, start_date, end_date FROM leaves WHERE start_date <= ? AND end_date >= ?").bind(addDays(to, 1), from),
    c.env.DB.prepare("SELECT id, member_id, day, half FROM half_leaves WHERE day BETWEEN ? AND ?").bind(from, to),
    c.env.DB.prepare(MARKS).bind(from, to),
    c.env.DB.prepare("SELECT work_date, member_id, item_id, value FROM board_scores WHERE work_date BETWEEN ? AND ?").bind(from, to),
  ]);
  const config = await readConfig(c.env.DB);
  return c.json({
    board: s.results, activities: k.results as ActivityMark[], members: m.results, reports: (r.results as Record<string, unknown>[]).map(parseRow), attendance: a.results, instructions: i.results, leaves: l.results, halves: h.results,
    config, fills: await readFills(c.env.DB, from, to, config), version: await rangeVersion(c.env.DB, from, to),
  });
});

/** 기간 안의 무엇이든 바뀌면 달라지는 짧은 표식. 화면은 이것만 자주 묻고, 달라졌을 때만 전체를 다시 읽는다. */
async function rangeVersion(db: D1Database, from: string, to: string) {
  const rows = await db.batch([
    db.prepare("SELECT COUNT(*) n, MAX(updated_at) t FROM reports WHERE work_date BETWEEN ? AND ?").bind(from, to),
    db.prepare("SELECT COUNT(*) n, MAX(updated_at) t FROM attendance WHERE work_date BETWEEN ? AND ?").bind(from, to),
    db.prepare("SELECT COUNT(*) n, MAX(updated_at) t FROM board_scores WHERE work_date BETWEEN ? AND ?").bind(from, to),
    db.prepare("SELECT COUNT(*) n, MAX(updated_at) t FROM instructions WHERE work_date BETWEEN ? AND ?").bind(from, to),
    db.prepare("SELECT COUNT(*) n, MAX(updated_at) t FROM activity_marks WHERE work_date BETWEEN ? AND ?").bind(from, to),
    db.prepare("SELECT COUNT(*) n, MAX(updated_at) t FROM app_config"),
    db.prepare("SELECT COUNT(*) n, MAX(updated_at) t FROM leaves"),
    db.prepare("SELECT COUNT(*) n, MAX(updated_at) t FROM half_leaves"),
    db.prepare("SELECT COUNT(*) n, GROUP_CONCAT(name || part || active || sort) t FROM members"),
  ]);
  return rows.map(r => { const x = (r.results[0] ?? {}) as { n?: number; t?: string }; return `${x.n ?? 0}:${x.t ?? ""}`; }).join("|");
}

app.get("/admin/version", async c => {
  const from = c.req.query("from"), to = c.req.query("to");
  if (!isDate(from) || !isDate(to)) return bad(c, "기간을 골라 주세요");
  return c.json({ version: await rangeVersion(c.env.DB, from, to) });
});

// 팀장에게 알릴 새 소식: after 뒤에 팀원이 직접 낸 보고, 지시사항 회신, 팀원이 넣은 휴가.
app.get("/admin/news", leaderOnly, async c => {
  const at = now(), q = c.req.query("after") ?? "", me = c.get("me"), db = c.env.DB;
  // 처음이거나 값이 이상하면 지금부터 센다. 오래 비웠어도 7일 앞까지만 본다.
  if (Number.isNaN(Date.parse(q))) return c.json({ at, items: [] });
  const after = [new Date(q).toISOString(), new Date(Date.now() - 7 * 86400e3).toISOString()].sort()[1];
  const [r, i, l, h, e] = await db.batch([
    db.prepare(`SELECT r.kind, r.work_date date, r.updated_at at, r.submitted_at <> r.updated_at edited, m.id member_id, m.name FROM reports r JOIN members m ON m.id = r.member_id
      WHERE r.updated_at > ? AND r.updated_at <= ? AND r.edited_by = '' AND r.member_id <> ? ORDER BY r.updated_at DESC LIMIT 50`).bind(after, at, me.id),
    db.prepare(`SELECT 'reply' kind, i.id, i.work_date date, i.reply_at at, 0 edited, m.id member_id, m.name FROM instructions i JOIN members m ON m.id = i.member_id
      WHERE i.reply_at > ? AND i.reply_at <= ? AND i.reply <> '' AND i.member_id <> ? ORDER BY i.reply_at DESC LIMIT 50`).bind(after, at, me.id),
    db.prepare(`SELECT 'leave' kind, l.id, l.start_date date, l.updated_at at, 0 edited, m.id member_id, m.name FROM leaves l JOIN members m ON m.id = l.member_id
      WHERE l.updated_at > ? AND l.updated_at <= ? AND l.edited_by <> ? ORDER BY l.updated_at DESC LIMIT 50`).bind(after, at, me.name),
    db.prepare(`SELECT 'half' kind, h.id, h.day date, h.updated_at at, 0 edited, m.id member_id, m.name FROM half_leaves h JOIN members m ON m.id = h.member_id
      WHERE h.updated_at > ? AND h.updated_at <= ? AND h.edited_by <> ? ORDER BY h.updated_at DESC LIMIT 50`).bind(after, at, me.name),
    db.prepare(`SELECT 'event' kind, e.id, e.start_date date, e.updated_at at, 0 edited, m.id member_id, m.name FROM team_events e JOIN members m ON m.id = e.member_id
      WHERE e.updated_at > ? AND e.updated_at <= ? AND e.edited_by <> ? ORDER BY e.updated_at DESC LIMIT 50`).bind(after, at, me.name),
  ]);
  const items = [...r.results, ...i.results, ...l.results, ...h.results, ...e.results] as { at: string }[];
  return c.json({ at, items: items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 50) });
});

// 새해 첫 로그인 안내. 그해에 한 번 「확인」하면 어느 PC 에서도 다시 뜨지 않는다. 지난해에 쓴 기록이 없으면(올해 처음 쓰기 시작) 묻지 않는다.
app.get("/admin/new-year", leaderOnly, async c => {
  const year = todayKst().slice(0, 4), [a, b] = await c.env.DB.batch<{ value?: string }>([
    c.env.DB.prepare("SELECT value FROM app_config WHERE key = 'new_year_seen'"),
    c.env.DB.prepare("SELECT 1 FROM reports WHERE updated_at < ? LIMIT 1").bind(new Date(`${year}-01-01T00:00:00+09:00`).toISOString()),
  ]);
  return c.json({ year, show: b.results.length > 0 && a.results[0]?.value !== JSON.stringify(year) });
});
app.post("/admin/new-year", leaderOnly, async c => {
  await writeSetting(c.env.DB, "new_year_seen", todayKst().slice(0, 4));
  return c.json({ ok: true });
});

// --- 팀장 지시사항 ---
app.post("/admin/instructions", async c => {
  const b = await body(c);
  const date = String(b.date ?? ""), text = clean(b.text, 2000);
  const ids = Array.isArray(b.memberIds) ? [...new Set(b.memberIds.map(Number).filter(n => Number.isInteger(n) && n > 0))].slice(0, 100) : [];
  if (!isDate(date)) return bad(c, "날짜를 골라 주세요");
  if (!text) return bad(c, "지시사항을 적어 주세요");
  if (!ids.length) return bad(c, "받을 사람을 골라 주세요");
  const t = now(), by = c.get("me").name;
  await c.env.DB.batch(ids.map(id => c.env.DB.prepare("INSERT INTO instructions (work_date, member_id, text, sent_by, sent_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)").bind(date, id, text, by, t, t)));
  return c.json({ ok: true, count: ids.length }, 201);
});

app.delete("/admin/instructions/:id", async c => {
  await c.env.DB.prepare("DELETE FROM instructions WHERE id = ?").bind(Number(c.req.param("id"))).run();
  return c.json({ ok: true });
});

app.put("/admin/reports/:memberId/:date/:kind", async c => {
  const { date, kind } = c.req.param(), memberId = Number(c.req.param("memberId"));
  if (!isDate(date) || !KINDS.includes(kind)) return bad(c, "잘못된 보고서예요");
  const b = await body(c), db = c.env.DB;
  // 평균이 들어가는 항목을 고치면, 고친 값이 평균 대신 현황판과 점수에 들어간다. 평균 이상으로 고쳤거나 항목을 삭제하면(toAvg) 정한 값을 지운다.
  const old = kind === "end" ? await db.prepare("SELECT data v FROM reports WHERE work_date = ? AND member_id = ? AND kind = 'end'").bind(date, memberId).first<{ v: string }>() : null;
  const row = await saveReport(db, date, memberId, kind, b.data, c.get("me").name);
  if (kind === "end") {
    const cfg = await readConfig(db), was = metrics({ end: old ? JSON.parse(old.v) : null }, cfg), is = metrics({ end: (b.data ?? {}) as EndReport }, cfg), means = await readFills(db, date, date, cfg);
    const fixed = FILL_KEYS.filter(k => b.toAvg === k || was[k] !== is[k]);
    if (fixed.length) await db.batch(fixed.map(k => (b.toAvg === k || is[k] >= (means[k][date] ?? 0) ? dropBoard : putBoard)(db, date, memberId, fillId(k), is[k])));
  }
  return c.json({ report: row ? parseRow(row) : null });
});

// 보고 하나를 통째로 지운다. 팀장만, 지난 날짜도 된다.
app.delete("/admin/reports/:memberId/:date/:kind", leaderOnly, async c => {
  const { date, kind } = c.req.param();
  if (!isDate(date) || !KINDS.includes(kind)) return bad(c, "잘못된 보고서예요");
  const id = Number(c.req.param("memberId")), db = c.env.DB;
  await db.batch([
    db.prepare("DELETE FROM reports WHERE member_id = ? AND work_date = ? AND kind = ?").bind(id, date, kind),
    ...(kind === "end" ? FILL_KEYS.map(k => dropBoard(db, date, id, fillId(k))) : []),
    ...(kind === "start" ? [dropUses(c.env.DB, date, id), db.prepare("DELETE FROM own_starts WHERE member_id = ? AND work_date = ?").bind(id, date)] : []),
  ]);
  return c.json({ ok: true });
});

app.put("/admin/attendance/:memberId/:date", async c => {
  const date = c.req.param("date"), memberId = Number(c.req.param("memberId"));
  if (!isDate(date)) return bad(c, "날짜가 잘못됐어요");
  const b = await body(c);
  if (b.score === null || b.score === "") {
    await c.env.DB.prepare("DELETE FROM attendance WHERE member_id = ? AND work_date = ?").bind(memberId, date).run();
    return c.json({ ok: true });
  }
  const score = Number(b.score);
  if (!Number.isFinite(score) || Math.abs(score) > 1000) return bad(c, "근태 점수는 숫자로 적어 주세요");
  await c.env.DB.prepare("INSERT INTO attendance (work_date, member_id, score, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(work_date, member_id) DO UPDATE SET score = excluded.score, updated_at = excluded.updated_at")
    .bind(date, memberId, score, now()).run();
  return c.json({ ok: true });
});

const putBoard = (db: D1Database, date: string, id: number, item: string, value: number) =>
  db.prepare("INSERT INTO board_scores (work_date, member_id, item_id, value, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(work_date, member_id, item_id) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").bind(date, id, item, value, now());
const dropBoard = (db: D1Database, date: string, id: number, item: string) => db.prepare("DELETE FROM board_scores WHERE work_date = ? AND member_id = ? AND item_id = ?").bind(date, id, item);
// 현황판 추가 항목의 값 한 칸. 비우면 지운다. 「보고 보내지 않음·미실시 없음」(duty:…, 팀장만)과 평균을 대신하는 값(fill:…)도 여기에 둔다.
app.put("/admin/board-score/:memberId/:date/:item", async c => {
  const { date, item } = c.req.param(), memberId = Number(c.req.param("memberId")), db = c.env.DB;
  if (!isDate(date)) return bad(c, "날짜가 잘못됐어요");
  const b = await body(c), duty = DUTY_KEYS.some(k => dutyId(k) === item), fixed = duty || FILL_KEYS.some(k => fillId(k) === item);
  if (duty && !c.get("leader")) return bad(c, "팀장만 고칠 수 있어요", 403);
  if (b.value === null || b.value === "") {
    await dropBoard(db, date, memberId, item).run();
    return c.json({ ok: true });
  }
  const value = Number(b.value);
  if (typeof b.value !== "number" || !Number.isFinite(value) || Math.abs(value) > 1000) return bad(c, "숫자로 적어 주세요(−1000~1000)");
  if (fixed ? value < 0 || (duty && (value > 9 || !Number.isInteger(value))) : false) return bad(c, duty ? "0부터 9까지의 횟수로 적어 주세요(0은 없음)" : "0 이상으로 적어 주세요");
  if (!fixed && !(await readConfig(db)).boardItems.some(x => x.id === item)) return bad(c, "설정에서 지운 항목이에요", 404);
  if (!(await db.prepare("SELECT 1 FROM members WHERE id = ?").bind(memberId).first())) return bad(c, "없는 팀원이에요", 404);
  await putBoard(db, date, memberId, item, value).run();
  return c.json({ ok: true });
});

const PUT_MARK = `INSERT INTO activity_marks (work_date, member_id, points, state, basis, decided_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(work_date, member_id) DO UPDATE SET points = excluded.points, state = excluded.state, basis = excluded.basis, decided_by = excluded.decided_by, updated_at = excluded.updated_at`;
/** 수락을 기다리는 기타 활동(최근 1년). 로그아웃할 때 묻는 데 쓴다. */
app.get("/admin/activity/pending", leaderOnly, async c => {
  const { results } = await c.env.DB.prepare(`SELECT r.member_id, r.work_date, r.data, m.name, k.basis FROM reports r JOIN members m ON m.id = r.member_id LEFT JOIN activity_marks k ON k.member_id = r.member_id AND k.work_date = r.work_date
    WHERE r.kind = 'end' AND m.active = 1 AND r.work_date >= ? AND json_array_length(r.data, '$.activities') > 0 ORDER BY r.work_date DESC, m.sort, m.id`).bind(addDays(todayKst(), -366)).all<{ member_id: number; work_date: string; data: string; name: string; basis: string | null }>();
  return c.json({ items: results.flatMap(r => { const end = normalizeEnd(JSON.parse(r.data)), basis = activityBasis(end); return basis && basis !== r.basis ? [{ memberId: r.member_id, name: r.name, date: r.work_date, points: activityProposal(end.activities), basis }] : []; }) });
});
/** 여러 건을 제안 점수대로 한꺼번에 수락한다. 보고 있던 내용(basis)과 지금 보고가 다르면 그 건은 빼고 세어 알린다. */
app.post("/admin/activity/accept", leaderOnly, async c => {
  const b = await body(c), db = c.env.DB, t = now(), by = c.get("me").name;
  const items = (Array.isArray(b.items) ? b.items : []).slice(0, 1000).filter((x): x is { memberId: number; date: string; basis: string } => !!x && Number.isInteger(x.memberId) && isDate(x.date) && typeof x.basis === "string");
  if (!items.length) return bad(c, "수락할 기타 활동이 없어요");
  const { results } = await db.prepare("SELECT r.member_id, r.work_date, r.data FROM reports r JOIN json_each(?) j ON r.member_id = json_extract(j.value, '$.memberId') AND r.work_date = json_extract(j.value, '$.date') WHERE r.kind = 'end'").bind(JSON.stringify(items.map(({ memberId, date }) => ({ memberId, date })))).all<{ member_id: number; work_date: string; data: string }>();
  const ends = new Map(results.map(r => [`${r.work_date}|${r.member_id}`, normalizeEnd(JSON.parse(r.data))]));
  const same = items.filter(x => { const e = ends.get(`${x.date}|${x.memberId}`); return !!e && !!x.basis && activityBasis(e) === x.basis; });
  if (!same.length) return bad(c, "기타 활동 내용이 그 사이 바뀌었어요. 새 내용을 확인하고 다시 눌러 주세요", 409);
  await db.batch(same.map(x => db.prepare(PUT_MARK).bind(x.date, x.memberId, activityProposal(ends.get(`${x.date}|${x.memberId}`)!.activities), "ok", x.basis, by, t)));
  return c.json({ saved: same.length, changed: items.length - same.length });
});
// 기타 활동 점수의 최종 수락. state: ok(수락) / no(반영 안 함) / null(확인 전으로 되돌리기)
app.put("/admin/activity/:memberId/:date", leaderOnly, async c => {
  const date = c.req.param("date"), memberId = Number(c.req.param("memberId")), db = c.env.DB, b = await body(c), points = Number(b.points);
  if (!isDate(date)) return bad(c, "날짜가 잘못됐어요");
  if (b.state === null) { await db.prepare("DELETE FROM activity_marks WHERE member_id = ? AND work_date = ?").bind(memberId, date).run(); return c.json({ ok: true }); }
  if (b.state !== "ok" && b.state !== "no") return bad(c, "수락할지 골라 주세요");
  if (!Number.isFinite(points) || Math.abs(points) > 100) return bad(c, "점수는 -100부터 100 사이 숫자로 적어 주세요");
  const r = await db.prepare("SELECT data FROM reports WHERE member_id = ? AND work_date = ? AND kind = 'end'").bind(memberId, date).first<{ data: string }>(), basis = r ? activityBasis(JSON.parse(r.data)) : "";
  if (!basis) return bad(c, "이날 적은 기타 활동이 없어요", 404);
  // 보고 있던 내용과 지금 보고가 다르면 새 내용을 보고 정하게 한다.
  if (b.basis !== basis) return bad(c, "기타 활동 내용이 그 사이 바뀌었어요. 새 내용을 확인하고 다시 눌러 주세요", 409);
  await db.prepare(PUT_MARK).bind(date, memberId, Math.round(points * 10) / 10, b.state, basis, c.get("me").name, now()).run();
  return c.json({ ok: true });
});

app.post("/admin/import", async c => {
  const b = await body(c);
  const reports = Array.isArray(b.reports) ? b.reports.slice(0, 3000) : [];
  const attendance = Array.isArray(b.attendance) ? b.attendance.slice(0, 3000) : [];
  const editor = `${c.get("me").name}(엑셀)`, t = now();
  const stmts: D1PreparedStatement[] = [];
  let saved = 0;
  for (const r of reports as Record<string, unknown>[]) {
    if (!isDate(r.date) || !KINDS.includes(String(r.kind))) continue;
    saved++;
    stmts.push(c.env.DB.prepare(`INSERT INTO reports (work_date, member_id, kind, data, submitted_at, updated_at, edited_by) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(work_date, member_id, kind) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, edited_by = excluded.edited_by`)
      // 새로 넣는 보고는 실제로 낸 시각을 모르므로 비워 둔다(늦게 낸 것으로 보지 않는다). 있던 보고는 처음 낸 시각이 그대로 남는다.
      .bind(r.date, Number(r.memberId), r.kind, JSON.stringify(r.data ?? {}), "", t, editor));
    if (r.kind === "start") stmts.push(copyStart(c.env.DB, r.date, Number(r.memberId), "", false));
  }
  for (const a of attendance as Record<string, unknown>[]) {
    if (!isDate(a.date) || !Number.isFinite(Number(a.score))) continue;
    saved++;
    stmts.push(c.env.DB.prepare("INSERT INTO attendance (work_date, member_id, score, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(work_date, member_id) DO UPDATE SET score = excluded.score, updated_at = excluded.updated_at")
      .bind(a.date, Number(a.memberId), Number(a.score), t));
  }
  if (saved) stmts.push(syncOff(c.env.DB, "work_date >= ?", todayKst()));
  for (let i = 0; i < stmts.length; i += 50) await c.env.DB.batch(stmts.slice(i, i + 50));
  stay = null;
  return c.json({ saved });
});

// 설정 화면이 읽는 자료. 설정 보기 권한을 받은 사람도 읽지만, 바꾸는 길은 모두 leaderOnly 다.
app.get("/admin/settings", async c => {
  const db = c.env.DB;
  // 설정을 열 때는 그 사이 낸 보고까지 넣어 평균 치료일수를 다시 계산한다.
  stay = null;
  const [m, d] = await db.batch([
    db.prepare("SELECT id, name, part, role, sort, active, created_at FROM members ORDER BY sort, id"),
    db.prepare("SELECT d.*, m.name FROM delegations d JOIN members m ON m.id = d.member_id ORDER BY d.id DESC LIMIT 200"),
  ]);
  return c.json({ members: m.results, delegations: d.results, views: await readViews(db), config: await readConfig(db), leaveTotals: await readLeaveTotals(db), stay: await readStay(db), grants: Object.fromEntries(await Promise.all(GRANTS.map(async g => [g.key, await readEditors(db, g.key)]))) });
});

app.put("/admin/leave-totals", leaderOnly, async c => {
  const totals = cleanTotals((await body(c)).totals);
  await c.env.DB.prepare("INSERT INTO app_config (key, value, updated_at) VALUES ('leave_totals', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
    .bind(JSON.stringify(totals), now()).run();
  return c.json({ totals });
});

app.put("/admin/grants/:key", leaderOnly, beforeAccess, async c => {
  const ids = cleanIds((await body(c)).ids), key = GRANTS.find(g => g.key === c.req.param("key"))?.key;
  if (!key) return bad(c, "없는 권한이에요", 404);
  await writeSetting(c.env.DB, key, ids);
  return c.json({ ids });
});

app.put("/admin/viewers", leaderOnly, beforeAccess, async c => {
  const views = cleanViews((await body(c)).views);
  await c.env.DB.prepare("INSERT INTO app_config (key, value, updated_at) VALUES ('viewers', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
    .bind(JSON.stringify({ v: 4, views }), now()).run();
  return c.json({ views });
});

// --- 팀장 전용 설정 ---------------------------------------------------------------------------
app.put("/admin/config", leaderOnly, async c => {
  // 일지 항목, 이름 색, 적용인원은 다른 단추로 따로 저장한다. 설정 화면이 들고 있던 옛 값으로 덮지 않는다.
  // 화면은 바꾼 칸만 보낸다. 보내지 않은 칸은 저장돼 있던 값을 그대로 둔다(다른 PC 에서 바꾼 설정을 옛 값으로 덮지 않는다).
  const old = await readConfig(c.env.DB), { journalItems, journalEmojis, personColors, boardCounts } = old;
  const next = mergeConfig({ ...old, ...((await body(c)).config as object) });
  // 수가표의 「최종반영일」은 수가가 정말 달라졌을 때 서버가 적는다.
  const feesAt = JSON.stringify(next.fees) === JSON.stringify(old.fees) ? old.feesAt : todayKst();
  const cfg = { ...next, journalItems, journalEmojis, personColors, boardCounts, feesAt };
  await c.env.DB.prepare("INSERT INTO app_config (key, value, updated_at) VALUES ('config', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
    .bind(JSON.stringify(cfg), now()).run();
  return c.json({ config: cfg });
});

// 팀장일지 화면에서 바꾼 일지 항목(이름·색·반복·줄·순서)과 이모티콘. 다른 설정은 건드리지 않는다.
app.put("/admin/journal-items", leaderOnly, async c => {
  const { items, emojis } = await body(c);
  if (!Array.isArray(items) && !Array.isArray(emojis)) return bad(c, "항목을 확인해 주세요");
  const cfg = mergeConfig({ ...(await readConfig(c.env.DB)), ...(Array.isArray(items) ? { journalItems: items as never } : {}), ...(Array.isArray(emojis) ? { journalEmojis: emojis as never } : {}) });
  await c.env.DB.prepare("INSERT INTO app_config (key, value, updated_at) VALUES ('config', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
    .bind(JSON.stringify(cfg), now()).run();
  return c.json({ config: cfg });
});

// 직원 이름 색과 현황판의 적용인원. 하나씩 바로 저장하고, 빈 값이면 처음대로 돌린다.
app.put("/admin/person-color/:id", leaderOnly, async c => {
  const old = await readConfig(c.env.DB), { color } = await body(c), cfg = mergeConfig({ ...old, personColors: { ...old.personColors, [c.req.param("id")]: String(color ?? "") } });
  await writeSetting(c.env.DB, "config", cfg);
  return c.json({ config: cfg });
});
app.put("/admin/board-count", leaderOnly, async c => {
  const b = await body(c), key = clean(b.key, 60), n = b.count === null || b.count === "" ? 0 : Number(b.count), old = await readConfig(c.env.DB);
  if (!key || !Number.isInteger(n) || n < 0 || n > 999) return bad(c, "적용인원은 1부터 999까지 적어 주세요");
  const cfg = mergeConfig({ ...old, boardCounts: { ...old.boardCounts, [key]: n } });
  await writeSetting(c.env.DB, "config", cfg);
  return c.json({ config: cfg });
});

const validPart = (p: string) => (PARTS as readonly string[]).includes(p) || p === "관리";

app.post("/admin/members", leaderOnly, async c => {
  const b = await body(c);
  const name = clean(b.name, 20), part = clean(b.part, 20);
  if (!name || !validPart(part)) return bad(c, "이름과 파트를 골라 주세요");
  const max = await c.env.DB.prepare("SELECT COALESCE(MAX(sort), 0) AS s FROM members").first<{ s: number }>();
  await c.env.DB.prepare("INSERT INTO members (name, part, role, pin_hash, sort) VALUES (?, ?, 'member', ?, ?)").bind(name, part, await hashSecret(DEFAULT_PIN), (max?.s ?? 0) + 1).run();
  return c.json({ ok: true }, 201);
});

app.patch("/admin/members/:id", leaderOnly, async c => {
  const id = Number(c.req.param("id")), b = await body(c);
  const m = await c.env.DB.prepare("SELECT * FROM members WHERE id = ?").bind(id).first<{ name: string; part: string; sort: number; active: number; role: string }>();
  if (!m) return bad(c, "없는 팀원이에요", 404);
  const name = b.name === undefined ? m.name : clean(b.name, 20);
  const part = b.part === undefined ? m.part : clean(b.part, 20);
  const sort = b.sort === undefined ? m.sort : Number(b.sort) || 0;
  const active = b.active === undefined ? m.active : b.active ? 1 : 0;
  if (!name || !validPart(part)) return bad(c, "이름과 파트를 확인해 주세요");
  if (m.role === "leader" && !active) return bad(c, "팀장 계정은 뺄 수 없어요");
  await c.env.DB.prepare("UPDATE members SET name = ?, part = ?, sort = ?, active = ? WHERE id = ?").bind(name, part, sort, active, id).run();
  if (!active) await c.env.DB.prepare("DELETE FROM sessions WHERE member_id = ?").bind(id).run();
  return c.json({ ok: true });
});

app.post("/admin/members/:id/reset-pin", leaderOnly, async c => {
  const id = Number(c.req.param("id"));
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE members SET pin_hash = ?, must_change = 1 WHERE id = ?").bind(await hashSecret(DEFAULT_PIN), id),
    c.env.DB.prepare("DELETE FROM sessions WHERE member_id = ?").bind(id),
  ]);
  return c.json({ ok: true });
});

app.post("/admin/delegations", leaderOnly, beforeAccess, async c => {
  const b = await body(c);
  const memberId = Number(b.memberId), start = b.start, end = b.end || null;
  if (!memberId || !isDate(start) || (end !== null && (!isDate(end) || end < start))) return bad(c, "위임할 사람과 기간을 확인해 주세요");
  await c.env.DB.prepare("INSERT INTO delegations (member_id, start_date, end_date) VALUES (?, ?, ?)").bind(memberId, start, end).run();
  return c.json({ ok: true }, 201);
});

app.delete("/admin/delegations/:id", leaderOnly, beforeAccess, async c => {
  await c.env.DB.prepare("UPDATE delegations SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL").bind(now(), Number(c.req.param("id"))).run();
  return c.json({ ok: true });
});

app.notFound(c => c.json({ error: "not found" }, 404));
app.onError((err, c) => {
  console.error(`[api] ${c.req.method} ${c.req.path} 500\n${describeError(err)}`);
  return c.json({ error: "잠시 뒤 다시 시도해 주세요" }, 500);
});

export default app;
