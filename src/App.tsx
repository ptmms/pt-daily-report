import { useEffect } from "react";
import { NavLink, Navigate, Outlet, ScrollRestoration, useLocation } from "react-router";
import LeaderNews from "./components/LeaderNews";
import { content } from "./content";
import { MENU_LABEL, type Menu, PART_COLOR } from "./domain";
import { arrowNav } from "./lib/arrowNav";
import { moveTo, useDragOrder } from "./lib/dragOrder";
import { SessionProvider, useSession } from "./lib/session";

export default function App() {
  useEffect(() => {
    document.addEventListener("keydown", arrowNav);
    return () => document.removeEventListener("keydown", arrowNav);
  }, []);
  return (
    <SessionProvider>
      <Shell />
      <ScrollRestoration />
    </SessionProvider>
  );
}

const link = ({ isActive }: { isActive: boolean }) =>
  `rounded-md px-3 py-1.5 text-[15px] font-medium transition-colors ${isActive ? "bg-[#10263A] text-white" : "text-[#3B5566] hover:bg-[#EEF3F6] hover:text-[#10263A]"}`;

const PATH: Record<Menu, string> = { report: "/report", schedule: "/schedule", leave: "/leave", journal: "/journal", history: "/history", admin: "/admin", stats: "/admin/stats", analysis: "/admin/analysis", excel: "/admin/excel", settings: "/admin/settings" };
const guard = (p: string): Menu | undefined => (Object.keys(PATH) as Menu[]).filter(k => p === PATH[k] || p.startsWith(`${PATH[k]}/`)).sort((a, b) => PATH[b].length - PATH[a].length)[0];

/** 위쪽 메뉴. 끌어서(또는 Shift+←→) 순서를 바꾸면 이 사람의 순서로 저장된다. */
function MenuBar({ allowed }: { allowed: (k: Menu) => boolean }) {
  const { menu, saveMenu } = useSession();
  const { order, movingKey, box, bind } = useDragOrder(menu, saveMenu);
  const shown = order.filter(allowed);
  return (
    <nav {...box} className="flex flex-wrap gap-0.5" aria-label="메뉴">
      {shown.map((k, i) => (
        <NavLink key={k} to={PATH[k]} end={k === "admin"} title="끌어서 순서를 바꿀 수 있어요" draggable={false}
          className={s => `touch-none select-none ${link(s)} ${movingKey === k ? "cursor-grabbing opacity-60 outline-2 outline-dashed outline-[#0E6B78]" : ""}`}
          {...bind(k)}
          onKeyDown={e => {
            const to = e.shiftKey && (e.key === "ArrowLeft" ? shown[i - 1] : e.key === "ArrowRight" ? shown[i + 1] : undefined);
            if (to) { e.preventDefault(); saveMenu(moveTo(menu, k, to)); }
          }}>{MENU_LABEL[k]}</NavLink>
      ))}
    </nav>
  );
}

function Shell() {
  const { me, admin, leader, views, can, loading, logout, skipPin } = useSession();
  const loc = useLocation();
  const p = loc.pathname;
  if (loading) return <div className="min-h-screen bg-[#F2F6F8]" />;
  if (!me) return p === "/" ? <Outlet /> : <Navigate to="/" replace />;
  if (p === "/") return <Navigate to={leader ? "/admin" : "/report"} replace />;
  if (me.must_change && !skipPin && p !== "/account") return <Navigate to="/account" replace />;
  const allowed = (k: Menu) => k === "report" || k === "leave" || k === "history" || (k === "settings" ? leader : can(k));
  const here = guard(p);
  if (here && !allowed(here)) return <Navigate to="/report" replace />;

  return (
    <div className="min-h-screen bg-[#F2F6F8] text-[#10263A]">
      <header className="sticky top-0 z-30 border-b border-[#DCE5EA] bg-white print:hidden">
        <div className="h-[3px] bg-[linear-gradient(90deg,#C8102E,#E5487A_45%,#10263A)]" />
        <div className="mx-auto flex max-w-[1500px] flex-wrap items-center gap-x-5 gap-y-1.5 px-4 py-2">
          <NavLink to={leader ? "/admin" : "/report"} className="flex items-center gap-2.5" aria-label={content.title}>
            <img src="/hallym-logo.png" alt="한림대학교춘천성심병원" width={185} height={23} className="h-[23px] w-auto" />
            <span className="border-l border-[#C9D6DE] pl-2.5 text-[15px] font-bold tracking-[-0.02em]">{content.team}</span>
          </NavLink>
          <MenuBar allowed={allowed} />
          <div className="ml-auto flex items-center gap-3 text-sm">
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ background: PART_COLOR[me.part] }} />
              <b className="font-semibold">{me.name}</b>
              <span className="text-[#6B8392]">{leader ? (me.name === "팀장" ? "" : "팀장") : admin ? `${me.part} · 위임 관리자` : views.length ? `${me.part} · 보기 권한` : me.part}</span>
            </span>
            <NavLink to="/account" className="text-[#5B7180] hover:text-[#10263A]">비밀번호</NavLink>
            <button onClick={logout} className="rounded-md border border-[#C9D6DE] px-3 py-1 hover:bg-[#EEF3F6]">로그아웃</button>
          </div>
        </div>
      </header>
      <Outlet />
      {leader && <LeaderNews key={me.id} memberId={me.id} />}
    </div>
  );
}
