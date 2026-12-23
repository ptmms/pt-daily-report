import { useEffect } from "react";
import { NavLink, Navigate, Outlet, ScrollRestoration, useLocation } from "react-router";
import { content } from "./content";
import { PART_COLOR } from "./domain";
import { arrowNav } from "./lib/arrowNav";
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

function Shell() {
  const { me, admin, leader, viewer, loading, logout, skipPin } = useSession();
  const loc = useLocation();
  const p = loc.pathname;
  if (loading) return <div className="min-h-screen bg-[#F2F6F8]" />;
  if (!me) return p === "/" ? <Outlet /> : <Navigate to="/" replace />;
  if (p === "/") return <Navigate to={leader ? "/admin" : "/report"} replace />;
  if (me.must_change && !skipPin && p !== "/account") return <Navigate to="/account" replace />;
  const viewOnly = p === "/admin" || p === "/admin/stats" || p.startsWith("/admin/analysis");
  if (p.startsWith("/admin") && !(admin || (viewer && viewOnly))) return <Navigate to="/report" replace />;
  if (p === "/journal" && !leader) return <Navigate to="/report" replace />;
  if (p === "/admin/settings" && !leader) return <Navigate to="/admin" replace />;

  return (
    <div className="min-h-screen bg-[#F2F6F8] text-[#10263A]">
      <header className="sticky top-0 z-30 border-b border-[#DCE5EA] bg-white print:hidden">
        <div className="h-[3px] bg-[linear-gradient(90deg,#C8102E,#E5487A_45%,#10263A)]" />
        <div className="mx-auto flex max-w-[1500px] flex-wrap items-center gap-x-5 gap-y-1.5 px-4 py-2">
          <NavLink to={leader ? "/admin" : "/report"} className="flex items-center gap-2.5" aria-label={content.title}>
            <img src="/hallym-logo.png" alt="한림대학교춘천성심병원" width={185} height={23} className="h-[23px] w-auto" />
            <span className="border-l border-[#C9D6DE] pl-2.5 text-[15px] font-bold tracking-[-0.02em]">{content.team}</span>
          </NavLink>
          <nav className="flex flex-wrap gap-0.5" aria-label="메뉴">
            <NavLink to="/report" className={link}>일일 보고</NavLink>
            <NavLink to="/leave" className={link}>휴가</NavLink>
            {leader && <NavLink to="/journal" className={link}>팀장일지</NavLink>}
            <NavLink to="/history" className={link}>내 이력</NavLink>
            {(admin || viewer) && <NavLink to="/admin" end className={link}>현황판</NavLink>}
            {(admin || viewer) && <NavLink to="/admin/stats" className={link}>통계</NavLink>}
            {(admin || viewer) && <NavLink to="/admin/analysis" className={link}>분석</NavLink>}
            {admin && <NavLink to="/admin/excel" className={link}>엑셀</NavLink>}
            {leader && <NavLink to="/admin/settings" className={link}>설정</NavLink>}
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm">
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ background: PART_COLOR[me.part] }} />
              <b className="font-semibold">{me.name}</b>
              <span className="text-[#6B8392]">{leader ? (me.name === "팀장" ? "" : "팀장") : admin ? `${me.part} · 위임 관리자` : viewer ? `${me.part} · 현황판 보기` : me.part}</span>
            </span>
            <NavLink to="/account" className="text-[#5B7180] hover:text-[#10263A]">비밀번호</NavLink>
            <button onClick={logout} className="rounded-md border border-[#C9D6DE] px-3 py-1 hover:bg-[#EEF3F6]">로그아웃</button>
          </div>
        </div>
      </header>
      <Outlet />
    </div>
  );
}
