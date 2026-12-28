// 직무관리(주업무·보조업무)와 오늘할일. 쓰기는 모두 본인 것만이고, 팀장은 직무관리만 모두의 것을 본다. 오늘할일은 누구에게도 남의 것을 보내지 않는다.
import { Hono, type Context } from "hono";
import { addDays, todayKst } from "../src/domain";
import { type Todo, type TodoRepeat, SPAN_MAX, spanEnd, spanRule, todoOn, validRule } from "../src/todo";
import { type Env, bad, clean, isDate, now, realDate } from "./lib";

const body = async (c: Context) => (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
const idOf = (c: Context) => Number(c.req.param("id"));

export function jobRoutes() {
  const app = new Hono<Env>();
  app.get("/", async c => {
    const all = c.get("leader");
    const { results } = await c.env.DB.prepare(`SELECT j.id, j.member_id, j.kind, j.text FROM job_duties j JOIN members m ON m.id = j.member_id WHERE m.active = 1 ${all ? "" : "AND j.member_id = ?"} ORDER BY j.id`).bind(...(all ? [] : [c.get("me").id])).all();
    return c.json({ jobs: results });
  });
  app.post("/", async c => {
    const b = await body(c), text = clean(b.text, 1000);
    if (b.kind !== "main" && b.kind !== "sub") return bad(c, "주업무인지 보조업무인지 골라 주세요");
    if (!text) return bad(c, "내용을 적어 주세요");
    await c.env.DB.prepare("INSERT INTO job_duties (member_id, kind, text, updated_at) VALUES (?, ?, ?, ?)").bind(c.get("me").id, b.kind, text, now()).run();
    return c.json({ ok: true }, 201);
  });
  /** 엑셀에서 고친 줄(id 있음)과 새 줄. 고치는 것도 본인 것만 바뀐다. */
  app.post("/import", async c => {
    const b = await body(c), list = (Array.isArray(b.jobs) ? b.jobs : []) as Record<string, unknown>[], db = c.env.DB, me = c.get("me").id, t = now();
    if (!list.length || list.length > 500) return bad(c, list.length ? "한 번에 500건까지만 넣을 수 있어요" : "반영할 내용이 없어요");
    const rows = list.map(x => ({ id: x.id === undefined ? 0 : Number(x.id), kind: x.kind, text: clean(x.text, 1000) }));
    if (rows.some(x => (x.kind !== "main" && x.kind !== "sub") || !x.text || !Number.isInteger(x.id))) return bad(c, "구분과 내용을 확인해 주세요");
    await db.batch(rows.map(x => x.id ? db.prepare("UPDATE job_duties SET kind = ?, text = ?, updated_at = ? WHERE id = ? AND member_id = ?").bind(x.kind, x.text, t, x.id, me)
      : db.prepare("INSERT INTO job_duties (member_id, kind, text, updated_at) VALUES (?, ?, ?, ?)").bind(me, x.kind, x.text, t)));
    return c.json({ saved: rows.length }, 201);
  });
  app.put("/:id", async c => {
    const text = clean((await body(c)).text, 1000);
    if (!text) return bad(c, "내용을 적어 주세요");
    const r = await c.env.DB.prepare("UPDATE job_duties SET text = ?, updated_at = ? WHERE id = ? AND member_id = ?").bind(text, now(), idOf(c), c.get("me").id).run();
    return r.meta.changes ? c.json({ ok: true }) : bad(c, "내 업무만 고칠 수 있어요. 이미 지워졌으면 새로고침해 주세요", 404);
  });
  app.delete("/:id", async c => {
    const r = await c.env.DB.prepare("DELETE FROM job_duties WHERE id = ? AND member_id = ?").bind(idOf(c), c.get("me").id).run();
    return r.meta.changes ? c.json({ ok: true }) : bad(c, "내 업무만 지울 수 있어요. 이미 지워졌으면 새로고침해 주세요", 404);
  });
  return app;
}

export function todoRoutes() {
  const app = new Hono<Env>();
  /** 본인의 할 일만 찾는다. */
  const own = (c: Context<Env>) => c.env.DB.prepare("SELECT id, text, day, repeat, rule FROM todos WHERE id = ? AND member_id = ?").bind(idOf(c), c.get("me").id).first<Omit<Todo, "state">>();
  const GONE = "이미 지워진 할 일이에요. 새로고침해 주세요";

  // 그날 할 일. 오늘을 볼 때는 지난 날에 하지 못한 일(반복 아닌 것)도 late 로 보낸다.
  app.get("/", async c => {
    const date = c.req.query("date"), me = c.get("me").id, db = c.env.DB;
    if (!isDate(date)) return bad(c, "날짜를 골라 주세요");
    const [t, l] = await db.batch<Omit<Todo, "state"> & { state: string | null }>([
      db.prepare(`SELECT t.id, t.text, t.day, t.repeat, t.rule, s.state FROM todos t LEFT JOIN todo_state s ON s.todo_id = t.id AND s.day = ?1
        WHERE t.member_id = ?2 AND (t.day = ?1 OR (t.repeat <> '' AND t.day < ?1 AND (t.repeat <> 'span' OR t.rule >= ?3))) ORDER BY t.id`).bind(date, me, spanRule(date)),
      db.prepare(`SELECT t.id, t.text, t.day, t.repeat, t.rule, NULL state FROM todos t WHERE t.member_id = ?2 AND t.repeat = '' AND t.day < ?1
        AND NOT EXISTS (SELECT 1 FROM todo_state s WHERE s.todo_id = t.id AND s.day = t.day) ORDER BY t.day, t.id LIMIT 100`).bind(date, me),
    ]);
    return c.json({ todos: t.results.filter(x => x.state !== "moved" && todoOn(x, date)), late: date === todayKst() ? l.results : [] });
  });
  /** rules: 요일을 여러 개 고르면 요일마다 한 건씩 넣는다. */
  app.post("/", async c => {
    const b = await body(c), text = clean(b.text, 300), day = b.day, repeat = (b.repeat || "") as TodoRepeat, db = c.env.DB;
    const rules = repeat ? [...new Set((Array.isArray(b.rules) ? b.rules : []).map(Number))] : [0];
    if (!text) return bad(c, "할 일을 적어 주세요");
    if (!realDate(day)) return bad(c, "날짜를 골라 주세요");
    if (!["", "day", "span", "week", "month", "monthw"].includes(repeat) || !rules.length || rules.length > 7 || !rules.every(r => validRule(repeat, r))) return bad(c, "반복할 날을 골라 주세요");
    if (repeat === "span" && (rules.length > 1 || !realDate(spanEnd(rules[0])) || spanEnd(rules[0]) < day || spanEnd(rules[0]) > addDays(day, SPAN_MAX))) return bad(c, "기간은 시작일부터 1년 안으로 골라 주세요");
    await db.batch(rules.map(r => db.prepare("INSERT INTO todos (member_id, text, day, repeat, rule, updated_at) VALUES (?, ?, ?, ?, ?, ?)").bind(c.get("me").id, text, day, repeat, r, now())));
    return c.json({ ok: true }, 201);
  });
  app.put("/:id", async c => {
    const text = clean((await body(c)).text, 300);
    if (!text) return bad(c, "할 일을 적어 주세요");
    const r = await c.env.DB.prepare("UPDATE todos SET text = ?, updated_at = ? WHERE id = ? AND member_id = ?").bind(text, now(), idOf(c), c.get("me").id).run();
    return r.meta.changes ? c.json({ ok: true }) : bad(c, GONE, 404);
  });
  app.put("/:id/state", async c => {
    const b = await body(c), t = await own(c), db = c.env.DB;
    if (!t) return bad(c, GONE, 404);
    if (!realDate(b.day) || !todoOn(t, b.day)) return bad(c, "날짜를 확인해 주세요");
    if (b.done) await db.prepare("INSERT OR REPLACE INTO todo_state (todo_id, day, state) VALUES (?, ?, 'done')").bind(t.id, b.day).run();
    else await db.prepare("DELETE FROM todo_state WHERE todo_id = ? AND day = ? AND state = 'done'").bind(t.id, b.day).run();
    return c.json({ ok: true });
  });
  /** 다른 날로 넘기기. 반복하는 일은 그날 것만 넘기고(다른 날의 반복은 그대로), 넘긴 날에는 한 번짜리로 들어간다. */
  app.post("/:id/move", async c => {
    const b = await body(c), t = await own(c), db = c.env.DB, { from, to } = b;
    if (!t) return bad(c, GONE, 404);
    if (!realDate(from) || !realDate(to) || to <= from || to > addDays(todayKst(), 366) || !todoOn(t, from)) return bad(c, "날짜를 확인해 주세요");
    if (t.repeat === "day") return bad(c, "매일 반복하는 일은 다음 날에도 나와서 넘기지 않아도 돼요");
    if (t.repeat === "span" && spanRule(from) < t.rule) return bad(c, "기간 안에서는 다음 날에도 나와서 넘기지 않아도 돼요");
    if (!t.repeat) await db.batch([db.prepare("DELETE FROM todo_state WHERE todo_id = ?").bind(t.id), db.prepare("UPDATE todos SET day = ?, updated_at = ? WHERE id = ?").bind(to, now(), t.id)]);
    else {
      // 두 번 눌러도 한 번만 넘어가게, 표시가 새로 들어갔을 때만 다음 날에 넣는다.
      const [, r] = await db.batch([
        db.prepare("INSERT INTO todos (member_id, text, day, repeat, rule, updated_at) SELECT ?, ?, ?, '', 0, ? WHERE NOT EXISTS (SELECT 1 FROM todo_state WHERE todo_id = ? AND day = ?)").bind(c.get("me").id, t.text, to, now(), t.id, from),
        db.prepare("INSERT OR IGNORE INTO todo_state (todo_id, day, state) VALUES (?, ?, 'moved')").bind(t.id, from),
      ]);
      if (!r.meta.changes) return bad(c, "이미 했거나 넘긴 일이에요", 409);
    }
    return c.json({ ok: true });
  });
  app.delete("/:id", async c => {
    const t = await own(c), db = c.env.DB;
    if (t) await db.batch([db.prepare("DELETE FROM todo_state WHERE todo_id = ?").bind(t.id), db.prepare("DELETE FROM todos WHERE id = ?").bind(t.id)]);
    return c.json({ ok: true });
  });
  return app;
}
