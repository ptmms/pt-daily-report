// 부도율관리: 명단, 주시 기준, 전화번호, 엑셀로 넣은 기록, 문자(직접·자동).
import { Hono, type Context, type MiddlewareHandler } from "hono";
import { type Config, addDays, cleanIds, nameKey, todayKst } from "../src/domain";
import { type Booked, AUTO_HOURS, LIMIT_DEFAULT, type Kakao, type Limit, type NoShow, type NoShowPatient, SMS_MAX, type WatchCount, addCounts, rateOf, watchRange, byPatient, cleanAuto, cleanLimit, cleanWatch, collect, fillKakao, fillText, kakaoUnknown, kakaoVars, mobile, senderNumber } from "../src/noshow";
import { bad, clean, type Env, isDate, now, rateLimited, realDate, writeSetting } from "./lib";
import { type SmsKeys, type SmsMessage, SmsUnsure, sendSms } from "./sms";

type Setting = { limit: Limit; sms: Partial<SmsKeys> & { auto?: unknown; from?: string; /** 자동 문자를 마지막으로 바꾼 사람 */ by?: string; kakao?: Partial<Kakao> } };

async function readSetting(db: D1Database): Promise<Setting> {
  const { results } = await db.prepare("SELECT key, value FROM app_config WHERE key IN ('noshow_limit', 'sms')").all<{ key: string; value: string }>();
  const get = (k: string) => { try { return JSON.parse(results.find(r => r.key === k)?.value ?? "null"); } catch { return null; } };
  return { limit: cleanLimit(get("noshow_limit")) ?? LIMIT_DEFAULT, sms: get("sms") ?? {} };
}
const keysOf = (s: Setting["sms"]): SmsKeys | null => (s.apiKey && s.apiSecret && s.sender ? { apiKey: s.apiKey, apiSecret: s.apiSecret, sender: s.sender } : null);
const kakaoOf = (s: Setting["sms"]): Kakao | null => { const k = s.kakao; return keysOf(s) && k?.pfId && k.templateId && k.text ? { pfId: k.pfId, templateId: k.templateId, text: k.text } : null; };
/** 화면에 보내도 되는 것만. 연결 정보는 팀장에게만 보내고, Secret 은 팀장에게도 있는지만 알린다. */
const shownSms = (s: Setting["sms"], leader: boolean) => ({
  ready: !!keysOf(s), kakaoReady: !!kakaoOf(s), auto: cleanAuto(s.auto), from: s.from ?? "", by: s.by ?? "",
  link: leader ? { apiKey: s.apiKey ?? "", hasSecret: !!s.apiSecret, sender: s.sender ?? "", pfId: s.kakao?.pfId ?? "", templateId: s.kakao?.templateId ?? "", text: s.kakao?.text ?? "" } : null,
});

/** 기간 안의 부도 기록(보고 + 엑셀)과 예약 횟수, 환자마다 적어 둔 것. 앞날의 보고는 보지 않는다. */
async function readNoShows(db: D1Database, cfg: Config, from: string, to: string) {
  const [r, m, x, p] = await db.batch([
    db.prepare("SELECT work_date, member_id, kind, data FROM reports WHERE work_date BETWEEN ? AND ?").bind(from, to),
    db.prepare("SELECT id, name, part, role FROM members"),
    db.prepare("SELECT id, day date, name, type, times, part, staff, reason FROM noshow_records WHERE day BETWEEN ? AND ? ORDER BY day").bind(from, to),
    db.prepare("SELECT name, phone, watch FROM noshow_patients"),
  ]);
  // 설정에서 부도율관리의 「팀장 보여주기」를 껐으면 팀장의 환자는 세지 않는다. 자동 문자도 화면에 보이는 횟수를 따른다.
  const out = cfg.leaderOn.noshow ? [] : (m.results as { id: number; name: string; role: string }[]).filter(y => y.role === "leader");
  const { list, booked } = collect((r.results as { work_date: string; member_id: number; kind: string; data: string }[]).filter(y => !out.some(o => o.id === y.member_id)).map(y => ({ ...y, data: JSON.parse(y.data) })), m.results as never, cfg);
  return { list: [...list, ...(x.results as NoShow[]).filter(y => !out.some(o => o.name === y.staff)).map(y => ({ ...y, listed: false }))], booked, patients: p.results as NoShowPatient[] };
}

/** 주시환자 기준의 기간 동안 센 것. 이미 읽은 기간과 같으면 그것을 쓰고, 길면 한 해씩 읽어 더한다. */
async function readWatch(db: D1Database, cfg: Config, limit: Limit, seen: { from: string; to: string; list: NoShow[]; booked: Booked }, viewTo: string, today: string) {
  const [from, last] = watchRange(limit, viewTo, today), to = last > today ? today : last, sum = new Map<string, WatchCount>();
  if (from === seen.from && to === seen.to) addCounts(sum, seen);
  else if (from <= to) {
    const first = await db.prepare("SELECT MIN(d) d FROM (SELECT MIN(work_date) d FROM reports UNION ALL SELECT MIN(day) FROM noshow_records)").first<{ d: string | null }>();
    for (let a = first?.d && first.d > from ? first.d : from; first?.d && a <= to;) {
      const end = `${a.slice(0, 4)}-12-31`, b = end < to ? end : to;
      addCounts(sum, await readNoShows(db, cfg, a, b));
      a = addDays(b, 1);
    }
  }
  const by: Record<string, WatchCount> = {};
  for (const x of seen.list) { const k = nameKey(x.name), v = sum.get(k); if (v && !by[k]) by[k] = { ...v, rate: rateOf(v.count, v.booked) }; }
  return { from, to: last, by };
}

const patientRow = (db: D1Database, name: string, phone: string, watch: string, by: string) =>
  db.prepare(`INSERT INTO noshow_patients (key, name, phone, watch, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET phone = excluded.phone, watch = excluded.watch, updated_by = excluded.updated_by, updated_at = excluded.updated_at`).bind(nameKey(name), name, phone, watch, by, now());

type Target = { key: string; name: string; phone: string; text: string; dedupe?: string; kakao?: SmsMessage["kakao"] };
/** 먼저 「보내는 중」으로 적고 보낸 뒤 결과를 적는다. 도중에 꺼져도 자동 문자가 두 번 나가지 않는다. */
async function deliver(db: D1Database, keys: SmsKeys, list: Target[], kind: "manual" | "auto" | "kakao", by: string, host?: string) {
  const at = now(), ids: { id: number; t: Target }[] = [];
  const put = await db.batch<{ id: number }>(list.map(t => db.prepare("INSERT OR IGNORE INTO sms_log (key, name, phone, text, kind, status, dedupe, sent_by, sent_at) VALUES (?, ?, ?, ?, ?, 'sending', ?, ?, ?) RETURNING id")
    .bind(t.key, t.name, t.phone, t.text, kind, t.dedupe ?? null, by, at)));
  put.forEach((r, i) => { if (r.results[0]) ids.push({ id: r.results[0].id, t: list[i] }); });
  if (!ids.length) return { sent: 0, failed: [] as { name: string; error: string }[] };
  let errors: Map<string, string> | null = null, all = "", unsure = false;
  try { errors = await sendSms(keys, ids.map(x => ({ to: x.t.phone, text: x.t.text, kakao: x.t.kakao })), host); } catch (e) { all = (e as Error).message; unsure = e instanceof SmsUnsure; }
  const done = ids.map(x => ({ ...x, error: all || errors?.get(x.t.phone) || "" }));
  await db.batch(done.map(x => db.prepare("UPDATE sms_log SET status = ?, error = ? WHERE id = ?").bind(unsure ? "sending" : x.error ? "fail" : "ok", x.error, x.id)));
  return { sent: done.filter(x => !x.error).length, failed: done.filter(x => x.error).map(x => ({ name: x.t.name, error: x.error })) };
}

/** 지금 자동 문자를 받을 환자: 최근 며칠의 부도가 기준 이상이거나 「항상 주시」이고, 번호가 있고, 지난번 자동 문자 뒤에 새 부도가 있는 사람. */
async function autoTargets(db: D1Database, cfg: Config, s: Setting) {
  const auto = cleanAuto(s.sms.auto), today = todayKst(), from = addDays(today, 1 - auto.days);
  const d = await readNoShows(db, cfg, from, today), watched = byPatient(d.list, d.booked, d.patients, s.limit).filter(r => r.watch);
  // 실패가 분명한 것은 보낸 것으로 치지 않는다(같은 날에는 dedupe 가 막는다).
  const { results } = await db.prepare("SELECT key, MAX(sent_at) at FROM sms_log WHERE kind = 'auto' AND status <> 'fail' GROUP BY key").all<{ key: string; at: string }>();
  const last = new Map(results.map(r => [r.key, new Date(Date.parse(r.at) + 9 * 3600e3).toISOString().slice(0, 10)]));
  return watched.map(r => {
    const was = last.get(r.key), skip = !r.phone ? "전화번호 없음" : was && today < addDays(was, auto.gap) ? `${was}에 보냄` : was && r.last <= was ? "새 부도 없음" : "";
    return { key: r.key, name: r.name, count: r.count, phone: r.phone, skip };
  });
}

let ticked = 0;
/**
 * 자동 문자. 프로그램이 켜져 있는 동안 scripts/dev.mjs 가 1분마다 부른다(PC 가 꺼져 있으면 나가지 않는다).
 * 누가 불러도 팀장이 정해 둔 시각과 내용으로만, 환자마다 하루 한 번만 나간다.
 */
export async function autoTick(env: Env["Bindings"], readConfig: (db: D1Database) => Promise<Config>) {
  if (Date.now() - ticked < 20_000) return 0;
  ticked = Date.now();
  const db = env.DB, s = await readSetting(db), auto = cleanAuto(s.sms.auto), keys = keysOf(s.sms), today = todayKst();
  const hm = new Date(Date.now() + 9 * 3600e3).toISOString().slice(11, 16);
  if (!auto.on || !keys || hm < auto.time || hm < AUTO_HOURS.from || hm > AUTO_HOURS.to || today < (s.sms.from ?? "")) return 0;
  // 하루에 한 번만 고른다.
  const first = await db.prepare("INSERT INTO app_config (key, value, updated_at) VALUES ('sms_auto_day', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at WHERE value <> excluded.value").bind(today, now()).run();
  if (!first.meta.changes) return 0;
  const list = (await autoTargets(db, await readConfig(db), s)).filter(t => !t.skip).slice(0, 200);
  if (!list.length) return 0;
  return (await deliver(db, keys, list.map(t => ({ ...t, text: fillText(auto.text, t.name, t.count), dedupe: `auto:${today}:${t.key}` })), "auto", "자동", env.SMS_API_URL)).sent;
}

export function noshowRoutes({ readConfig, leaderOnly, grants }: { readConfig: (db: D1Database) => Promise<Config>; leaderOnly: MiddlewareHandler<Env>; grants: (db: D1Database, key: "watch_editors") => Promise<number[]> }) {
  const app = new Hono<Env>();
  app.use("*", async (c, next) => (c.get("views").includes("noshow") ? next() : bad(c, "부도율관리 보기 권한이 없어요", 403)));
  // 전화번호, 엑셀, 문자, 카카오톡, 자동 문자는 이 메뉴를 보는 모두가 쓴다. 문자 연결 정보(열쇠, 알림톡 템플릿)는 팀장만.
  /** 주시 기준을 바꾸는 사람: 관리자와 설정에서 권한을 받은 팀원 */
  const canEdit = async (c: Context<Env>) => c.get("admin") || cleanIds(await grants(c.env.DB, "watch_editors")).includes(c.get("me").id);
  const editor: MiddlewareHandler<Env> = async (c, next) => ((await canEdit(c)) ? next() : bad(c, "주시 기준을 바꿀 권한이 없어요", 403));
  const body = async (c: Context) => (await c.req.json().catch(() => ({}))) as Record<string, unknown>;

  app.get("/", async c => {
    const from = c.req.query("from"), to = c.req.query("to"), db = c.env.DB, today = todayKst();
    if (!isDate(from) || !isDate(to)) return bad(c, "기간을 골라 주세요");
    if (to > addDays(from, 800)) return bad(c, "한 번에 2년까지만 볼 수 있어요");
    const end = to > today ? today : to, [[d, cfg], s, edit] = await Promise.all([readConfig(db).then(async cfg => [await readNoShows(db, cfg, from, end), cfg] as const), readSetting(db), canEdit(c)]);
    return c.json({ ...d, watch: await readWatch(db, cfg, s.limit, { from, to: end, list: d.list, booked: d.booked }, to, today), limit: s.limit, canLimit: edit, smsReady: !!keysOf(s.sms), kakao: kakaoOf(s.sms)?.text ?? null });
  });
  app.put("/limit", editor, async c => {
    const limit = cleanLimit((await body(c)).limit);
    if (!limit) return bad(c, "횟수(1~999)나 비율(1~100) 가운데 하나는 적어 주세요");
    await writeSetting(c.env.DB, "noshow_limit", limit);
    return c.json({ limit });
  });
  app.put("/patient", async c => {
    const b = await body(c), name = clean(b.name, 60), raw = clean(b.phone, 30), phone = mobile(raw);
    if (!nameKey(name)) return bad(c, "환자 이름이 없어요");
    if (raw && !phone) return bad(c, "휴대전화 번호를 확인해 주세요 (예: 010-0000-0000)");
    await patientRow(c.env.DB, name, phone, cleanWatch(b.watch), c.get("me").name).run();
    return c.json({ phone });
  });
  app.post("/import", async c => {
    const b = await body(c), db = c.env.DB, by = c.get("me").name, t = now(), stmts: D1PreparedStatement[] = [];
    const patients = (Array.isArray(b.patients) ? b.patients : []) as Record<string, unknown>[], records = (Array.isArray(b.records) ? b.records : []) as Record<string, unknown>[];
    if (patients.length > 5000 || records.length > 5000) return bad(c, "한 번에 5,000줄까지만 올릴 수 있어요");
    for (const p of patients) { const name = clean(p?.name, 60); if (nameKey(name)) stmts.push(patientRow(db, name, mobile(p.phone), cleanWatch(p.watch), by)); }
    for (const r of records) {
      const name = clean(r?.name, 60);
      if (!nameKey(name) || !realDate(r.date) || r.date > todayKst()) return bad(c, "기록의 날짜와 이름을 확인해 주세요");
      stmts.push(db.prepare("INSERT INTO noshow_records (day, name, type, times, part, staff, reason, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(r.date, name, r.type === "외래" || r.type === "입원" ? r.type : "", Math.min(9, Math.max(1, Math.floor(Number(r.times)) || 1)), clean(r.part, 20), clean(r.staff, 20), clean(r.reason, 100), by, t));
    }
    for (let i = 0; i < stmts.length; i += 100) await db.batch(stmts.slice(i, i + 100));
    return c.json({ saved: stmts.length });
  });
  app.delete("/record/:id", async c => {
    const r = await c.env.DB.prepare("DELETE FROM noshow_records WHERE id = ?").bind(Number(c.req.param("id"))).run();
    return r.meta.changes ? c.json({ ok: true }) : bad(c, "이미 지워진 기록이에요", 404);
  });

  // --- 문자 ---
  app.post("/sms", async c => {
    const b = await body(c), db = c.env.DB, s = await readSetting(db), keys = keysOf(s.sms), kakao = b.via === "kakao" ? kakaoOf(s.sms) : null, text = kakao ? kakao.text : clean(b.text, SMS_MAX);
    if (!keys) return bad(c, "문자 연결을 먼저 설정해 주세요. 연결은 팀장이 해요");
    if (b.via === "kakao" && !kakao) return bad(c, "알림톡 연결을 먼저 설정해 주세요. 연결은 팀장이 해요");
    if (!text) return bad(c, "보낼 내용을 적어 주세요");
    const want = new Map((Array.isArray(b.to) ? b.to : []).map((x: Record<string, unknown>) => [nameKey(clean(x?.name, 60)), Math.max(0, Math.floor(Number(x?.count)) || 0)]));
    if (!want.size || want.size > 200) return bad(c, "받을 환자를 1명부터 200명까지 골라 주세요");
    if (await rateLimited(c, `sms:${c.get("me").id}`, 20, 600)) return bad(c, "문자를 너무 자주 보냈어요. 10분 뒤에 다시 해 주세요", 429);
    // 번호는 화면이 보낸 것이 아니라 저장된 것만 쓴다.
    const { results } = await db.prepare("SELECT key, name, phone FROM noshow_patients WHERE phone <> ''").all<{ key: string; name: string; phone: string }>();
    const list = results.filter(p => want.has(p.key));
    if (list.length !== want.size) return bad(c, "전화번호가 없는 환자가 있어요. 번호를 먼저 저장해 주세요");
    const make = (p: { key: string; name: string; phone: string }): Target => {
      const n = want.get(p.key)!;
      if (!kakao) return { ...p, text: fillText(text, p.name, n) };
      return { ...p, text: fillKakao(text, p.name, n), kakao: { pfId: kakao.pfId, templateId: kakao.templateId, variables: kakaoVars(text, p.name, n), disableSms: b.fallback !== true } };
    };
    return c.json(await deliver(db, keys, list.map(make), kakao ? "kakao" : "manual", c.get("me").name, c.env.SMS_API_URL));
  });
  app.get("/sms/log", async c => c.json({ log: (await c.env.DB.prepare("SELECT id, name, phone, text, kind, status, error, sent_by, sent_at FROM sms_log ORDER BY id DESC LIMIT 100").all()).results }));
  app.get("/sms/setting", async c => {
    const db = c.env.DB, s = await readSetting(db);
    return c.json({ ...shownSms(s.sms, c.get("leader")), targets: await autoTargets(db, await readConfig(db), s) });
  });
  /** 문자 연결과 알림톡 템플릿. 요금이 나가는 계정이라 팀장만 바꾼다. */
  app.put("/sms/link", leaderOnly, async c => {
    const b = await body(c), db = c.env.DB, s = await readSetting(db), apiKey = clean(b.apiKey, 100), typed = clean(b.apiSecret, 200), sender = senderNumber(b.sender);
    if (b.sender && !sender) return bad(c, "발신번호를 확인해 주세요 (예: 033-000-0000)");
    if (!/^[A-Za-z0-9]*$/.test(apiKey) || !/^[A-Za-z0-9]*$/.test(typed)) return bad(c, "API Key 와 Secret 은 영문과 숫자예요. 다시 확인해 주세요");
    // 열쇠를 바꾸면 Secret 도 새로 받아야 한다. 비워 두면 저장해 둔 것을 그대로 쓴다.
    const apiSecret = typed || (apiKey && apiKey === s.sms.apiKey ? s.sms.apiSecret ?? "" : ""), kakao = { pfId: clean(b.pfId, 60), templateId: clean(b.templateId, 60), text: clean(b.text, SMS_MAX) };
    if (!/^[A-Za-z0-9_]*$/.test(kakao.pfId) || !/^[A-Za-z0-9_]*$/.test(kakao.templateId)) return bad(c, "채널 ID 와 템플릿 ID 는 영문과 숫자예요. 다시 확인해 주세요");
    if (kakaoUnknown(kakao.text).length) return bad(c, `템플릿에는 #{이름} 과 #{횟수} 만 쓸 수 있어요 (${kakaoUnknown(kakao.text).join(", ")})`);
    if (cleanAuto(s.sms.auto).on && !(apiKey && apiSecret && sender)) return bad(c, "자동 문자가 켜져 있어요. 연결을 지우려면 자동 문자를 먼저 꺼 주세요");
    const next = { ...s.sms, apiKey, apiSecret, sender, kakao };
    await writeSetting(db, "sms", next);
    return c.json({ ...shownSms(next, true), targets: await autoTargets(db, await readConfig(db), { ...s, sms: next }) });
  });
  /** 자동 문자. 이 메뉴를 보는 모두가 켜고 끄고 내용을 바꾼다. 누가 바꿨는지 남긴다. */
  app.put("/sms/setting", async c => {
    const b = await body(c), db = c.env.DB, s = await readSetting(db), old = cleanAuto(s.sms.auto), auto = cleanAuto(b.auto);
    if (auto.on && !keysOf(s.sms)) return bad(c, "자동 문자를 켜려면 팀장이 문자 연결을 먼저 저장해야 해요");
    if (auto.time < AUTO_HOURS.from || auto.time > AUTO_HOURS.to) return bad(c, `자동 문자는 ${AUTO_HOURS.from}부터 ${AUTO_HOURS.to} 사이에만 보낼 수 있어요`);
    // 켜거나 시각을 바꿀 때 오늘 시각이 이미 지났으면 바로 나가지 않고 내일부터 보낸다.
    const hm = new Date(Date.now() + 9 * 3600e3).toISOString().slice(11, 16), fresh = auto.on && (!old.on || old.time !== auto.time);
    const from = fresh ? (hm >= auto.time ? addDays(todayKst(), 1) : todayKst()) : s.sms.from ?? "", next = { ...s.sms, auto, from, by: c.get("me").name };
    await writeSetting(db, "sms", next);
    if (fresh && from === todayKst()) await db.prepare("DELETE FROM app_config WHERE key = 'sms_auto_day'").run();
    return c.json({ ...shownSms(next, c.get("leader")), targets: await autoTargets(db, await readConfig(db), { ...s, sms: next }) });
  });
  return app;
}
