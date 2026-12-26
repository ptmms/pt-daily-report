import { createContext, use, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { type Config, type Grant, type UiPrefs, DEFAULT_CONFIG, cleanMenuColors, cleanUi, cleanWidth, type Menu, type MenuColors, type Part, type View, menuOrder, mergeConfig, todayKst } from "../domain";
import { ApiError, api, token } from "./api";

export type Me = { id: number; name: string; part: Part; role: "leader" | "member"; must_change: number };
type State = { me: Me | null; admin: boolean; leader: boolean; views: View[]; /** 따로 받은 고치기 권한(팀장은 비어 있다) */ grants: Grant[]; menu: Menu[]; menuColors: MenuColors; /** 팀장일지 달력 너비(%), 0 이면 처음 너비 */ journalWidth: number; /** 어느 PC 에서나 따라오는 내 화면 설정 */ ui: UiPrefs; today: string; loading: boolean };
type Session = State & {
  config: Config; skipPin: boolean;
  /** 이 메뉴를 볼 수 있는가(팀장, 위임, 보기 권한) */
  can: (k: View) => boolean; saveMenu: (m: Menu[]) => void; /** 빈 글이면 색을 없앤다 */ saveMenuColor: (k: Menu, color: string) => void; saveJournalWidth: (n: number) => void; saveUi: (p: UiPrefs) => void;
  login: (t: string) => Promise<void>; logout: () => void; refresh: () => Promise<void>; setConfig: (c: Config) => void; laterPin: () => void;
};

const Ctx = createContext<Session | null>(null);
export const useSession = () => use(Ctx)!;

// 새로고침해도 빈 화면 없이 바로 그리도록, 마지막 로그인 정보를 이 브라우저에 둔다.
// 3: 보기 권한에 일일 보고·휴가(2)와 전체스케줄(3)이 더해졌다. 예전에 둔 것으로 그리면 메뉴가 잠깐 빠지므로 읽지 않는다.
const CACHE = "pt.session3";
const SKIP = "pt.skipPin";
const read = <T,>(k: string): T | null => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch { return null; } };
const write = (k: string, v: unknown) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* 막힌 저장소 */ } };

const signedOut: State = { me: null, admin: false, leader: false, views: [], grants: [], menu: menuOrder(null), menuColors: {}, journalWidth: 0, ui: {}, today: todayKst(), loading: false };

/** 예전에는 이 브라우저에만 두던 화면 설정. 서버에 아직 없는 것만 한 번 옮긴다. */
function oldUi(have: UiPrefs): UiPrefs {
  const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
  const gear = get("pt.gear"), lead = get("pt.stats.leader"), text = get("pt.sms.text");
  const all = cleanUi({ gear: gear === null ? undefined : gear !== "off", statsLeader: lead === null ? undefined : lead !== "0", settingsOpen: read<string[]>("pt.settings.open") ?? undefined, smsText: text || undefined });
  return Object.fromEntries(Object.entries(all).filter(([k]) => !(k in have)));
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>(() => {
    const c = token.get() ? read<{ state: State }>(CACHE) : null;
    return c ? { ...c.state, views: c.state.views ?? [], grants: c.state.grants ?? [], menu: menuOrder(c.state.menu), menuColors: cleanMenuColors(c.state.menuColors), journalWidth: cleanWidth(c.state.journalWidth), ui: cleanUi(c.state.ui), today: todayKst(), loading: false } : { ...signedOut, loading: !!token.get() };
  });
  const [config, setConfigState] = useState<Config>(() => mergeConfig(read<{ config: Config }>(CACHE)?.config ?? DEFAULT_CONFIG));
  const [skipPin, setSkip] = useState(() => !!token.get() && read<string>(SKIP) === token.get());

  // 이 화면에서 바꾼 횟수. 다른 PC 의 설정을 읽는 사이에 여기서 바꾼 것이 있으면 읽은 것을 버린다.
  const edits = useRef(0), stamp = useRef("");
  const out = useCallback(() => { token.set(""); write(CACHE, null); setState(signedOut); }, []);

  const refresh = useCallback(async () => {
    if (!token.get()) { setState(signedOut); return; }
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        // 표식을 먼저 읽어야, 그 뒤에 바뀐 것을 다음 번에 알아챈다.
        const s = await api<{ stamp: string }>("/api/me/stamp");
        const [r, c] = await Promise.all([
          api<Omit<State, "loading">>("/api/me"),
          api<{ config: Config }>("/api/config"),
        ]);
        const have = cleanUi(r.ui), move = oldUi(have);
        if (Object.keys(move).length) api("/api/me/ui", { method: "PUT", json: { ui: move } }).catch(() => { /* 다음에 다시 옮긴다 */ });
        const next = { ...r, ui: { ...have, ...move }, loading: false };
        const cfg = mergeConfig(c.config);
        stamp.current = s.stamp;
        setState(next); setConfigState(cfg);
        write(CACHE, { state: next, config: cfg });
        return;
      } catch (e) {
        // 로그인이 풀린 경우만 내보낸다. 잠깐 연결이 끊긴 것이면 보던 화면을 두고 다시 시도한다.
        if (e instanceof ApiError && e.status === 403) { out(); return; }
        await new Promise(r => setTimeout(r, 1500 * (attempt + 1)));
      }
    }
    setState(s => ({ ...s, loading: false }));
  }, [out]);

  const logout = useCallback(() => {
    api("/api/me/logout", { method: "POST" }).catch(() => {});
    out();
  }, [out]);

  useEffect(() => {
    refresh();
    window.addEventListener("pt:logout", out);
    return () => window.removeEventListener("pt:logout", out);
  }, [refresh, out]);

  const login = useCallback(async (t: string) => { token.set(t); setSkip(false); write(SKIP, null); await refresh(); }, [refresh]);
  const laterPin = useCallback(() => { write(SKIP, token.get()); setSkip(true); }, []);
  const setConfig = useCallback((c: Config) => {
    edits.current++;
    setConfigState(c);
    const cached = read<{ state: State }>(CACHE);
    if (cached) write(CACHE, { ...cached, config: c });
  }, []);

  /** 화면과 브라우저에 바로 적용한다. 서버 저장은 부른 쪽이 한다. */
  const keep = useCallback((patch: Partial<State>) => {
    edits.current++;
    setState(s => ({ ...s, ...patch }));
    const cached = read<{ state: State }>(CACHE);
    if (cached) write(CACHE, { ...cached, state: { ...cached.state, ...patch } });
  }, []);
  const saveMenu = useCallback((menu: Menu[]) => { keep({ menu }); api("/api/me/menu", { method: "PUT", json: { menu } }).catch(() => {}); }, [keep]);
  const colors = state.menuColors;
  const saveMenuColor = useCallback((k: Menu, color: string) => { const next = cleanMenuColors({ ...colors, [k]: color }); keep({ menuColors: next }); api("/api/me/menu-colors", { method: "PUT", json: { colors: next } }).catch(() => {}); }, [colors, keep]);
  const saveJournalWidth = useCallback((width: number) => { keep({ journalWidth: cleanWidth(width) }); api("/api/me/journal-width", { method: "PUT", json: { width } }).catch(() => {}); }, [keep]);
  const saveUi = useCallback((p: UiPrefs) => { keep({ ui: { ...state.ui, ...p } }); api("/api/me/ui", { method: "PUT", json: { ui: p } }).catch(() => {}); }, [keep, state.ui]);

  // 다른 PC 에서 바꾼 설정과 내 화면 설정을 20초 안에, 그리고 이 창으로 돌아올 때 가져온다. 적던 화면이 다시 열리지 않게 바뀐 것만 바꾼다.
  const id = state.me?.id;
  useEffect(() => {
    if (!id) return;
    let live = true, asking = false;
    const check = async () => {
      if (asking || document.hidden || !stamp.current) return;
      asking = true;
      try {
        const n = edits.current, s = (await api<{ stamp: string }>("/api/me/stamp")).stamp;
        if (!live || s === stamp.current) return;
        const [r, c] = await Promise.all([api<State>("/api/me"), api<{ config: Config }>("/api/config")]);
        if (!live || n !== edits.current) return;
        stamp.current = s;
        const config = mergeConfig(c.config), patch = { menu: r.menu, menuColors: r.menuColors, journalWidth: r.journalWidth, ui: cleanUi(r.ui) };
        setState(x => ({ ...x, ...patch })); setConfigState(config);
        const cached = read<{ state: State }>(CACHE);
        if (cached) write(CACHE, { state: { ...cached.state, ...patch }, config });
      } catch { /* 다음 번에 다시 */ }
      finally { asking = false; }
    };
    const t = window.setInterval(check, 20_000);
    document.addEventListener("visibilitychange", check); window.addEventListener("focus", check);
    return () => { live = false; window.clearInterval(t); document.removeEventListener("visibilitychange", check); window.removeEventListener("focus", check); };
  }, [id]);
  const can = (k: View) => state.leader || state.views.includes(k);

  return <Ctx value={{ ...state, can, saveMenu, saveMenuColor, saveJournalWidth, saveUi, config, setConfig, login, logout, refresh, skipPin, laterPin }}>{children}</Ctx>;
}
