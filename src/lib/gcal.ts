// 팀장일지를 구글 캘린더에 바로 저장한다. 서버를 거치지 않고 이 브라우저가 구글과 직접 주고받는다.
// 권한은 calendar.app.created 하나만 받는다: 이 프로그램이 만든 달력만 다룰 수 있고, 다른 개인 일정은 볼 수도 고칠 수도 없다.
import type { Goal, JournalEntry, JournalItem } from "../domain";
import { rruleFor } from "./ics";

const SCOPE = "https://www.googleapis.com/auth/calendar.app.created";
const API = "https://www.googleapis.com/calendar/v3";
const CALENDAR_NAME = "물리치료팀 팀장일지";

type TokenResponse = { access_token?: string; expires_in?: number | string; error?: string; error_description?: string };
type Gis = {
  initTokenClient: (c: { client_id: string; scope: string; callback: (r: TokenResponse) => void; error_callback: (e: { type?: string }) => void }) => { requestAccessToken: (o?: { prompt?: string }) => void };
  hasGrantedAllScopes: (r: TokenResponse, ...scopes: string[]) => boolean;
  revoke: (token: string, done?: () => void) => void;
};
const gis = () => (window as unknown as { google?: { accounts?: { oauth2?: Gis } } }).google?.accounts?.oauth2;

// 구글이 준 임시 열쇠는 저장하지 않고 메모리에만 둔다. 약 1시간 뒤 또는 새로고침하면 없어진다.
let key: { token: string; until: number; clientId: string } | null = null;
export const connected = (clientId: string) => !!key && key.clientId === clientId && key.until > Date.now();
export function disconnect() { if (key) gis()?.revoke(key.token); key = null; }

let script: Promise<void> | null = null;
/** 구글 로그인 도구를 미리 읽어 둔다. 누른 뒤에 읽으면 브라우저가 로그인 창을 막을 수 있다. */
export function loadGis() {
  script ??= new Promise<void>((ok, no) => {
    if (gis()) { ok(); return; }
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.onload = () => ok();
    s.onerror = () => { script = null; s.remove(); no(new Error("구글 로그인 도구를 불러오지 못했어요. 인터넷 연결을 확인해 주세요")); };
    document.head.appendChild(s);
  });
  return script;
}

/** 누른 순간에 불러야 한다(로그인 창이 열린다). */
export function connect(clientId: string) {
  return new Promise<void>((ok, no) => {
    const g = gis();
    if (!g) { no(new Error("구글 로그인 도구를 아직 읽는 중이에요. 잠시 뒤 다시 눌러 주세요")); return; }
    g.initTokenClient({
      client_id: clientId, scope: SCOPE,
      callback: r => {
        if (!r.access_token) { no(new Error(r.error === "access_denied" ? "구글에서 허용을 누르지 않았어요" : `구글 연결에 실패했어요 (${r.error ?? "알 수 없음"})`)); return; }
        if (!g.hasGrantedAllScopes(r, SCOPE)) { no(new Error("캘린더 권한에 체크하고 허용해 주세요")); return; }
        // 끝나기 1분 전부터는 새로 받는다.
        key = { token: r.access_token, until: Date.now() + (Number(r.expires_in) || 3600) * 1000 - 60_000, clientId };
        ok();
      },
      error_callback: e => no(new Error(e.type === "popup_failed_to_open" ? "브라우저가 로그인 창을 막았어요. 팝업을 허용해 주세요" : "구글 로그인 창이 닫혔어요")),
    }).requestAccessToken({ prompt: "" });
  });
}

class GoogleError extends Error { constructor(message: string, public status: number) { super(message); } }

async function call<T>(path: string, method = "GET", json?: unknown): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    if (!key || key.until <= Date.now()) throw new GoogleError("구글 연결 시간이 끝났어요. 다시 연결해 주세요", 401);
    let r: Response;
    try {
      r = await fetch(`${API}${path}`, { method, headers: { authorization: `Bearer ${key.token}`, ...(json ? { "content-type": "application/json" } : {}) }, body: json ? JSON.stringify(json) : undefined });
    } catch { throw new GoogleError("구글에 연결할 수 없어요. 인터넷 연결을 확인해 주세요", 0); }
    if (r.ok) return (r.status === 204 ? undefined : await r.json()) as T;
    const text = await r.text();
    // 한꺼번에 많이 보내 잠깐 막힌 것은 조금 쉬었다가 다시 보낸다.
    const slow = r.status === 429 || r.status >= 500 || (r.status === 403 && /rateLimitExceeded/i.test(text));
    if (slow && attempt < 5) { await new Promise(ok => setTimeout(ok, 500 * 2 ** attempt + Math.random() * 300)); continue; }
    if (r.status === 401) { key = null; throw new GoogleError("구글 연결 시간이 끝났어요. 다시 연결해 주세요", 401); }
    if (/accessNotConfigured|SERVICE_DISABLED/.test(text)) throw new GoogleError("구글 클라우드에서 Google Calendar API 를 「사용」으로 켜 주세요", r.status);
    throw new GoogleError(`구글 캘린더에 저장하지 못했어요 (${r.status})`, r.status);
  }
}

type GEvent = { id: string; summary: string; description?: string; start: { date: string }; end: { date: string }; recurrence?: string[] };
const nextDay = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86400e3).toISOString().slice(0, 10);

/** 일지와 중점사항을 구글 일정으로. 일정 id 를 일지 번호로 정해 두어 여러 번 맞춰도 겹치지 않는다(쓸 수 있는 글자: a~v, 0~9). */
export function toEvents(entries: JournalEntry[], goals: Goal[], items: JournalItem[]): GEvent[] {
  const names = new Map(items.map(x => [x.id, x.name]));
  const make = (id: string, date: string, summary: string, description: string, rrule?: string): GEvent =>
    ({ id, summary, description, start: { date }, end: { date: nextDay(date) }, recurrence: rrule ? [`RRULE:${rrule}`] : [] });
  return [
    ...entries.map(e => {
      const first = e.text.split("\n")[0].slice(0, 100), done = !e.repeat && !!e.checked?.includes(e.work_date);
      return make(`ptj${String(e.id).padStart(5, "0")}`, e.work_date, `${done ? "✓ " : ""}${e.time ? `${e.time} ` : ""}${names.get(e.item) ?? e.item_name}${first ? ` · ${first}` : ""}`, e.text, rruleFor(e.repeat, e.work_date, e.repeat_until));
    }),
    // 중점사항은 그 달 첫날의 종일 일정으로 넣는다.
    ...goals.map(g => make(`ptg${String(g.id).padStart(5, "0")}`, `${g.month}-01`, `${!g.yearly && g.state === "done" ? "✓ " : ""}[중점] ${g.text}`, "월별 중점사항", g.yearly ? rruleFor("year", `${g.month}-01`, null) : undefined)),
  ];
}

/** 내용이 바뀌었는지 비교할 짧은 값. */
function hash(s: string) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

async function readCalendar(calendarId: string) {
  const have = new Map<string, string>();
  let page = "";
  do {
    const r = await call<{ items?: { id: string; extendedProperties?: { private?: { h?: string } } }[]; nextPageToken?: string }>(
      `/calendars/${encodeURIComponent(calendarId)}/events?maxResults=2500&fields=nextPageToken,items(id,extendedProperties)${page && `&pageToken=${encodeURIComponent(page)}`}`);
    for (const e of r.items ?? []) have.set(e.id, e.extendedProperties?.private?.h ?? "");
    page = r.nextPageToken ?? "";
  } while (page);
  return have;
}

/** 달라진 일정만 넣고, 고치고, 지운다. 달력이 없으면 만든다. onCalendar 로 새 달력 번호를 알린다. */
export async function syncEvents(events: GEvent[], calendarId: string, onCalendar: (id: string) => Promise<unknown>) {
  let have: Map<string, string> | null = null, id = calendarId;
  if (id) {
    try { have = await readCalendar(id); }
    // 구글에서 달력을 지웠거나 다른 계정으로 들어온 경우만 새로 만든다.
    catch (e) { if (!(e instanceof GoogleError) || (e.status !== 404 && e.status !== 410)) throw e; }
  }
  if (!have) {
    id = (await call<{ id: string }>("/calendars", "POST", { summary: CALENDAR_NAME, timeZone: "Asia/Seoul" })).id;
    await onCalendar(id);
    have = new Map();
  }
  const base = `/calendars/${encodeURIComponent(id)}/events`, now = have, count = { saved: 0, removed: 0 };
  const jobs: (() => Promise<void>)[] = [];
  for (const e of events) {
    const h = hash(JSON.stringify(e)), old = now.get(e.id);
    if (old === h) continue;
    const json = { ...e, status: "confirmed", transparency: "transparent", extendedProperties: { private: { h } } };
    jobs.push(async () => {
      if (old !== undefined) await call(`${base}/${e.id}`, "PUT", json);
      // 구글에서 지운 일정은 목록에 없어도 번호가 남아 있어, 그때는 되살려 고친다.
      else try { await call(base, "POST", json); } catch (err) { if (!(err instanceof GoogleError) || err.status !== 409) throw err; await call(`${base}/${e.id}`, "PUT", json); }
      count.saved++;
    });
  }
  // 이 프로그램이 넣은 일정만 지운다. 그 달력에 직접 적은 일정은 그대로 둔다.
  const keep = new Set(events.map(e => e.id));
  for (const old of now.keys()) if (/^pt[jg]\d{5,}$/.test(old) && !keep.has(old))
    jobs.push(async () => { try { await call(`${base}/${old}`, "DELETE"); } catch (err) { if (!(err instanceof GoogleError) || (err.status !== 404 && err.status !== 410)) throw err; } count.removed++; });
  let next = 0;
  await Promise.all(Array.from({ length: 3 }, async () => { while (next < jobs.length) await jobs[next++](); }));
  return count;
}
