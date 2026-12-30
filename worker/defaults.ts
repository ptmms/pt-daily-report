// 쓰던 설정을 프로그램의 기본값으로. 이 기능이 든 버전을 처음 켤 때의 설정을 한 번 굳혀 두고(app_config defaults),
// scripts/defaults.mjs 가 그 PC 에 파일로 적어 둔다. 기록이 없는 새 폴더에서 새로 시작하면 그 파일의 값으로 시작한다.
// 팀원 번호는 폴더마다 다를 수 있어 이름으로 적는다. 환자, 전화번호, 문자 연결 키는 담지 않는다.
import { type Config, GRANTS, cleanIds, cleanTotals, cleanViews, menuOrder, mergeConfig, storedViews } from "../src/domain";
import { now, writeSetting } from "./lib";

type Named<T> = Record<string, T>;
export type Defaults = { v: 1; at: string; menu: unknown; config: Partial<Config>; colors: Named<unknown>; open: Named<unknown>; equip: Named<string[]>; boardHidden: string[]; views: Named<unknown>; totals: Named<unknown>; grants: Named<string[]> };
type Person = { id: number; name: string; role: string };
/** 팀장은 이름을 바꿨을 수 있어 자리로 적는다. */
const LEADER = "@leader";
const people = async (db: D1Database) => (await db.prepare("SELECT id, name, role FROM members WHERE active = 1 ORDER BY sort, id").all<Person>()).results.map(m => ({ id: m.id, key: m.role === "leader" ? LEADER : m.name }));
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** 지금 설정을 기본값으로 한 번 굳힌다. 보고가 하나도 없는 곳(새로 만든 폴더)의 값은 굳히지 않는다. */
export async function keepDefaults(db: D1Database) {
  const ready = await db.prepare("SELECT 1 ok FROM reports WHERE NOT EXISTS (SELECT 1 FROM app_config WHERE key = 'defaults') LIMIT 1").first();
  if (!ready) return;
  const [{ results }, team, lead] = await Promise.all([
    db.prepare(`SELECT key, value FROM app_config WHERE key IN ('config', 'viewers', 'leave_totals', 'menu_default', ${GRANTS.map(() => "?").join(", ")})`).bind(...GRANTS.map(g => g.key)).all<{ key: string; value: string }>(),
    people(db),
    db.prepare("SELECT p.value FROM members m JOIN member_prefs p ON p.member_id = m.id WHERE m.role = 'leader' AND m.active = 1 ORDER BY m.sort, m.id LIMIT 1").first<{ value: string }>(),
  ]);
  const parse = (s: string | undefined) => { try { return s ? JSON.parse(s) : null; } catch { return null; } }, get = (k: string) => parse(results.find(r => r.key === k)?.value);
  const name = new Map(team.map(m => [String(m.id), m.key])), names = (ids: number[]) => ids.flatMap(id => name.get(String(id)) ?? []);
  const named = (v: object) => Object.fromEntries(Object.entries(v).flatMap(([id, x]) => (name.has(id) ? [[name.get(id)!, x]] : [])));
  const { personColors, openRows, boardHidden, fillWho: _, ...config } = mergeConfig(get("config"));
  const menu = Array.isArray(parse(lead?.value)?.menu) ? menuOrder(parse(lead?.value).menu) : get("menu_default");
  const d: Defaults = {
    v: 1, at: now(), menu, config, colors: named(personColors), open: named(openRows), equip: Object.fromEntries(config.equipment.map(e => [e.id, names(e.users)])), boardHidden: names(boardHidden),
    views: named(storedViews(get("viewers"))), totals: named(cleanTotals(get("leave_totals"))), grants: Object.fromEntries(GRANTS.map(g => [g.key, names(cleanIds(get(g.key)))])),
  };
  await writeSetting(db, "menu_default", menu);
  await writeSetting(db, "defaults", d);
}

/** 기본값에 다시 굳힌 것의 표시: 장비사용·수가·평가 점수·점심시간, 토요일 환자 부족 알림 */
const AGAIN = "defaults_scores", AGAIN_SAT = "defaults_sat";
/**
 * 민상의 요청(2026-12-28): 장비사용, 치료항목 수가, 항목별 평가 점수, 점심시간, 그 뒤에 토요일 환자 부족 알림은 그 버전을 처음 켤 때의 값을 기본값으로 한 번 더 굳힌다.
 * 나머지 기본값은 처음 굳힌 그대로 둔다. at 이 새로워져 scripts/defaults.mjs 가 파일도 고친다.
 */
export async function renewDefaults(db: D1Database) {
  const [{ results }, team] = await Promise.all([db.prepare("SELECT key, value FROM app_config WHERE key IN ('config', 'defaults', ?, ?)").bind(AGAIN, AGAIN_SAT).all<{ key: string; value: string }>(), people(db)]);
  const of = (k: string) => results.find(r => r.key === k)?.value, was = of("defaults"), raw = of("config");
  const scores = !of(AGAIN), sat = !of(AGAIN_SAT);
  if (!was || !raw || (!scores && !sat)) return;
  let d: Defaults, c: Config;
  try { d = JSON.parse(was); c = mergeConfig(JSON.parse(raw)); } catch { return; /* 읽지 못하는 값은 덮지 않는다 */ }
  const name = new Map(team.map(m => [m.id, m.key]));
  const next: Defaults = {
    ...d, at: now(), config: {
      ...d.config, ...(scores && { equipment: c.equipment, fees: c.fees, feesAt: c.feesAt, rxGroups: c.rxGroups, weights: c.weights, lunch: c.lunch, roomFill: c.roomFill }), ...(sat && { satAlert: c.satAlert }),
    },
    equip: !scores ? d.equip : Object.fromEntries(c.equipment.map(e => [e.id, e.users.flatMap(id => name.get(id) ?? [])])),
  };
  await writeSetting(db, "defaults", next);
  if (scores) await writeSetting(db, AGAIN, 1);
  if (sat) await writeSetting(db, AGAIN_SAT, 1);
}

export async function readDefaults(db: D1Database): Promise<Defaults | null> {
  const r = await db.prepare("SELECT value FROM app_config WHERE key = 'defaults'").first<{ value: string }>();
  try { return r ? JSON.parse(r.value) : null; } catch { return null; }
}

/** 새로 만든 곳에만 기본값을 넣는다. 보고나 휴가, 개인 설정이 하나라도 있거나 이미 넣었으면 아무것도 바꾸지 않는다. */
export async function applyDefaults(db: D1Database, raw: unknown): Promise<boolean> {
  const d = obj(raw);
  if (d.v !== 1 || !d.config || typeof d.at !== "string") return false;
  const used = await db.prepare("SELECT (EXISTS (SELECT 1 FROM reports) OR EXISTS (SELECT 1 FROM leaves) OR EXISTS (SELECT 1 FROM member_prefs) OR EXISTS (SELECT 1 FROM app_config WHERE key = 'defaults')) n").first<{ n: number }>();
  if (used?.n) return false;
  const id = new Map((await people(db)).map(m => [m.key, m.id])), ids = (v: unknown) => (Array.isArray(v) ? v : []).flatMap(k => id.get(String(k)) ?? []);
  const byId = (v: unknown) => Object.fromEntries(Object.entries(obj(v)).flatMap(([k, x]) => (id.has(k) ? [[String(id.get(k)), x]] : [])));
  const base = mergeConfig(obj(d.config) as Partial<Config>), equip = obj(d.equip);
  const config = mergeConfig({ ...base, equipment: base.equipment.map(e => ({ ...e, users: ids(equip[e.id]) })), personColors: byId(d.colors) as Config["personColors"], openRows: byId(d.open) as Config["openRows"], boardHidden: ids(d.boardHidden) });
  const grants = obj(d.grants), t = now(), put = (key: string, value: unknown) =>
    db.prepare("INSERT INTO app_config (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").bind(key, JSON.stringify(value), t);
  await db.batch([
    put("config", config), put("menu_default", Array.isArray(d.menu) ? menuOrder(d.menu) : null), put("viewers", { v: 4, views: cleanViews(byId(d.views)) }), put("leave_totals", cleanTotals(byId(d.totals))),
    ...GRANTS.map(g => put(g.key, ids(grants[g.key]))), put("defaults", d),
  ]);
  return true;
}
