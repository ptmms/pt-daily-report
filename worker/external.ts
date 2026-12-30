// 통계의 「외부데이터」. 올리기·지우기·총평에 반영은 팀장과 위임 관리자, 보기는 통계나 분석을 볼 수 있는 사람만 한다.
import { Hono, type Context } from "hono";
import { EXT_MAX, cleanTable } from "../src/lib/ext";
import { type Env, bad, clean, now } from "./lib";

const GONE = "이미 지워진 자료예요. 새로고침해 주세요";
const idOf = (c: Context) => Number(c.req.param("id"));

export function externalRoutes() {
  const app = new Hono<Env>();
  app.use("*", async (c, next) => {
    if (c.req.method === "GET") return c.get("views").some(v => v === "stats" || v === "analysis") ? next() : bad(c, "통계 보기 권한이 없어요", 403);
    return c.get("admin") ? next() : bad(c, "외부데이터는 팀장과 위임 관리자만 바꿀 수 있어요", 403);
  });
  // ?applied=1 은 총평에 반영하기로 한 것만(분석 화면)
  app.get("/", async c => {
    const { results } = await c.env.DB.prepare(`SELECT id, name, data, applied, created_by, created_at FROM ext_data ${c.req.query("applied") ? "WHERE applied = 1" : ""} ORDER BY id`).all<{ data: string }>();
    return c.json({ items: results.flatMap(({ data, ...r }) => { try { return [{ ...r, table: JSON.parse(data) as unknown }]; } catch { return []; } }) });
  });
  app.post("/", async c => {
    const b = (await c.req.json().catch(() => ({}))) as { items?: unknown }, list = (Array.isArray(b.items) ? b.items : []) as Record<string, unknown>[], db = c.env.DB, t = now();
    if (!list.length) return bad(c, "올릴 자료가 없어요");
    const have = (await db.prepare("SELECT COUNT(*) n FROM ext_data").first<{ n: number }>())?.n ?? 0;
    if (have + list.length > EXT_MAX.items) return bad(c, `외부데이터는 ${EXT_MAX.items}개까지 둘 수 있어요. 쓰지 않는 자료를 지운 뒤 올려 주세요`);
    const rows = list.map(x => ({ name: clean(x?.name, 120), table: cleanTable(x?.table) }));
    if (rows.some(r => !r.name || !r.table)) return bad(c, "표를 읽지 못한 자료가 있어요. 이름 칸과 숫자 칸이 있는지 확인해 주세요");
    await db.batch(rows.map(r => db.prepare("INSERT INTO ext_data (name, data, applied, created_by, created_at) VALUES (?, ?, NULL, ?, ?)").bind(r.name, JSON.stringify(r.table), c.get("me").name, t)));
    return c.json({ saved: rows.length }, 201);
  });
  /** 여러 자료를 한 번에 총평에 반영하거나 뺀다. */
  app.put("/applied", async c => {
    const b = (await c.req.json().catch(() => ({}))) as { ids?: unknown; on?: unknown }, ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).filter(Number.isInteger) as number[])].slice(0, EXT_MAX.items);
    if (!ids.length || typeof b.on !== "boolean") return bad(c, "자료를 골라 주세요");
    await c.env.DB.batch(ids.map(id => c.env.DB.prepare("UPDATE ext_data SET applied = ? WHERE id = ?").bind(b.on ? 1 : 0, id)));
    return c.json({ ok: true });
  });
  /** 이름 줄·이름 칸을 다시 골랐을 때 */
  app.put("/:id", async c => {
    const table = cleanTable(((await c.req.json().catch(() => ({}))) as { table?: unknown }).table);
    if (!table) return bad(c, "그렇게 고르면 숫자가 있는 칸이 없어요");
    const r = await c.env.DB.prepare("UPDATE ext_data SET data = ? WHERE id = ?").bind(JSON.stringify(table), idOf(c)).run();
    return r.meta.changes ? c.json({ ok: true }) : bad(c, GONE, 404);
  });
  app.delete("/:id", async c => {
    const r = await c.env.DB.prepare("DELETE FROM ext_data WHERE id = ?").bind(idOf(c)).run();
    return r.meta.changes ? c.json({ ok: true }) : bad(c, GONE, 404);
  });
  return app;
}
