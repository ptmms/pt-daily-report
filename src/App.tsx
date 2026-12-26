import { useCallback, useEffect, useState } from "react";
import { NavLink, Navigate, Outlet, ScrollRestoration, useLocation } from "react-router";
import AccessNews from "./components/AccessNews";
import { useLeaveGuard } from "./components/ActivityGate";
import MenuColor, { menuInk } from "./components/MenuColor";
import LeaderNews from "./components/LeaderNews";
import NewYear from "./components/NewYear";
import SaturdayAlert from "./components/SaturdayAlert";
import { content } from "./content";
import { BASE_VIEWS, GRANTS, MENU_LABEL, type Menu, type View, PART_COLOR } from "./domain";
import { arrowNav } from "./lib/arrowNav";
import { sweepKeep } from "./lib/draft";
import { moveTo, useDragOrder } from "./lib/dragOrder";
import { SessionProvider, useSession } from "./lib/session";

export default function App() {
  useEffect(() => {
    sweepKeep();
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
  `rounded-md px-2.5 py-1.5 text-[15px] font-medium max-[1860px]:px-1.5 max-[1560px]:text-[14px] max-[1560px]:px-1 transition-colors ${isActive ? "bg-[#10263A] text-white" : "text-[#3B5566] hover:bg-white hover:text-[#10263A]"}`;

const PATH: Record<Menu, string> = { report: "/report", schedule: "/schedule", leave: "/leave", journal: "/journal", history: "/history", jobs: "/jobs", noshow: "/noshow", admin: "/admin", stats: "/admin/stats", analysis: "/admin/analysis", excel: "/admin/excel", settings: "/admin/settings" };
const guard = (p: string): Menu | undefined => (Object.keys(PATH) as Menu[]).filter(k => p === PATH[k] || p.startsWith(`${PATH[k]}/`)).sort((a, b) => PATH[b].length - PATH[a].length)[0];

/** 위쪽 메뉴. 모두에게 다 보이고, 권한이 없는 것은 흐리게 한다. 끌어서(또는 Shift+←→) 순서를 바꾸면 이 사람의 순서로 저장된다. 두 번 누르거나 F2 로 글씨 색을 정한다. */
function MenuBar({ allowed }: { allowed: (k: Menu) => boolean }) {
  const { menu, menuColors, saveMenu, saveMenuColor, grants } = useSession(), given = (k: Menu) => GRANTS.filter(g => g.menu === k && grants.includes(g.key)).map(g => g.label);
  const { order, movingKey, box, bind } = useDragOrder(menu, saveMenu);
  const [paint, setPaint] = useState<{ k: Menu; left: number; top: number } | null>(null);
  const paintAt = (k: Menu, el: Element) => { const r = el.getBoundingClientRect(); setPaint({ k, left: r.left, top: r.bottom + 6 }); };
  const closePaint = useCallback(() => setPaint(null), []);
  const tip = "끌어서 순서를 바꾸고, 두 번 눌러 글씨 색을 정할 수 있어요";
  return (
    <div className="flex min-w-0 items-center gap-x-2 max-[1460px]:flex-col max-[1460px]:items-end">
    <nav {...box} className="flex flex-wrap gap-0.5 rounded-lg bg-[#EFF5FA] px-1 py-[3px]" aria-label="메뉴">
      {order.map((k, i) => (
        <NavLink key={k} to={PATH[k]} end={k === "admin"} title={!allowed(k) ? NO_ACCESS : given(k).length ? `권한자: ${given(k).join(", ")}\n${tip}` : tip} draggable={false}
          className={s => `relative touch-none select-none ${link(s)} ${allowed(k) || s.isActive ? "" : "opacity-55"} ${movingKey === k ? "cursor-grabbing opacity-60 outline-2 outline-dashed outline-[#0E6B78]" : ""}`}
          style={s => { const c = menuColors[k]; return c ? { color: menuInk(c), fontWeight: 700, ...(s.isActive ? { background: "#fff", boxShadow: "0 0 0 2px #10263A" } : {}) } : undefined; }}
          {...bind(k)} onDoubleClick={e => { e.preventDefault(); paintAt(k, e.currentTarget); }}
          onKeyDown={e => {
            if (e.key === "F2") { e.preventDefault(); paintAt(k, e.currentTarget); return; }
            const to = e.shiftKey && (e.key === "ArrowLeft" ? order[i - 1] : e.key === "ArrowRight" ? order[i + 1] : undefined);
            if (to) { e.preventDefault(); saveMenu(moveTo(menu, k, to)); }
          }}>{MENU_LABEL[k]}{allowed(k) && given(k).length > 0 && <span className="pointer-events-none absolute -top-2 right-0 rounded bg-[#FFE3A3] px-1 text-[10px] font-bold leading-[14px] text-[#7A5200] shadow-[0_0_0_1px_#E3BE62]">권한자</span>}</NavLink>
      ))}
      {paint && <MenuColor key={paint.k} menu={paint.k} color={menuColors[paint.k] ?? ""} left={paint.left} top={paint.top} onPick={c => saveMenuColor(paint.k, c)} onClose={closePaint} />}
    </nav>
    <p className="w-[5.2rem] shrink-0 text-[11px] leading-[13px] text-[#7C93A2] [word-break:keep-all] max-[1560px]:w-[4.8rem] max-[1560px]:text-[10px] max-[1560px]:leading-[12px] max-[1460px]:mt-0.5 max-[1460px]:w-auto max-[1460px]:text-[11px] min-[1860px]:w-auto">드래그해서 메뉴의 위치를 옮길 수 있습니다</p>
    </div>
  );
}

const NO_ACCESS = "이 항목에 대한 권한이 없습니다. 필요시 팀장에게 문의하세요";
/** 권한이 없는 메뉴. 안내만 보이고 자료는 읽지 않는다(서버도 막는다). */
function NoAccess({ menu }: { menu: Menu }) {
  return (
    <main className="mx-auto grid max-w-xl justify-items-center gap-3 px-4 py-24 text-center">
      <svg aria-hidden viewBox="0 0 24 24" className="h-12 w-12" fill="none" stroke="#7C93A2" strokeWidth="1.6"><rect x="5" y="10.5" width="14" height="9.5" rx="2" /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5M12 14.2v2.4" strokeLinecap="round" /></svg>
      <h1 className="text-[20px] font-bold tracking-[-0.02em]">{MENU_LABEL[menu]}</h1>
      <p role="alert" className="text-[16px] text-[#3B5566] [word-break:keep-all]">{NO_ACCESS}</p>
    </main>
  );
}

function Shell() {
  const { me, admin, leader, views, can, loading, logout, skipPin } = useSession();
  const loc = useLocation();
  const { leave, dialog } = useLeaveGuard(logout);
  const p = loc.pathname;
  if (loading) return <div className="min-h-screen bg-[#F2F6F8]" />;
  if (!me) return p === "/" ? <Outlet /> : <Navigate to="/" replace />;
  const allowed = (k: Menu) => k === "history" || k === "jobs" || can(k);
  // 처음 여는 화면. 일일 보고를 뺀 사람은 볼 수 있는 첫 메뉴로 간다.
  const home = PATH[leader ? "admin" : (Object.keys(PATH) as Menu[]).find(allowed) ?? "history"];
  if (p === "/") return <Navigate to={home} replace />;
  if (me.must_change && !skipPin && p !== "/account") return <Navigate to="/account" replace />;
  const here = guard(p);
  const denied = !!here && !allowed(here);

  return (
    <div className="min-h-screen bg-[#F2F6F8] text-[#10263A]">
      <header className="sticky top-0 z-30 border-b border-[#DCE5EA] bg-white print:hidden">
        <div className="h-[3px] bg-[linear-gradient(90deg,#C8102E,#E5487A_45%,#10263A)]" />
        <div className="mx-auto flex max-w-[1600px] min-[1860px]:max-w-[1880px] flex-wrap items-center gap-x-4 gap-y-1.5 px-4 pb-1 pt-2 max-[1380px]:gap-x-2.5">
          <NavLink to={home} className="flex shrink-0 items-center gap-3 border-r border-[#C9D6DE] pr-5 mr-2 max-[1380px]:mr-1 max-[1380px]:gap-2 max-[1380px]:pr-3 max-[1320px]:pr-2" aria-label={content.title}>
            <img src="/hallym-mark.png" alt="" width={57} height={28} className="h-[26px] w-auto max-[1320px]:h-[20px]" />
            <span className="whitespace-nowrap text-[16px] font-bold leading-[23px] tracking-[-0.02em] max-[1320px]:text-[14px] max-[1320px]:tracking-[-0.04em]">{content.head}</span>
          </NavLink>
          <MenuBar allowed={allowed} />
          <div className="ml-auto flex items-center gap-3 text-sm">
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ background: PART_COLOR[me.part] }} />
              <b className="font-semibold">{me.name}</b>
              <span className="text-[#6B8392] max-[1900px]:hidden">{leader ? (me.name === "팀장" ? "" : "팀장") : admin ? `${me.part} · 위임 관리자` : views.some(k => !(BASE_VIEWS as readonly View[]).includes(k)) ? `${me.part} · 보기 권한` : me.part}</span>
            </span>
            <NavLink to="/account" className="text-[#5B7180] hover:text-[#10263A]">비밀번호</NavLink>
            <button onClick={leave} className="rounded-md border border-[#C9D6DE] px-3 py-1 hover:bg-[#EEF3F6]">로그아웃</button>
          </div>
        </div>
      </header>
      {denied ? <NoAccess menu={here} /> : <Outlet />}
      {dialog}
      {leader ? <><LeaderNews key={me.id} memberId={me.id} /><SaturdayAlert /><NewYear /></> : <AccessNews key={me.id} />}
    </div>
  );
}
