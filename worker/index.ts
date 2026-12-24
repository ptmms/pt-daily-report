// /api 는 여기서, 나머지 화면은 정적 파일(ASSETS)이 처리한다.
import { Hono, type Context, type MiddlewareHandler } from "hono";
import { type DateRange, type View, type Views, DEFAULT_PIN, PARTS, REPORT_VIEWS, SEED_MEMBERS, VIEW_MENUS, addDays, cleanPrefs, cleanRepeat, cleanViews, menuOrder, mergeConfig, shiftMonth, todayKst } from "../src/domain";
import { type Bindings, bad, bearerToken, checkSecret, clean, describeError, hashSecret, rateLimited } from "./lib";

type Me = { id: number; name: string; part: string; role: string; must_change: number };
type Env = { Bindings: Bindings; Variables: { me: Me; admin: boolean; leader: boolean; views: View[] } };

const app = new Hono<Env>().basePath("/api");
const now = () => new Date().toISOString();
const KINDS = ["start", "end"];
const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const realDate = (v: unknown): v is string => isDate(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

app.use("*", async (c, next) => {
  await next();
  c.header("cache-control", "no-store");
  c.header("x-robots-tag", "noindex");
});

// 첫 요청 때 팀원 명단을 만든다(팀원이 하나도 없을 때만).
let seeded = false;
app.use("*", async (c, next) => {
  if (!seeded) {
    const row = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM members").first<{ n: number }>();
    if (!row?.n) {
      const stmts = [];
      for (const [i, m] of SEED_MEMBERS.entries())
        stmts.push(c.env.DB.prepare("INSERT INTO members (name, part, role, pin_hash, sort) VALUES (?, ?, ?, ?, ?)").bind(m.name, m.part, m.role, await hashSecret(DEFAULT_PIN), i));
      await c.env.DB.batch(stmts);
    }
    seeded = true;
  }
  await next();
});

app.get("/health", c => c.json({ ok: true }));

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
  const own = leader ? [] : (await readViews(c.env.DB))[me.id] ?? [];
  c.set("views", VIEW_MENUS.filter(k => leader || own.includes(k) || (admin && (REPORT_VIEWS as readonly View[]).includes(k))));
  await next();
};
const adminOnly: MiddlewareHandler<Env> = async (c, next) => {
  // 현황판·통계·분석·엑셀은 같은 자료(range)를 읽으므로 그중 하나의 보기 권한만 있어도 된다.
  if (c.req.method === "GET" && (c.req.path === "/api/admin/range" || c.req.path === "/api/admin/version")) return c.get("views").some(k => (REPORT_VIEWS as readonly View[]).includes(k)) ? next() : bad(c, "관리자만 볼 수 있어요", 403);
  return c.get("admin") ? next() : bad(c, "관리자만 볼 수 있어요", 403);
};

async function readViews(db: D1Database): Promise<Views> {
  const r = await db.prepare("SELECT value FROM app_config WHERE key = 'viewers'").first<{ value: string }>();
  try { return cleanViews(r ? JSON.parse(r.value) : null); } catch { return {}; }
}
const leaderOnly: MiddlewareHandler<Env> = async (c, next) => (c.get("leader") ? next() : bad(c, "팀장만 바꿀 수 있어요", 403));

// 팀장일지는 보기 권한을 받은 사람도 읽을 수 있고, 쓰기는 팀장만 한다.
const journalAccess: MiddlewareHandler<Env> = async (c, next) =>
  c.get("leader") || (c.req.method === "GET" && c.get("views").includes("journal")) ? next() : bad(c, "팀장만 할 수 있어요", 403);

const body = async (c: Context) => (await c.req.json().catch(() => ({}))) as Record<string, unknown>;

async function readConfig(db: D1Database) {
  const r = await db.prepare("SELECT value FROM app_config WHERE key = 'config'").first<{ value: string }>();
  return mergeConfig(r ? JSON.parse(r.value) : null);
}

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
app.use("/reports/*", auth);
app.use("/reports", auth);
app.use("/leaves/*", auth);
app.use("/leaves", auth);
app.use("/instructions", auth);
app.use("/instructions/*", auth);
app.use("/journal/*", auth, journalAccess);
app.use("/journal", auth, journalAccess);
app.use("/admin/*", auth, adminOnly);

app.get("/me", async c => c.json({ me: c.get("me"), admin: c.get("admin"), leader: c.get("leader"), views: c.get("views"), menu: menuOrder((await readPrefs(c.env.DB, c.get("me").id)).menu), today: todayKst() }));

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

// 개인 설정: 추가처방 치료실 고정, 묶음 버튼, 메뉴 순서(menu). 둘은 따로 저장하고 서로 지우지 않는다.
async function readPrefs(db: D1Database, id: number): Promise<Record<string, unknown>> {
  const r = await db.prepare("SELECT value FROM member_prefs WHERE member_id = ?").bind(id).first<{ value: string }>();
  try { return (r && JSON.parse(r.value)) || {}; } catch { return {}; /* 깨진 값은 빈 설정으로 */ }
}
const writePrefs = (db: D1Database, id: number, v: unknown) =>
  db.prepare("INSERT INTO member_prefs (member_id, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(member_id) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
    .bind(id, JSON.stringify(v), now()).run();
app.get("/me/prefs", async c => c.json({ prefs: cleanPrefs(await readPrefs(c.env.DB, c.get("me").id)) }));
app.put("/me/prefs", async c => {
  const id = c.get("me").id, prefs = cleanPrefs((await body(c)).prefs), { menu } = await readPrefs(c.env.DB, id);
  await writePrefs(c.env.DB, id, { ...prefs, menu });
  return c.json({ prefs });
});
app.put("/me/menu", async c => {
  const id = c.get("me").id, menu = menuOrder((await body(c)).menu);
  await writePrefs(c.env.DB, id, { ...(await readPrefs(c.env.DB, id)), menu });
  return c.json({ menu });
});

// --- 휴가 -----------------------------------------------------------------------------------
// 누구나 전체 일정을 보고 자기 휴가를 넣고 고치고 지운다. 관리자는 모두의 것을 다룬다.
app.get("/leaves", async c => {
  const from = c.req.query("from"), to = c.req.query("to");
  if (!isDate(from) || !isDate(to)) return bad(c, "기간을 골라 주세요");
  const { results } = await c.env.DB.prepare(`SELECT l.id, l.member_id, l.start_date, l.end_date, l.edited_by, m.name, m.part FROM leaves l JOIN members m ON m.id = l.member_id
    WHERE m.active = 1 AND l.start_date <= ? AND l.end_date >= ? ORDER BY l.start_date, m.sort, l.id`).bind(to, from).all();
  return c.json({ leaves: results });
});

/** 입력값과 권한을 확인한다. 문제가 있으면 응답을, 없으면 저장할 값을 돌려준다. 떨어진 날은 ranges 로 여러 묶음을 한 번에 보낸다. */
async function checkLeave(c: Context<Env>, id: number) {
  const b = await body(c), me = c.get("me");
  const memberId = b.memberId === undefined ? me.id : Number(b.memberId);
  const raw = (Array.isArray(b.ranges) ? b.ranges : [{ start: b.start, end: b.end }]) as Partial<DateRange>[];
  if (!c.get("admin") && memberId !== me.id) return { res: bad(c, "내 휴가만 넣고 고칠 수 있어요", 403) };
  if (!raw.length || raw.length > 200) return { res: bad(c, "휴가 날짜를 골라 주세요") };
  const ranges: DateRange[] = [];
  for (const r of raw) {
    if (!realDate(r?.start) || !realDate(r.end) || r.end < r.start) return { res: bad(c, "휴가 시작일과 종료일을 확인해 주세요") };
    if (r.end > addDays(r.start, 365)) return { res: bad(c, "휴가는 한 번에 1년까지만 넣을 수 있어요") };
    ranges.push({ start: r.start, end: r.end });
  }
  ranges.sort((a, b) => a.start.localeCompare(b.start));
  if (ranges.some((r, i) => i > 0 && r.start <= ranges[i - 1].end)) return { res: bad(c, "고른 날짜가 서로 겹쳐요") };
  if (!(await c.env.DB.prepare("SELECT id FROM members WHERE id = ? AND active = 1").bind(memberId).first())) return { res: bad(c, "없는 팀원이에요", 404) };
  const { results } = await c.env.DB.prepare("SELECT start_date, end_date FROM leaves WHERE member_id = ? AND id <> ? AND start_date <= ? AND end_date >= ? ORDER BY start_date").bind(memberId, id, ranges[ranges.length - 1].end, ranges[0].start).all<{ start_date: string; end_date: string }>();
  const dup = results.find(l => ranges.some(r => l.start_date <= r.end && l.end_date >= r.start));
  if (dup) return { res: bad(c, `이미 넣은 휴가(${dup.start_date} ~ ${dup.end_date})와 겹쳐요`, 409) };
  return { memberId, ranges };
}
const addLeave = (c: Context<Env>, memberId: number, r: DateRange) =>
  c.env.DB.prepare("INSERT INTO leaves (member_id, start_date, end_date, edited_by, updated_at) VALUES (?, ?, ?, ?, ?)").bind(memberId, r.start, r.end, c.get("me").name, now());
async function ownLeave(c: Context<Env>, id: number) {
  const l = await c.env.DB.prepare("SELECT member_id FROM leaves WHERE id = ?").bind(id).first<{ member_id: number }>();
  if (!l) return bad(c, "이미 지워진 휴가예요", 404);
  return c.get("admin") || l.member_id === c.get("me").id ? null : bad(c, "내 휴가만 고치고 지울 수 있어요", 403);
}

app.post("/leaves", async c => {
  const v = await checkLeave(c, 0);
  if (v.res) return v.res;
  await c.env.DB.batch(v.ranges.map(r => addLeave(c, v.memberId, r)));
  return c.json({ ok: true }, 201);
});
app.put("/leaves/:id", async c => {
  const id = Number(c.req.param("id")), no = await ownLeave(c, id);
  if (no) return no;
  const v = await checkLeave(c, id);
  if (v.res) return v.res;
  const [first, ...rest] = v.ranges;
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE leaves SET member_id = ?, start_date = ?, end_date = ?, edited_by = ?, updated_at = ? WHERE id = ?").bind(v.memberId, first.start, first.end, c.get("me").name, now(), id),
    ...rest.map(r => addLeave(c, v.memberId, r)),
  ]);
  return c.json({ ok: true });
});
app.delete("/leaves/:id", async c => {
  const id = Number(c.req.param("id")), no = await ownLeave(c, id);
  if (no) return no;
  await c.env.DB.prepare("DELETE FROM leaves WHERE id = ?").bind(id).run();
  return c.json({ ok: true });
});

// --- 팀장일지 (쓰기는 팀장만) -------------------------------------------------------------------------
// 반복 일지는 시작일이 기간보다 앞이라도 같이 보낸다. 어느 날에 보일지는 화면(journalOn)이 정한다.
app.get("/journal", async c => {
  const from = c.req.query("from"), to = c.req.query("to");
  if (!isDate(from) || !isDate(to)) return bad(c, "기간을 골라 주세요");
  const db = c.env.DB;
  const [e, d] = await db.batch([
    db.prepare(`SELECT j.id, j.work_date, j.item, j.item_name, j.text, j.repeat, j.repeat_until, o.sort FROM journal j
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
  ]);
  return c.json({ stamp: r.map(x => { const v = (x.results[0] ?? {}) as { n?: number; t?: number | string }; return `${v.n ?? 0}:${v.t ?? ""}`; }).join("|") });
});
async function checkJournal(c: Context<Env>) {
  // 새로 적을 때는 여러 날(dates)을 한꺼번에 보낼 수 있다. 날마다 따로 저장해 하나씩 고치고 지울 수 있게 한다.
  const b = await body(c), dates = Array.isArray(b.dates) ? [...new Set(b.dates)] : [b.date], repeat = cleanRepeat(b.repeat), until = repeat && b.until ? b.until : null;
  const item = clean(b.item, 40), itemName = clean(b.itemName, 20), text = clean(b.text, 4000);
  if (!dates.length || !dates.every(realDate)) return { res: bad(c, "날짜를 골라 주세요") };
  if (dates.length > 366) return { res: bad(c, "일지는 한 번에 366일까지만 넣을 수 있어요") };
  if (!item || !itemName) return { res: bad(c, "항목을 골라 주세요") };
  if (until !== null && (!realDate(until) || dates.some(d => until < d))) return { res: bad(c, "반복이 끝나는 날을 확인해 주세요") };
  const t = now();
  return { rows: dates.map(d => [d, item, itemName, text, repeat, until, t]) };
}
app.post("/journal", async c => {
  const x = await checkJournal(c);
  if (x.res) return x.res;
  await c.env.DB.batch(x.rows.map(v => c.env.DB.prepare("INSERT INTO journal (work_date, item, item_name, text, repeat, repeat_until, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(...v)));
  return c.json({ ok: true }, 201);
});
app.put("/journal/:id", async c => {
  const x = await checkJournal(c);
  if (x.res) return x.res;
  const r = await c.env.DB.prepare("UPDATE journal SET work_date = ?, item = ?, item_name = ?, text = ?, repeat = ?, repeat_until = ?, updated_at = ? WHERE id = ?").bind(...x.rows[0], Number(c.req.param("id"))).run();
  return r.meta.changes ? c.json({ ok: true }) : bad(c, "이미 지워진 일지예요", 404);
});
app.delete("/journal/:id", async c => {
  const id = Number(c.req.param("id"));
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM journal WHERE id = ?").bind(id),
    c.env.DB.prepare("DELETE FROM journal_order WHERE entry_id = ?").bind(id),
    c.env.DB.prepare("DELETE FROM journal_done WHERE entry_id = ?").bind(id),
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
    db.prepare(`SELECT j.id, j.work_date, j.item, j.item_name, j.text, j.repeat, j.repeat_until, d.day FROM journal j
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
    LEFT JOIN goal_state s ON s.goal_id = g.id AND s.period = ?
    WHERE g.month = ? OR (g.yearly = 1 AND substr(g.month, 6, 2) = ? AND g.month < ?) ORDER BY g.id`).bind(m, m, m.slice(5), m).all();
  return c.json({ goals: results });
});
app.post("/journal/goals", async c => {
  const b = await body(c), text = clean(b.text, 200);
  if (!ymOk(b.month)) return bad(c, "달을 골라 주세요");
  if (!text) return bad(c, "내용을 적어 주세요");
  await c.env.DB.prepare("INSERT INTO goals (month, text, yearly, updated_at) VALUES (?, ?, ?, ?)").bind(b.month, text, b.yearly ? 1 : 0, now()).run();
  return c.json({ ok: true }, 201);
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
    c.env.DB.prepare("DELETE FROM goals WHERE id = ?").bind(id),
  ]);
  return c.json({ ok: true });
});

// --- 내 보고서 ------------------------------------------------------------------------------
const parseRow = (r: Record<string, unknown>) => ({ ...r, data: JSON.parse(String(r.data)) });

app.get("/reports", async c => {
  const date = c.req.query("date");
  if (!isDate(date)) return bad(c, "날짜를 골라 주세요");
  const { results } = await c.env.DB.prepare("SELECT * FROM reports WHERE member_id = ? AND work_date = ?").bind(c.get("me").id, date).all();
  return c.json({ reports: results.map(parseRow) });
});

app.get("/reports/last-start", async c => {
  const before = c.req.query("before");
  if (!isDate(before)) return bad(c, "날짜를 골라 주세요");
  const r = await c.env.DB.prepare("SELECT * FROM reports WHERE member_id = ? AND kind = 'start' AND work_date < ? ORDER BY work_date DESC LIMIT 1").bind(c.get("me").id, before).first();
  return c.json({ report: r ? parseRow(r) : null });
});

app.get("/reports/history", async c => {
  const { results } = await c.env.DB.prepare("SELECT work_date, kind, data, submitted_at, updated_at, edited_by FROM reports WHERE member_id = ? ORDER BY work_date DESC LIMIT 120").bind(c.get("me").id).all();
  const id = c.get("me").id, oldest = String(results.at(-1)?.work_date ?? todayKst());
  const [att, leaves, worked, mine] = await c.env.DB.batch<Record<string, unknown>>([
    c.env.DB.prepare("SELECT work_date, score FROM attendance WHERE member_id = ? ORDER BY work_date DESC LIMIT 120").bind(id),
    c.env.DB.prepare("SELECT id, member_id, start_date, end_date FROM leaves WHERE member_id = ? AND end_date >= ?").bind(id, oldest),
    c.env.DB.prepare("SELECT DISTINCT work_date FROM reports WHERE work_date >= ?").bind(oldest),
    c.env.DB.prepare("SELECT created_at FROM members WHERE id = ?").bind(id),
  ]);
  return c.json({ reports: results.map(parseRow), attendance: att.results, leaves: leaves.results, worked: worked.results.map(r => r.work_date), created_at: mine.results[0]?.created_at });
});

async function saveReport(db: D1Database, date: string, memberId: number, kind: string, data: unknown, editor: string) {
  const json = JSON.stringify(data ?? {});
  if (json.length > 100_000) throw new Error("too large");
  const t = now();
  await db.prepare(`INSERT INTO reports (work_date, member_id, kind, data, submitted_at, updated_at, edited_by) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(work_date, member_id, kind) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, edited_by = excluded.edited_by`)
    .bind(date, memberId, kind, json, t, t, editor).run();
  return db.prepare("SELECT * FROM reports WHERE work_date = ? AND member_id = ? AND kind = ?").bind(date, memberId, kind).first();
}

app.put("/reports/:date/:kind", async c => {
  const { date, kind } = c.req.param();
  if (!isDate(date) || !KINDS.includes(kind)) return bad(c, "잘못된 보고서예요");
  if (!c.get("admin") && date !== todayKst()) return bad(c, "지난 날짜 보고서는 팀장만 고칠 수 있어요", 403);
  const b = await body(c);
  const row = await saveReport(c.env.DB, date, c.get("me").id, kind, b.data, "");
  return c.json({ report: row ? parseRow(row) : null });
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

// --- 관리자 ---------------------------------------------------------------------------------
app.get("/admin/range", async c => {
  const from = c.req.query("from"), to = c.req.query("to");
  if (!isDate(from) || !isDate(to)) return bad(c, "기간을 골라 주세요");
  const [m, r, a, i, l] = await c.env.DB.batch([
    c.env.DB.prepare("SELECT id, name, part, role, sort, active, created_at FROM members ORDER BY sort, id"),
    c.env.DB.prepare("SELECT * FROM reports WHERE work_date BETWEEN ? AND ? ORDER BY work_date").bind(from, to),
    c.env.DB.prepare("SELECT * FROM attendance WHERE work_date BETWEEN ? AND ?").bind(from, to),
    c.env.DB.prepare("SELECT * FROM instructions WHERE work_date BETWEEN ? AND ? ORDER BY id").bind(from, to),
    // 「내일도 휴가」 표시를 위해 다음 날까지 읽는다.
    c.env.DB.prepare("SELECT id, member_id, start_date, end_date FROM leaves WHERE start_date <= ? AND end_date >= ?").bind(addDays(to, 1), from),
  ]);
  return c.json({
    members: m.results, reports: (r.results as Record<string, unknown>[]).map(parseRow), attendance: a.results, instructions: i.results, leaves: l.results,
    config: await readConfig(c.env.DB), version: await rangeVersion(c.env.DB, from, to),
  });
});

/** 기간 안의 무엇이든 바뀌면 달라지는 짧은 표식. 화면은 이것만 자주 묻고, 달라졌을 때만 전체를 다시 읽는다. */
async function rangeVersion(db: D1Database, from: string, to: string) {
  const rows = await db.batch([
    db.prepare("SELECT COUNT(*) n, MAX(updated_at) t FROM reports WHERE work_date BETWEEN ? AND ?").bind(from, to),
    db.prepare("SELECT COUNT(*) n, MAX(updated_at) t FROM attendance WHERE work_date BETWEEN ? AND ?").bind(from, to),
    db.prepare("SELECT COUNT(*) n, MAX(updated_at) t FROM instructions WHERE work_date BETWEEN ? AND ?").bind(from, to),
    db.prepare("SELECT COUNT(*) n, MAX(updated_at) t FROM app_config"),
    db.prepare("SELECT COUNT(*) n, MAX(updated_at) t FROM leaves"),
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
  const [r, i, l] = await db.batch([
    db.prepare(`SELECT r.kind, r.work_date date, r.updated_at at, r.submitted_at <> r.updated_at edited, m.id member_id, m.name FROM reports r JOIN members m ON m.id = r.member_id
      WHERE r.updated_at > ? AND r.updated_at <= ? AND r.edited_by = '' AND r.member_id <> ? ORDER BY r.updated_at DESC LIMIT 50`).bind(after, at, me.id),
    db.prepare(`SELECT 'reply' kind, i.id, i.work_date date, i.reply_at at, 0 edited, m.id member_id, m.name FROM instructions i JOIN members m ON m.id = i.member_id
      WHERE i.reply_at > ? AND i.reply_at <= ? AND i.reply <> '' AND i.member_id <> ? ORDER BY i.reply_at DESC LIMIT 50`).bind(after, at, me.id),
    db.prepare(`SELECT 'leave' kind, l.id, l.start_date date, l.updated_at at, 0 edited, m.id member_id, m.name FROM leaves l JOIN members m ON m.id = l.member_id
      WHERE l.updated_at > ? AND l.updated_at <= ? AND l.edited_by <> ? ORDER BY l.updated_at DESC LIMIT 50`).bind(after, at, me.name),
  ]);
  const items = [...r.results, ...i.results, ...l.results] as { at: string }[];
  return c.json({ at, items: items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 50) });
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
  const row = await saveReport(c.env.DB, date, memberId, kind, (await body(c)).data, c.get("me").name);
  return c.json({ report: row ? parseRow(row) : null });
});

app.delete("/admin/reports/:memberId/:date/:kind", async c => {
  const { date, kind } = c.req.param();
  await c.env.DB.prepare("DELETE FROM reports WHERE member_id = ? AND work_date = ? AND kind = ?").bind(Number(c.req.param("memberId")), date, kind).run();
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

app.post("/admin/import", async c => {
  const b = await body(c);
  const reports = Array.isArray(b.reports) ? b.reports.slice(0, 3000) : [];
  const attendance = Array.isArray(b.attendance) ? b.attendance.slice(0, 3000) : [];
  const editor = `${c.get("me").name}(엑셀)`, t = now();
  const stmts: D1PreparedStatement[] = [];
  for (const r of reports as Record<string, unknown>[]) {
    if (!isDate(r.date) || !KINDS.includes(String(r.kind))) continue;
    stmts.push(c.env.DB.prepare(`INSERT INTO reports (work_date, member_id, kind, data, submitted_at, updated_at, edited_by) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(work_date, member_id, kind) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, edited_by = excluded.edited_by`)
      // 새로 넣는 보고는 실제로 낸 시각을 모르므로 비워 둔다(늦게 낸 것으로 보지 않는다). 있던 보고는 처음 낸 시각이 그대로 남는다.
      .bind(r.date, Number(r.memberId), r.kind, JSON.stringify(r.data ?? {}), "", t, editor));
  }
  for (const a of attendance as Record<string, unknown>[]) {
    if (!isDate(a.date) || !Number.isFinite(Number(a.score))) continue;
    stmts.push(c.env.DB.prepare("INSERT INTO attendance (work_date, member_id, score, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(work_date, member_id) DO UPDATE SET score = excluded.score, updated_at = excluded.updated_at")
      .bind(a.date, Number(a.memberId), Number(a.score), t));
  }
  for (let i = 0; i < stmts.length; i += 50) await c.env.DB.batch(stmts.slice(i, i + 50));
  return c.json({ saved: stmts.length });
});

app.get("/admin/viewers", leaderOnly, async c => c.json({ views: await readViews(c.env.DB) }));

app.put("/admin/viewers", leaderOnly, async c => {
  const views = cleanViews((await body(c)).views);
  await c.env.DB.prepare("INSERT INTO app_config (key, value, updated_at) VALUES ('viewers', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
    .bind(JSON.stringify(views), now()).run();
  return c.json({ views });
});

// --- 팀장 전용 설정 ---------------------------------------------------------------------------
app.put("/admin/config", leaderOnly, async c => {
  // 일지 항목은 팀장일지 화면에서만 바꾼다. 설정 화면이 들고 있던 옛 값으로 덮지 않는다.
  const cfg = { ...mergeConfig((await body(c)).config as never), journalItems: (await readConfig(c.env.DB)).journalItems };
  await c.env.DB.prepare("INSERT INTO app_config (key, value, updated_at) VALUES ('config', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
    .bind(JSON.stringify(cfg), now()).run();
  return c.json({ config: cfg });
});

// 「관리자 보여주지 않기」는 누르는 즉시 저장한다. 다른 설정은 건드리지 않는다.
app.put("/admin/board-hidden", leaderOnly, async c => {
  const cfg = mergeConfig({ ...(await readConfig(c.env.DB)), boardHidden: (await body(c)).ids as number[] });
  await c.env.DB.prepare("INSERT INTO app_config (key, value, updated_at) VALUES ('config', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
    .bind(JSON.stringify(cfg), now()).run();
  return c.json({ config: cfg });
});

// 팀장일지 화면에서 바꾼 일지 항목(이름·색·반복·줄·순서). 다른 설정은 건드리지 않는다.
app.put("/admin/journal-items", leaderOnly, async c => {
  const items = (await body(c)).items;
  if (!Array.isArray(items)) return bad(c, "항목을 확인해 주세요");
  const cfg = mergeConfig({ ...(await readConfig(c.env.DB)), journalItems: items as never });
  await c.env.DB.prepare("INSERT INTO app_config (key, value, updated_at) VALUES ('config', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
    .bind(JSON.stringify(cfg), now()).run();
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

app.get("/admin/delegations", async c => {
  const { results } = await c.env.DB.prepare("SELECT d.*, m.name FROM delegations d JOIN members m ON m.id = d.member_id ORDER BY d.id DESC LIMIT 200").all();
  return c.json({ delegations: results, today: todayKst() });
});

app.post("/admin/delegations", leaderOnly, async c => {
  const b = await body(c);
  const memberId = Number(b.memberId), start = b.start, end = b.end || null;
  if (!memberId || !isDate(start) || (end !== null && (!isDate(end) || end < start))) return bad(c, "위임할 사람과 기간을 확인해 주세요");
  await c.env.DB.prepare("INSERT INTO delegations (member_id, start_date, end_date) VALUES (?, ?, ?)").bind(memberId, start, end).run();
  return c.json({ ok: true }, 201);
});

app.delete("/admin/delegations/:id", leaderOnly, async c => {
  await c.env.DB.prepare("UPDATE delegations SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL").bind(now(), Number(c.req.param("id"))).run();
  return c.json({ ok: true });
});

app.notFound(c => c.json({ error: "not found" }, 404));
app.onError((err, c) => {
  console.error(`[api] ${c.req.method} ${c.req.path} 500\n${describeError(err)}`);
  return c.json({ error: "잠시 뒤 다시 시도해 주세요" }, 500);
});

export default app;
