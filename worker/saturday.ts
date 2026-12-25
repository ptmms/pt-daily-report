// 토요근무표: 휴가 달력에 보이는 토요일 근무자. 만들기는 팀장, 추가·삭제·이동은 팀장과 설정에서 권한을 받은 팀원.
import { Hono, type Context, type MiddlewareHandler } from "hono";
import { type Leave, type Member, addDays, addMonths, isSaturday } from "../src/domain";
import { holidayOf } from "../src/holidays";
import { type Duty, LEADER_MAX, cleanSaturday, planSaturdays, saturdaysOf } from "../src/saturday";
import { type Env, bad, clean, isDate, now, realDate, writeSetting } from "./lib";

const SETTING = "saturday";
const monthOk = (v: string) => /^20\d\d-(0[1-9]|1[0-2])$/.test(v);

export function saturdayRoutes({ leaderOnly, editors }: { leaderOnly: MiddlewareHandler<Env>; editors: (db: D1Database) => Promise<number[]> }) {
  const app = new Hono<Env>();
  app.use("*", async (c, next) => (c.get("views").includes("leave") ? next() : bad(c, "휴가 보기 권한이 없어요", 403)));
  const canEdit = async (c: Context<Env>) => c.get("leader") || (await editors(c.env.DB)).includes(c.get("me").id);
  const editor: MiddlewareHandler<Env> = async (c, next) => ((await canEdit(c)) ? next() : bad(c, "토요근무표를 고칠 권한이 없어요", 403));
  const body = async (c: Context) => (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  async function readSetting(db: D1Database) {
    const r = await db.prepare("SELECT value FROM app_config WHERE key = ?").bind(SETTING).first<{ value: string }>();
    try { return cleanSaturday(r && JSON.parse(r.value)); } catch { return cleanSaturday(null); }
  }

  // 달력에 그릴 근무자와 그해 횟수. 횟수는 팀장에게는 모두의 것, 팀원에게는 자기 것만 보낸다.
  app.get("/", async c => {
    const from = c.req.query("from"), to = c.req.query("to"), year = c.req.query("year") ?? "", db = c.env.DB, leader = c.get("leader"), me = c.get("me").id;
    if (!isDate(from) || !isDate(to) || !/^20\d\d$/.test(year)) return bad(c, "기간을 골라 주세요");
    const [d, n] = await db.batch([
      db.prepare("SELECT s.id, s.day, s.member_id, m.name, m.part FROM saturday_duty s JOIN members m ON m.id = s.member_id WHERE m.active = 1 AND s.day BETWEEN ? AND ? ORDER BY s.day, m.sort, m.id").bind(from, to),
      db.prepare(`SELECT member_id, COUNT(*) n FROM saturday_duty WHERE day BETWEEN ? AND ? ${leader ? "" : "AND member_id = ?"} GROUP BY member_id`).bind(`${year}-01-01`, `${year}-12-31`, ...(leader ? [] : [me])),
    ]);
    return c.json({ duties: d.results, counts: Object.fromEntries((n.results as { member_id: number; n: number }[]).map(x => [x.member_id, x.n])), canEdit: await canEdit(c), setting: leader ? await readSetting(db) : null });
  });

  // 「토요근무표 작성하기」: 그달(until 이 year 면 12월까지, all 이면 1월부터 12월까지)의 근무를 모두 지우고 공평하게 다시 채운다. 인원이 둘 다 0이면 지우기만 한다.
  app.post("/plan", leaderOnly, async c => {
    const b = await body(c), month = clean(b.month, 7), db = c.env.DB, setting = cleanSaturday(b);
    if (!monthOk(month)) return bad(c, "달을 골라 주세요");
    const empty = !setting.phys && !setting.ot, from = b.until === "all" ? `${month.slice(0, 4)}-01-01` : `${month}-01`, to = b.until === "year" || b.until === "all" ? `${month.slice(0, 4)}-12-31` : addDays(addMonths(from, 1), -1), year = month.slice(0, 4);
    if (empty) {
      const r = await db.prepare("DELETE FROM saturday_duty WHERE day BETWEEN ? AND ?").bind(from, to).run();
      return c.json({ days: 0, count: 0, removed: r.meta.changes, short: [], setting: await readSetting(db) });
    }
    const [m, d, l] = await db.batch([
      db.prepare("SELECT id, name, part, role, created_at FROM members WHERE active = 1 ORDER BY sort, id"),
      db.prepare("SELECT s.id, s.day, s.member_id FROM saturday_duty s JOIN members m ON m.id = s.member_id WHERE m.active = 1 AND s.day BETWEEN ? AND ?").bind(`${year}-01-01`, `${year}-12-31`),
      db.prepare("SELECT member_id, start_date, end_date FROM leaves WHERE start_date <= ? AND end_date >= ?").bind(addDays(to, 7), addDays(from, -7)),
    ]);
    const old = d.results as Duty[], days = saturdaysOf(from, to).filter(x => setting.holiday || !holidayOf(x));
    const plan = planSaturdays({ days, duties: old.filter(x => x.day < from || x.day > to), members: m.results as unknown as Member[], leaves: l.results as unknown as Leave[], setting });
    const t = now(), by = c.get("me").name;
    await writeSetting(db, SETTING, setting);
    await db.batch([
      db.prepare("DELETE FROM saturday_duty WHERE day BETWEEN ? AND ?").bind(from, to),
      ...plan.list.map(x => db.prepare("INSERT OR IGNORE INTO saturday_duty (day, member_id, edited_by, updated_at) VALUES (?, ?, ?, ?)").bind(x.day, x.member_id, by, t)),
    ]);
    return c.json({ days: days.length, count: plan.list.length, short: plan.short, setting });
  });

  /** 넣기와 옮기기. id 를 주면 그 근무를 다른 토요일이나 다른 사람으로 바꾼다. */
  app.post("/", editor, async c => {
    const b = await body(c), db = c.env.DB, day = b.day, memberId = Number(b.memberId), id = b.id === undefined ? 0 : Number(b.id);
    if (!realDate(day) || !isSaturday(day)) return bad(c, "토요근무는 토요일에만 넣을 수 있어요");
    const m = await db.prepare("SELECT name, role FROM members WHERE id = ? AND active = 1").bind(memberId).first<{ name: string; role: string }>();
    if (!m) return bad(c, "없는 팀원이에요", 404);
    if (b.id !== undefined && !(await db.prepare("SELECT id FROM saturday_duty WHERE id = ?").bind(id).first())) return bad(c, "이미 지워졌거나 바뀐 근무예요. 새로고침해 주세요", 404);
    const { results } = await db.prepare("SELECT day FROM saturday_duty WHERE member_id = ? AND id <> ? AND substr(day, 1, 7) = ?").bind(memberId, id, day.slice(0, 7)).all<{ day: string }>();
    if (results.some(x => x.day === day)) return bad(c, `${m.name}님은 그날 이미 근무예요`, 409);
    if (m.role === "leader" && results.length >= LEADER_MAX) return bad(c, `팀장은 한 달에 ${LEADER_MAX}번까지만 근무해요`, 409);
    if (id) await db.prepare("UPDATE saturday_duty SET day = ?, member_id = ?, edited_by = ?, updated_at = ? WHERE id = ?").bind(day, memberId, c.get("me").name, now(), id).run();
    else await db.prepare("INSERT OR IGNORE INTO saturday_duty (day, member_id, edited_by, updated_at) VALUES (?, ?, ?, ?)").bind(day, memberId, c.get("me").name, now()).run();
    return c.json({ ok: true }, 201);
  });
  app.delete("/:id", editor, async c => {
    await c.env.DB.prepare("DELETE FROM saturday_duty WHERE id = ?").bind(Number(c.req.param("id"))).run();
    return c.json({ ok: true });
  });
  return app;
}
