// 대체휴가: 본인은 자기 것만 보고, 팀장과 설정에서 「대체휴가 입력하기」를 받은 사람은 모두의 것을 보고 넣고 고치고 지운다.
import { Hono, type Context, type MiddlewareHandler } from "hono";
import { COMP_MAX, type CompSum } from "../src/comp";
import { type Env, bad, clean, isDate, now, realDate } from "./lib";

export function compRoutes({ editors }: { editors: (db: D1Database) => Promise<number[]> }) {
  const app = new Hono<Env>();
  app.use("*", async (c, next) => (c.get("views").includes("leave") ? next() : bad(c, "휴가 보기 권한이 없어요", 403)));
  const canEdit = async (c: Context<Env>) => c.get("leader") || (await editors(c.env.DB)).includes(c.get("me").id);
  const editor: MiddlewareHandler<Env> = async (c, next) => ((await canEdit(c)) ? next() : bad(c, "대체휴가를 입력할 권한이 없어요", 403));

  app.get("/", async c => {
    const from = c.req.query("from"), to = c.req.query("to"), db = c.env.DB;
    if (!isDate(from) || !isDate(to)) return bad(c, "기간을 골라 주세요");
    const all = await canEdit(c), mine = all ? "" : "AND t.member_id = ?", me = all ? [] : [c.get("me").id];
    const [e, s] = await db.batch([
      db.prepare(`SELECT t.id, t.member_id, t.day, t.kind, t.minutes, t.reason, m.name, m.part FROM comp_time t JOIN members m ON m.id = t.member_id
        WHERE m.active = 1 AND t.day BETWEEN ? AND ? ${mine} ORDER BY t.day, t.id`).bind(from, to, ...me),
      db.prepare(`SELECT t.member_id, SUM(CASE t.kind WHEN 'earn' THEN t.minutes ELSE 0 END) earn, SUM(CASE t.kind WHEN 'use' THEN t.minutes ELSE 0 END) used FROM comp_time t WHERE 1 = 1 ${mine} GROUP BY t.member_id`).bind(...me),
    ]);
    const sums: Record<string, CompSum> = Object.fromEntries((s.results as { member_id: number; earn: number; used: number }[]).map(x => [x.member_id, { earn: x.earn, use: x.used }]));
    return c.json({ entries: e.results, sums, canEdit: all });
  });

  /** 넣기와 고치기(id 를 주면). */
  app.post("/", editor, async c => {
    const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>, db = c.env.DB;
    const memberId = Number(b.memberId), minutes = Number(b.minutes), reason = clean(b.reason, 200), day = b.day, kind = b.kind;
    if (!realDate(day)) return bad(c, "날짜를 골라 주세요");
    if (kind !== "earn" && kind !== "use") return bad(c, "발생인지 소요인지 골라 주세요");
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > COMP_MAX) return bad(c, "시간을 확인해 주세요");
    if (!reason) return bad(c, "사유를 적어 주세요");
    if (!(await db.prepare("SELECT id FROM members WHERE id = ? AND active = 1").bind(memberId).first())) return bad(c, "없는 팀원이에요", 404);
    const v = [memberId, day, kind, minutes, reason, c.get("me").name, now()];
    if (b.id === undefined) await db.prepare("INSERT INTO comp_time (member_id, day, kind, minutes, reason, edited_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(...v).run();
    else {
      const r = await db.prepare("UPDATE comp_time SET member_id = ?, day = ?, kind = ?, minutes = ?, reason = ?, edited_by = ?, updated_at = ? WHERE id = ?").bind(...v, Number(b.id)).run();
      if (!r.meta.changes) return bad(c, "이미 지워진 대체휴가예요. 새로고침해 주세요", 404);
    }
    return c.json({ ok: true }, 201);
  });
  app.delete("/:id", editor, async c => {
    await c.env.DB.prepare("DELETE FROM comp_time WHERE id = ?").bind(Number(c.req.param("id"))).run();
    return c.json({ ok: true });
  });
  return app;
}
