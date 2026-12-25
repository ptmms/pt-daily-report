import { createContext, use, useCallback, useEffect, useState, type ReactNode } from "react";
import { type Config, type Grant, DEFAULT_CONFIG, cleanMenuColors, cleanWidth, type Menu, type MenuColors, type Part, type View, menuOrder, mergeConfig, todayKst } from "../domain";
import { ApiError, api, token } from "./api";

export type Me = { id: number; name: string; part: Part; role: "leader" | "member"; must_change: number };
type State = { me: Me | null; /** 인터넷 서버에 올린 것인가 */ online?: boolean; admin: boolean; leader: boolean; views: View[]; /** 따로 받은 고치기 권한(팀장은 비어 있다) */ grants: Grant[]; menu: Menu[]; menuColors: MenuColors; /** 팀장일지 달력 너비(%), 0 이면 처음 너비 */ journalWidth: number; today: string; loading: boolean };
type Session = State & {
  config: Config; skipPin: boolean;
  /** 이 메뉴를 볼 수 있는가(팀장, 위임, 보기 권한) */
  can: (k: View) => boolean; saveMenu: (m: Menu[]) => void; /** 빈 글이면 색을 없앤다 */ saveMenuColor: (k: Menu, color: string) => void; saveJournalWidth: (n: number) => void;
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

const signedOut: State = { me: null, admin: false, leader: false, views: [], grants: [], menu: menuOrder(null), menuColors: {}, journalWidth: 0, today: todayKst(), loading: false };

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>(() => {
    const c = token.get() ? read<{ state: State }>(CACHE) : null;
    return c ? { ...c.state, views: c.state.views ?? [], grants: c.state.grants ?? [], menu: menuOrder(c.state.menu), menuColors: cleanMenuColors(c.state.menuColors), journalWidth: cleanWidth(c.state.journalWidth), today: todayKst(), loading: false } : { ...signedOut, loading: !!token.get() };
  });
  const [config, setConfigState] = useState<Config>(() => mergeConfig(read<{ config: Config }>(CACHE)?.config ?? DEFAULT_CONFIG));
  const [skipPin, setSkip] = useState(() => !!token.get() && read<string>(SKIP) === token.get());

  const out = useCallback(() => { token.set(""); write(CACHE, null); setState(signedOut); }, []);

  const refresh = useCallback(async () => {
    if (!token.get()) { setState(signedOut); return; }
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const [r, c] = await Promise.all([
          api<Omit<State, "loading">>("/api/me"),
          api<{ config: Config }>("/api/config"),
        ]);
        const next = { ...r, loading: false };
        const cfg = mergeConfig(c.config);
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
    setConfigState(c);
    const cached = read<{ state: State }>(CACHE);
    if (cached) write(CACHE, { ...cached, config: c });
  }, []);

  /** 화면과 브라우저에 바로 적용한다. 서버 저장은 부른 쪽이 한다. */
  const keep = useCallback((patch: Partial<State>) => {
    setState(s => ({ ...s, ...patch }));
    const cached = read<{ state: State }>(CACHE);
    if (cached) write(CACHE, { ...cached, state: { ...cached.state, ...patch } });
  }, []);
  const saveMenu = useCallback((menu: Menu[]) => { keep({ menu }); api("/api/me/menu", { method: "PUT", json: { menu } }).catch(() => {}); }, [keep]);
  const colors = state.menuColors;
  const saveMenuColor = useCallback((k: Menu, color: string) => { const next = cleanMenuColors({ ...colors, [k]: color }); keep({ menuColors: next }); api("/api/me/menu-colors", { method: "PUT", json: { colors: next } }).catch(() => {}); }, [colors, keep]);
  const saveJournalWidth = useCallback((width: number) => { keep({ journalWidth: cleanWidth(width) }); api("/api/me/journal-width", { method: "PUT", json: { width } }).catch(() => {}); }, [keep]);
  const can = (k: View) => state.leader || state.views.includes(k);

  return <Ctx value={{ ...state, can, saveMenu, saveMenuColor, saveJournalWidth, config, setConfig, login, logout, refresh, skipPin: skipPin && !state.online, laterPin }}>{children}</Ctx>;
}
