import FillRule from "../../components/FillRule";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";
import NumField from "../../components/NumField";
import { inputCls } from "../../components/fields";
import { type BoardItem, type Config, isHidden, MAX_BOARD_ITEMS, LEADER_MENUS, type LeaderMenu, type CustomItem, DUE, FILL_KEYS, type FillKey, isDoer, itemLabel, GRANTS, INCIDENT_KINDS, MENU_HELP, MENU_LABEL, VIEW_MENUS, type View, type Views, viewsOf, ITEM_KEYS, ITEM_LABEL, ITEM_NO, OPEN_ROWS, OPEN_ROW_LABEL, openRowsOf, OTHER, rxDaysOf, type Fee, personColors, type RxGroup, type Member, PARTS, PART_COLOR, type Weights, dateKo, mergeConfig } from "../../domain";
import ColorChart from "../../components/ColorChart";
import FeeExcel from "../../components/FeeExcel";
import FeeTable from "../../components/FeeTable";
import GoogleSetting from "../../components/GoogleSetting";
import { api } from "../../lib/api";
import { readKeep, useDraft, writeKeep } from "../../lib/draft";
import { newId } from "../../lib/id";
import { useSession } from "../../lib/session";
import SatAlertSetting from "../../components/SatAlertSetting";
import SameMarkSetting from "../../components/SameMarkSetting";
import EquipTable from "../../components/EquipTable";
import type { DischargeStat, StayStat } from "../../stay";

type Delegation = { id: number; member_id: number; name: string; start_date: string; end_date: string | null; created_at: string; revoked_at: string | null };
const btn = "rounded-md border border-[#C9D6DE] bg-white px-3 py-2 text-[15px] hover:border-[#0E6B78]";
const primary = "rounded-md bg-[#0E6B78] px-5 py-2.5 font-semibold text-white disabled:opacity-50";

/** 치료항목 목록이 바뀔 때 「BID 1회만」 표시도 따라간다(이름을 고친 항목은 새 이름으로). */
function withItems(g: RxGroup, items: string[]): RxGroup {
  const diff = items.length === g.items.length ? items.flatMap((x, i) => (x === g.items[i] ? [] : [i])) : [];
  const once = diff.length === 1 ? g.once.map(x => (x === g.items[diff[0]] ? items[diff[0]] : x)) : g.once;
  return { ...g, items, once: once.filter(x => x === OTHER || items.includes(x)) };
}

/** 치료 구분이나 항목 하나의 이름을 고치면 적어 둔 풀네임·코드·금액도 새 이름으로 옮긴다. */
function moveFees(fees: Fee[], was: RxGroup, now: RxGroup): Fee[] {
  const at = was.items.length === now.items.length ? was.items.flatMap((x, i) => (x === now.items[i] ? [] : [i])) : [];
  const from = at.length === 1 ? was.items[at[0]] : "", to = at.length === 1 ? now.items[at[0]] : "";
  if (was.name === now.name && !from) return fees;
  return fees.map(f => (f.group === was.name ? { ...f, group: now.name, name: from && f.name === from ? to : f.name } : f));
}
/** 메뉴 보기와 따로 주는 권한. need 는 먼저 볼 수 있어야 하는 메뉴. */

const FOLDS = ["members", "colors", "delegate", "views", "leaves", "board", "boarditems", "open", "google", "lists", "rx", "bid", "fees", "weights", "items", "lunch", "satalert", "samemark"];
/** 제목을 눌러 접고 펴는 칸. 접어도 적던 내용은 남는다. */
function Fold({ id, title, open, onToggle, locked, children }: { id: string; title: string; open: string[]; onToggle: (id: string) => void; /** 읽기만 한다 */ locked: boolean; children: ReactNode }) {
  const on = open.includes(id);
  return (
    <section id={id} className="scroll-mt-20 rounded-lg bg-white shadow-[0_0_0_1px_#DCE5EA]">
      <h2><button type="button" aria-expanded={on} aria-controls={`${id}-body`} onClick={() => onToggle(id)} className="flex w-full items-center justify-between gap-3 rounded-lg px-5 py-3 text-left text-[18px] font-semibold hover:bg-[#F4F9FA] sm:px-6">
        {title}<span aria-hidden className={`text-[13px] text-[#5B7180] ${on ? "rotate-180" : ""}`}>▼</span>
      </button></h2>
      <div id={`${id}-body`} hidden={!on} className="px-5 pb-5 sm:px-6"><fieldset disabled={locked} className={`min-w-0 ${locked ? "pointer-events-none" : ""}`}>{children}</fieldset></div>
    </section>
  );
}

const stayCard = (on: boolean) => `rounded-lg border p-3 ${on ? "border-[#0E6B78] bg-[#F0F7F8] shadow-[inset_0_0_0_1px_#0E6B78]" : "border-[#C9D6DE] bg-white"}`;
export default function Settings() {
  const { me, leader, today, refresh, ui, saveUi, setConfig: setSessionConfig } = useSession(), id = me?.id ?? 0;
  const [stay, setStay] = useState<(StayStat & { rx: DischargeStat }) | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [dels, setDels] = useState<Delegation[]>([]);
  const [cfg, setCfg] = useState<Config | null>(null);
  const [cfgDirty, setCfgDirty] = useState(false);
  // 저장된 설정. 아직 저장하지 않은 것은 이것과 다른 부분만 브라우저에 적어 두고, 다시 열면 되살린다.
  const savedCfg = useRef<Config | null>(null);
  const [restored, setRestored] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [newMember, setNewMember] = useDraft("new-member", { name: "", part: PARTS[0] as string });
  const [newDel, setNewDel] = useState({ memberId: 0, start: today, end: today, permanent: false });
  const [views, setViews] = useState<Views>({});
  const [grants, setGrants] = useState<Record<string, number[]>>({});
  const [painting, setPainting] = useState(0);
  // 보기 권한 표의 메뉴 이름을 가리키면 나오는 설명. 표가 옆으로 넘쳐도 잘리지 않게 화면 기준으로 띄운다.
  const [tip, setTip] = useState<{ text: string; left: number; top: number } | null>(null);
  const tipFor = (text: string) => {
    const show = (e: { currentTarget: Element }) => { const r = e.currentTarget.getBoundingClientRect(); setTip({ text, left: Math.min(window.innerWidth - 136, Math.max(136, r.left + r.width / 2)), top: r.top - 6 }); };
    return { tabIndex: 0, "aria-describedby": "view-tip", onPointerEnter: show, onPointerLeave: () => setTip(null), onFocus: show, onBlur: () => setTip(null) };
  };

  // 전체 휴가수: 적던 글자. 칸을 벗어나면 저장한다.
  const [totals, setTotals] = useState<Record<string, string>>({}), savedTotals = useRef<Record<string, number>>({});

  const load = useCallback(async () => {
    const r = await api<{ members: Member[]; config: Config; delegations: Delegation[]; views: Views; leaveTotals: Record<string, number>; grants: Record<string, number[]>; stay: StayStat & { rx: DischargeStat } }>("/api/admin/settings");
    savedTotals.current = r.leaveTotals; setTotals(Object.fromEntries(Object.entries(r.leaveTotals).map(([id, n]) => [id, String(n)])));
    setMembers(r.members); setDels(r.delegations); setViews(r.views); setGrants(r.grants);
    setStay(r.stay);
    if (savedCfg.current) return;
    const own = savedCfg.current = mergeConfig(r.config), kept = leader ? readKeep<Partial<Config>>(id, "settings") : null;
    setCfg(kept ? mergeConfig({ ...own, ...kept }) : own); setCfgDirty(!!kept); setRestored(!!kept);
  }, [id, leader]);
  useEffect(() => { load().catch(e => setMsg({ error: e.message })); }, [load]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg({});
    try { await fn(); setMsg({ ok }); await load(); } catch (e) { setMsg({ error: (e as Error).message }); }
  };
  /** 저장된 설정과 달라진 칸만 */
  const changed = (c: Config): Partial<Config> => {
    const own = savedCfg.current as unknown as Record<string, unknown>;
    return Object.fromEntries(Object.entries(c).filter(([k, v]) => k !== "stayAuto" && k !== "stayRx" && JSON.stringify(v) !== JSON.stringify(own?.[k])));
  };
  const patchCfg = (c: Config) => {
    setCfg(c); setCfgDirty(true);
    const diff = changed(c);
    writeKeep(id, "settings", Object.keys(diff).length ? diff : null);
  };
  // 평가 점수와 평균 반영은 「설정 저장」을 누르지 않아도 고친 뒤 잠시 있으면 저장한다(현황판에 바로 반영). 다른 칸은 그대로 저장을 기다린다.
  const cfgNow = useRef<Config | null>(null), scoreTimer = useRef(0), [scoreMsg, setScoreMsg] = useState("");
  cfgNow.current = cfg;
  const saveScores = useCallback(async () => {
    window.clearTimeout(scoreTimer.current); scoreTimer.current = 0;
    const c = cfgNow.current;
    if (!c || !savedCfg.current) return;
    try {
      const { config: r } = await api<{ config: Config }>("/api/admin/config", { method: "PUT", json: { config: { weights: c.weights, roomFill: c.roomFill, fillWho: c.fillWho } } });
      savedCfg.current = { ...savedCfg.current, weights: r.weights, roomFill: r.roomFill, fillWho: r.fillWho };
      const own = savedCfg.current as unknown as Record<string, unknown>, left = Object.fromEntries(Object.entries(cfgNow.current ?? c).filter(([k, v]) => k !== "stayAuto" && k !== "stayRx" && JSON.stringify(v) !== JSON.stringify(own[k])));
      writeKeep(id, "settings", Object.keys(left).length ? left : null);
      setSessionConfig(r); setCfgDirty(Object.keys(left).length > 0); setScoreMsg("저장했어요. 현황판에 바로 반영돼요.");
    } catch (e) { setCfgDirty(true); setScoreMsg(`저장하지 못했어요: ${(e as Error).message}`); }
  }, [id, setSessionConfig]);
  // 저장하기 전에 다른 메뉴로 가면 그때 저장한다.
  useEffect(() => () => { if (scoreTimer.current) saveScores(); }, [saveScores]);
  const patchScores = (c: Config) => {
    const dirty = cfgDirty;
    patchCfg(c); setCfgDirty(dirty); setScoreMsg("저장하는 중…"); cfgNow.current = c;
    window.clearTimeout(scoreTimer.current); scoreTimer.current = window.setTimeout(saveScores, 700);
  };
  const dropCfg = () => { writeKeep(id, "settings", null); setCfg(savedCfg.current); setCfgDirty(false); setRestored(false); };
  const saveCfg = () => run(async () => {
    const r = await api<{ config: Config }>("/api/admin/config", { method: "PUT", json: { config: cfg ? changed(cfg) : {} } });
    savedCfg.current = mergeConfig(r.config); writeKeep(id, "settings", null);
    setCfg(r.config); setSessionConfig(r.config); setCfgDirty(false); setRestored(false);
  }, "설정을 저장했어요");

  // 펴 둔 칸을 기억해 다음에(다른 PC 에서도) 그대로 연다. 다른 화면에서 한 부분으로 바로 온 경우(#google)는 그 칸도 편다.
  const [open, setOpenState] = useState<string[]>(() => {
    const list = ui.settingsOpen ?? [];
    const hash = location.hash.slice(1);
    return FOLDS.includes(hash) && !list.includes(hash) ? [...list, hash] : list;
  });
  const setOpen = (list: string[]) => { setOpenState(list); saveUi({ settingsOpen: list }); };
  const fold = { open, locked: !leader, onToggle: (id: string) => setOpen(open.includes(id) ? open.filter(x => x !== id) : [...open, id]) };
  const ready = !!cfg;
  // 새해 안내처럼 다른 곳에서 한 칸으로 보내면(#fees) 설정을 이미 보고 있어도 그 칸을 펴고 그리로 간다.
  const { hash, key } = useLocation();
  useEffect(() => {
    const id = hash.slice(1);
    if (!ready || !id) return;
    if (FOLDS.includes(id)) setOpenState(l => (l.includes(id) ? l : [...l, id]));
    const t = window.setTimeout(() => document.getElementById(id)?.scrollIntoView(), 0);
    return () => window.clearTimeout(t);
  }, [ready, hash, key]);

  if (!cfg) return <main className="p-8 text-[#5B7180]">불러오는 중…</main>;
  const colors = personColors(members, cfg.personColors);
  const saveColor = (id: number, color: string) => run(async () => {
    const r = await api<{ config: Config }>(`/api/admin/person-color/${id}`, { method: "PUT", json: { color } });
    setCfg(c => c && { ...c, personColors: r.config.personColors }); setSessionConfig(r.config);
  }, `${members.find(m => m.id === id)?.name}님의 이름 색을 ${color ? "바꿨어요" : "처음 색으로 돌렸어요"}`);
  const w = cfg.weights, rxAuto = stay?.rx.days ?? 0;
  const setW = (k: keyof Weights, v: number) => { if (w[k] !== v) patchScores({ ...cfg, weights: { ...w, [k]: v } }); };
  const staff = members.filter(m => m.role !== "leader");
  const active = (d: Delegation) => !d.revoked_at && d.start_date <= today && (!d.end_date || d.end_date >= today);

  const togglePart = (p: string, k: string) => { const l = cfg.partHidden[p] ?? []; patchCfg({ ...cfg, partHidden: { ...cfg.partHidden, [p]: l.includes(k) ? l.filter(x => x !== k) : [...l, k] } }); };
  /** 항목 하나를 치료실마다 보이거나 감춘다. 모두 감춘 항목이면 누를 수 없다. */
  const partButtons = (k: string, name: string) => (
    <span role="group" aria-label={`${name} 치료실별 보이기`} className="inline-flex overflow-hidden rounded-md border border-[#C9D6DE] sm:ml-auto">
      {PARTS.map(p => {
        const on = !isHidden(cfg, k, p);
        return <button key={p} type="button" disabled={cfg.hidden.includes(k)} aria-pressed={on} onClick={() => togglePart(p, k)} title={on ? `누르면 ${p}의 보고에서 감춰요` : `누르면 ${p}의 보고에 다시 보여요`}
          className={`border-l border-[#C9D6DE] px-2.5 py-1 text-sm first:border-l-0 disabled:cursor-not-allowed ${on ? "bg-[#E3F0F2] font-semibold text-[#0B5862]" : "bg-white text-[#8A9BA7] line-through"}`}>{p}</button>;
      })}
    </span>
  );
  /** 치료실 평균 반영·미반영 */
  const fillButtons = (k: FillKey) => (
    <span role="radiogroup" aria-label={`${itemLabel(cfg, k)} 평균 넣기`} className="inline-flex overflow-hidden rounded-md border border-[#C9D6DE]">
      {([[true, "반영"], [false, "미반영"]] as const).map(([on, label]) => (
        <button key={label} type="button" role="radio" aria-checked={cfg.roomFill[k] === on} onClick={() => cfg.roomFill[k] !== on && patchScores({ ...cfg, roomFill: { ...cfg.roomFill, [k]: on } })}
          className={`border-l border-[#C9D6DE] px-3.5 py-1 text-[14px] font-semibold first:border-l-0 ${cfg.roomFill[k] === on ? (on ? "bg-[#0E6B78] text-white" : "bg-[#5B7180] text-white") : "bg-white text-[#5B7180] hover:bg-[#EEF3F6]"}`}>{label}</button>
      ))}
    </span>
  );
  /** 항목을 맡은 사람 고르기. 누르는 순간의 명단에서 한 사람을 넣거나 뺀다. */
  const whoChips = (k: FillKey) => {
    const team = members.filter(m => m.active), on = team.filter(m => isDoer(cfg, k, m)).map(m => m.id);
    return (
      <div role="group" aria-label={`${itemLabel(cfg, k)} 맡은 사람`} className="mt-1.5 flex flex-wrap items-center gap-1.5">
        {team.map(m => {
          const picked = on.includes(m.id);
          return <button key={m.id} type="button" aria-pressed={picked} title={m.part} onClick={() => patchScores({ ...cfg, fillWho: { ...cfg.fillWho, [k]: picked ? on.filter(x => x !== m.id) : [...on, m.id] } })}
            className={`rounded-full border px-2.5 py-0.5 text-[14px] ${picked ? "border-[#0E6B78] bg-[#0E6B78] font-semibold text-white" : "border-[#C9D6DE] bg-white text-[#5B7180] hover:border-[#0E6B78]"}`}>{picked && "✓ "}{m.name}</button>;
        })}
        {!on.length && k !== "lunch" && <span className="text-[13px] text-[#A42A22]">맡은 사람이 없어 평균을 내지 않아요.</span>}
      </div>
    );
  };
  const toggleHidden = (k: string) => patchCfg({ ...cfg, hidden: cfg.hidden.includes(k) ? cfg.hidden.filter(x => x !== k) : [...cfg.hidden, k] });
  const hideBtn = (h: boolean) => `rounded-md border px-3 py-1 text-sm ${h ? "border-[#0E6B78] bg-[#E3F0F2] font-semibold text-[#0B5862]" : "border-[#C9D6DE] bg-white text-[#3B5566] hover:border-[#0E6B78]"}`;
  const numInput = (value: number, onChange: (n: number) => void, label: string, step = 0.1) => <NumField value={value} onChange={onChange} label={label} step={step} />;

  return (
    <main className="mx-auto grid max-w-5xl grid-cols-[minmax(0,1fr)] gap-2.5 px-4 py-6 pb-28 sm:px-6">
      <div>
        <h1 className="text-[26px] font-bold tracking-[-0.02em]">관리자 설정</h1>
        <p className="mt-1 text-[15px] text-[#5B7180]">{leader ? "팀원, 보고 항목, 수가, 점수 기준을 정해요. 팀장만 바꿀 수 있어요." : "보기만 할 수 있어요. 바꾸는 것은 팀장만 해요."} 제목을 누르면 펴지고, 펴 둔 것은 다음에도 펴져 있어요.</p>
        <div className="mt-2 flex gap-2 text-[14px]">
          <button type="button" onClick={() => setOpen(FOLDS)} className="rounded-md border border-[#C9D6DE] bg-white px-2.5 py-1 hover:border-[#0E6B78]">모두 펴기</button>
          <button type="button" onClick={() => setOpen([])} className="rounded-md border border-[#C9D6DE] bg-white px-2.5 py-1 hover:border-[#0E6B78]">모두 접기</button>
        </div>
      </div>
      {msg.error && <p role="alert" className="rounded-md bg-[#FDECEA] px-4 py-3 text-[#A42A22]">{msg.error}</p>}
      {msg.ok && <p className="rounded-md bg-[#E4F4EC] px-4 py-3 text-[#0B6B4F]">{msg.ok}</p>}

      <Fold id="members" title="팀원 관리" {...fold}>
        <p className="mt-1 text-sm text-[#5B7180]">비밀번호를 초기화하면 0000으로 돌아가고, 다음 로그인 때 새 번호를 정하게 돼요.</p>
        <div className="mt-4 grid gap-2">
          {members.map(m => (
            <MemberRow key={`${m.id}-${m.name}-${m.part}-${m.active}`} m={m}
              onSave={(name, part) => run(() => api(`/api/admin/members/${m.id}`, { method: "PATCH", json: { name, part } }).then(() => (m.id === me?.id ? refresh() : undefined)), `${name}님 정보를 바꿨어요`)}
              onToggle={() => {
                if (m.active && !confirm(`${m.name}님을 명단에서 뺄까요? 지난 보고는 그대로 남아요.`)) return;
                run(() => api(`/api/admin/members/${m.id}`, { method: "PATCH", json: { active: !m.active } }), m.active ? `${m.name}님을 명단에서 뺐어요` : `${m.name}님을 다시 넣었어요`);
              }}
              onReset={() => confirm(`${m.name}님 비밀번호를 0000으로 초기화할까요?`) && run(() => api(`/api/admin/members/${m.id}/reset-pin`, { method: "POST" }), `${m.name}님 비밀번호를 0000으로 초기화했어요`)} />
          ))}
        </div>
        <form className="mt-4 flex flex-wrap gap-2 border-t border-[#E6ECF0] pt-4" onSubmit={e => {
          e.preventDefault();
          run(() => api("/api/admin/members", { method: "POST", json: newMember }), `${newMember.name}님을 추가했어요`).then(() => setNewMember({ ...newMember, name: "" }));
        }}>
          <input aria-label="새 팀원 이름" placeholder="새 팀원 이름" value={newMember.name} onChange={e => setNewMember({ ...newMember, name: e.target.value })} className={`${inputCls} w-40`} />
          <select aria-label="새 팀원 파트" value={newMember.part} onChange={e => setNewMember({ ...newMember, part: e.target.value })} className={`${inputCls} w-36`}>
            {PARTS.map(p => <option key={p}>{p}</option>)}
          </select>
          <button disabled={!newMember.name.trim()} className={primary}>팀원 추가</button>
        </form>
      </Fold>

      <Fold id="colors" title="직원 이름 색" {...fold}>
        <p className="mt-1 text-sm text-[#5B7180]">이름을 누르고 색상표에서 고르면 바로 저장돼요. 휴가 달력과 통계의 개인별 그래프에 이 색으로 나와요.</p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {members.filter(m => m.active).map(m => {
            const color = colors.get(m.id)!;
            return <button key={m.id} type="button" aria-expanded={painting === m.id} onClick={() => setPainting(p => (p === m.id ? 0 : m.id))} style={{ background: `color-mix(in srgb, ${color} 13%, white)`, color: `color-mix(in srgb, ${color} 82%, black)`, borderColor: color }}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[15px] font-semibold ${painting === m.id ? "outline-2 outline-[#10263A]" : ""}`}><span className="h-3 w-3 rounded-full" style={{ background: color }} />{m.name}</button>;
          })}
        </div>
        {painting > 0 && colors.has(painting) && (
          <div className="mt-3 grid gap-2">
            <ColorChart value={colors.get(painting)!} onPick={c => saveColor(painting, c)} />
            {cfg.personColors[painting] && <button type="button" onClick={() => saveColor(painting, "")} className="justify-self-start rounded-md border border-[#C9D6DE] bg-white px-2.5 py-1 text-[14px] hover:border-[#0E6B78]">처음 색으로</button>}
          </div>
        )}
      </Fold>

      <Fold id="delegate" title="팀장 권한 위임" {...fold}>
        <p className="mt-1 text-sm text-[#5B7180]">위임받은 사람은 그 기간에만 현황판·통계·엑셀을 쓸 수 있어요. 설정은 팀장만 바꿔요.</p>
        <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={e => {
          e.preventDefault();
          run(() => api("/api/admin/delegations", { method: "POST", json: { memberId: newDel.memberId, start: newDel.start, end: newDel.permanent ? null : newDel.end } }), "권한을 위임했어요");
        }}>
          <label className="grid gap-1 text-sm font-medium">위임할 사람
            <select value={newDel.memberId} onChange={e => setNewDel({ ...newDel, memberId: Number(e.target.value) })} className={`${inputCls} w-44`}>
              <option value={0}>고르기</option>
              {staff.filter(m => m.active).map(m => <option key={m.id} value={m.id}>{m.name} ({m.part})</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-sm font-medium">시작일<input type="date" value={newDel.start} onChange={e => setNewDel({ ...newDel, start: e.target.value })} className={inputCls} /></label>
          {!newDel.permanent && <label className="grid gap-1 text-sm font-medium">종료일<input type="date" value={newDel.end} min={newDel.start} onChange={e => setNewDel({ ...newDel, end: e.target.value })} className={inputCls} /></label>}
          <label className="flex items-center gap-2 py-2.5 text-[15px]"><input type="checkbox" checked={newDel.permanent} onChange={e => setNewDel({ ...newDel, permanent: e.target.checked })} className="h-4 w-4 accent-[#0E6B78]" />영구 위임</label>
          <button disabled={!newDel.memberId} className={primary}>위임하기</button>
        </form>
        {dels.length > 0 && (
          <table className="mt-5 w-full text-[15px]">
            <thead className="text-left text-sm text-[#5B7180]"><tr><th className="py-2 font-medium">이름</th><th className="font-medium">기간</th><th className="font-medium">상태</th><th /></tr></thead>
            <tbody>
              {dels.map(d => (
                <tr key={d.id} className="border-t border-[#E6ECF0]">
                  <td className="py-2.5 font-medium">{d.name}</td>
                  <td>{dateKo(d.start_date)} ~ {d.end_date ? dateKo(d.end_date) : "영구"}</td>
                  <td>{d.revoked_at ? <span className="text-[#7C93A2]">회수함</span> : active(d) ? <span className="font-semibold text-[#0B6B4F]">위임 중</span> : d.start_date > today ? "예정" : <span className="text-[#7C93A2]">끝남</span>}</td>
                  <td className="text-right">{!d.revoked_at && (!d.end_date || d.end_date >= today) && <button className={btn} onClick={() => run(() => api(`/api/admin/delegations/${d.id}`, { method: "DELETE" }), `${d.name}님의 위임을 회수했어요`)}>회수</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Fold>

      <Fold id="views" title="보기 권한" {...fold}>
        <p className="mt-1 text-sm text-[#5B7180]">메뉴 이름은 모두에게 보이고, 체크한 메뉴만 그 팀원이 열 수 있어요. 누르면 바로 저장돼요. 일일 보고와 휴가는 처음부터 켜져 있고, 끄면 그 팀원은 보고와 휴가를 넣을 수 없어요(보고를 못 내도 미제출 점수는 그대로예요). 현황판·통계·분석·엑셀·팀장일지·설정은 볼 수만 있고 고칠 수는 없어요(엑셀은 내려받기만). 전체스케줄도 처음부터 켜져 있고, 팀원은 자기 환자만 넣고 옮기고 고치고 지울 수 있어요(오늘과 앞날). 부도율관리도 처음부터 켜져 있고, 팀원도 전화번호, 엑셀, 문자, 카카오톡, 자동 문자를 쓸 수 있어요. 내 이력은 모두에게 보여요. 오른쪽 노란 칸은 고치는 권한이에요. 「모두의 스케줄 고치기」를 켜면 그 팀원은 전체스케줄에서 팀장처럼 모든 치료사의 환자를 넣고 고치고 옮기고 지울 수 있어요(지난 날짜와 엑셀 업로드도 돼요). 「휴가 메모 고치기」를 켜면 다른 사람이 「전체보기」로 쓴 메모도 고치고 지울 수 있어요(자기 메모는 누구나 쓰고 고쳐요). 「토요근무표 고치기」를 켜면 휴가 달력의 토요근무를 추가하고 지우고 옮길 수 있어요. 「대체휴가 입력하기」를 켜면 모든 팀원의 대체휴가를 보고 넣을 수 있어요. 「주시 기준 정하기」를 켜면 부도율관리에서 주시환자 기준(횟수, 비율)을 바꿀 수 있어요. 고치는 권한은 처음에 모두 꺼져 있어요. 위임받은 팀원은 위임 기간에 현황판·통계·분석·엑셀·전체스케줄·부도율관리가 늘 보여요.</p>
        <p className="mt-2 text-sm font-medium text-[#3B5566]">메뉴 이름에 커서를 대면 무엇을 하는 곳인지 보여요. 권한이 바뀐 팀원에게는 바뀐 내용이 화면에 떠요.</p>
        {tip && <p role="tooltip" id="view-tip" style={{ left: tip.left, top: tip.top }} className="pointer-events-none fixed z-50 w-64 -translate-x-1/2 -translate-y-full rounded-md bg-[#10263A] px-3 py-2 text-[14px] leading-snug text-white shadow-lg [word-break:keep-all]">{tip.text}</p>}
        <div className="mt-3 overflow-x-auto" onScroll={() => setTip(null)}>
          <table className="text-[15px]">
            <thead><tr className="border-b border-[#DCE5EA] text-[14px] text-[#5B7180]">
              <th scope="col" className="py-2 pr-6 text-left font-medium">이름</th>
              {VIEW_MENUS.map(k => <th key={k} scope="col" {...tipFor(`${MENU_LABEL[k]}: ${MENU_HELP[k]}`)} className="w-[4.7rem] cursor-help whitespace-nowrap py-2 text-center text-[13px] font-medium outline-offset-2 hover:text-[#0B5862]"><span className="border-b border-dotted border-[#9AACB8]">{MENU_LABEL[k]}</span></th>)}
              {GRANTS.map(g => <th key={g.key} scope="col" {...tipFor(`${g.label}: ${g.help}`)} className="w-[6rem] cursor-help border-l border-[#DCE5EA] px-1 py-2 text-center font-semibold leading-tight text-[#7A5200] [word-break:keep-all]">{g.label}</th>)}
            </tr></thead>
            <tbody>
              {staff.filter(m => m.active).map(m => (
                <tr key={m.id} className="border-b border-[#EEF2F4] last:border-b-0">
                  <th scope="row" className="py-1 whitespace-nowrap pr-6 text-left font-medium"><span className="mr-2 inline-block h-2 w-2 rounded-full align-middle" style={{ background: PART_COLOR[m.part] }} />{m.name}</th>
                  {VIEW_MENUS.map(k => {
                    const own: View[] = viewsOf(views, m.id), on = own.includes(k);
                    return (
                      <td key={k} className="p-0 text-center">
                        <label className={`mx-1 my-0.5 grid cursor-pointer place-items-center rounded-md py-2 ${on ? "bg-[#E3F0F2]" : "hover:bg-[#F4F9FA]"}`}>
                          <input type="checkbox" checked={on} aria-label={`${m.name} ${MENU_LABEL[k]} 보기`} className="h-4 w-4 accent-[#0E6B78]" onChange={() => {
                            const next = { ...views, [m.id]: on ? own.filter(x => x !== k) : [...own, k] };
                            setViews(next);
                            run(() => api("/api/admin/viewers", { method: "PUT", json: { views: next } }), `${m.name}님의 ${MENU_LABEL[k]} 보기 권한을 ${on ? "뺐어요" : "줬어요"}`);
                          }} />
                        </label>
                      </td>
                    );
                  })}
                  {GRANTS.map(g => {
                    const list = grants[g.key] ?? [], on = list.includes(m.id), seen = viewsOf(views, m.id).includes(g.menu);
                    return (
                      <td key={g.key} className="border-l border-[#DCE5EA] p-0 text-center">
                        <label title={seen ? undefined : `${MENU_LABEL[g.menu]} 보기를 먼저 켜 주세요`} className={`mx-1 my-0.5 grid place-items-center rounded-md py-2 ${seen ? "cursor-pointer" : "opacity-40"} ${on ? "bg-[#FFF4DC]" : "hover:bg-[#FFFAEE]"}`}>
                          <input type="checkbox" checked={on} disabled={!seen} aria-label={`${m.name} ${g.label}`} className="h-4 w-4 accent-[#A86A00]" onChange={() => {
                            const next = on ? list.filter(x => x !== m.id) : [...list, m.id];
                            setGrants({ ...grants, [g.key]: next });
                            run(() => api(`/api/admin/grants/${g.key}`, { method: "PUT", json: { ids: next } }), `${m.name}님의 ${g.label} 권한을 ${on ? "뺐어요" : "줬어요"}`);
                          }} />
                        </label>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Fold>

      <Fold id="leaves" title="전체 휴가수" {...fold}>
        <p className="mt-1 text-sm text-[#5B7180]">한 해에 쓸 수 있는 휴가수를 적어요(0.5일 단위, 비우면 「미입력」). 칸을 벗어나거나 Enter 를 치면 바로 저장되고, 휴가 화면 위쪽의 소진율에 쓰여요. 해가 바뀌면 새 숫자로 고쳐 주세요. 팀원에게는 자기 것만 보여요.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          {members.filter(m => m.active).map(m => (
            <label key={m.id} className="flex items-center gap-2 rounded-md border border-[#C9D6DE] bg-white px-3 py-1.5 text-[15px]">
              <span className="h-2 w-2 rounded-full" style={{ background: PART_COLOR[m.part] }} />{m.name}
              <input type="number" min={0} max={366} step={0.5} inputMode="decimal" aria-label={`${m.name} 전체 휴가수`} placeholder="미입력" value={totals[m.id] ?? ""}
                onChange={e => setTotals({ ...totals, [m.id]: e.target.value })} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
                onBlur={e => {
                  const n = Number(e.target.value) || 0;
                  if (n === (savedTotals.current[m.id] ?? 0)) return;
                  if (n < 0 || n > 366) { setMsg({ error: "휴가수는 0부터 366 사이로 적어 주세요" }); return; }
                  run(() => api("/api/admin/leave-totals", { method: "PUT", json: { totals: { ...savedTotals.current, [m.id]: n } } }), `${m.name}님의 전체 휴가수를 ${n ? `${n}일로 저장했어요` : "비웠어요"}`);
                }} className={`${inputCls} w-24 py-1 text-right tabular-nums`} />일
            </label>
          ))}
        </div>
      </Fold>

      <Fold id="board" title="현황판에서 보이기" {...fold}>
        <p className="mt-1 text-sm text-[#5B7180]">체크한 사람만 현황판 표에 나와요. 빼도 그 사람의 보고와 통계·엑셀 기록은 그대로예요. 팀장은 체크돼 있어도 보고한 날에만 나와요. 체크를 바꾼 뒤에는 아래 「설정 저장」을 눌러 주세요.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          {members.filter(m => m.active).map(m => {
            const on = !cfg.boardHidden.includes(m.id);
            return (
              <label key={m.id} className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-[15px] ${on ? "border-[#0E6B78] bg-[#E3F0F2] font-semibold" : "border-[#C9D6DE] bg-white text-[#7C93A2]"}`}>
                <input type="checkbox" checked={on} className="h-4 w-4 accent-[#0E6B78]"
                  onChange={() => patchCfg({ ...cfg, boardHidden: on ? [...cfg.boardHidden, m.id] : cfg.boardHidden.filter(x => x !== m.id) })} />
                <span className="h-2 w-2 rounded-full" style={{ background: PART_COLOR[m.part] }} />{m.name}
              </label>
            );
          })}
        </div>
        <div className="mt-3 flex flex-wrap gap-2 text-[14px]">
          <button type="button" className={btn} onClick={() => patchCfg({ ...cfg, boardHidden: [] })}>모두 보이기</button>
        </div>
        <h3 className="mt-5 border-t border-[#EEF2F4] pt-4 text-[16px] font-semibold">다음 메뉴에서 팀장 보여주기</h3>
        <p className="mt-1 text-sm text-[#5B7180] [word-break:keep-all]">체크를 빼면 그 메뉴에서 팀장이 빠져요. 전체스케줄은 팀원들에게만 감춰지고 팀장 본인에게는 계속 보여요. 팀장의 보고는 그대로 남아 있어 다시 체크하면 돌아와요. 전체스케줄의 장비사용에는 함께 쓰는 장비라 팀장의 환자도 계속 나와요. 부도율관리에서 빼면 팀장 환자의 부도는 횟수와 자동 문자에서도 빠져요.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {(Object.keys(LEADER_MENUS) as LeaderMenu[]).map(k => {
            const on = cfg.leaderOn[k];
            return (
              <label key={k} className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-[15px] ${on ? "border-[#0E6B78] bg-[#E3F0F2] font-semibold" : "border-[#C9D6DE] bg-white text-[#7C93A2]"}`}>
                <input type="checkbox" checked={on} aria-label={`${LEADER_MENUS[k]}에서 팀장 보여주기`} className="h-4 w-4 accent-[#0E6B78]" onChange={() => patchCfg({ ...cfg, leaderOn: { ...cfg.leaderOn, [k]: !on } })} />{LEADER_MENUS[k]}
              </label>
            );
          })}
        </div>
      </Fold>

      <Fold id="google" title="구글 캘린더 자동 연동" {...fold}>
        <p className="mt-1 text-sm text-[#5B7180]">구글 클라이언트 ID를 한 번 넣으면, 팀장일지와 월별 중점사항을 구글 캘린더에 저절로 저장할 수 있어요. 이 프로그램이 만든 달력만 다루고 다른 개인 일정은 보지 않아요.</p>
        {leader ? <GoogleSetting /> : <p className="mt-2 text-[15px]">연동 설정은 팀장만 볼 수 있어요.</p>}
      </Fold>

      <Fold id="boarditems" title="현황판 하단 추가 항목" {...fold}>
        <p className="mt-1 text-sm text-[#5B7180] [word-break:keep-all]">현황판의 「근태확인」 아래에 줄을 더 넣어요. 당일 현황판에서 사람마다 값을 적으면 값 × 점수 배율을 총 평가 점수에 더해요. 빼는 점수는 앞에 −를 붙여 주세요. 팀원의 마감 보고에는 나오지 않아요. 바꾼 뒤 아래 「설정 저장」을 눌러 주세요.</p>
        <div className="mt-4 grid gap-1.5">
          {cfg.boardItems.map((it, i) => {
            const put = (p: Partial<BoardItem>) => patchCfg({ ...cfg, boardItems: cfg.boardItems.map((x, j) => (j === i ? { ...x, ...p } : x)) });
            return (
              <div key={it.id} className="flex flex-wrap items-center gap-2">
                <input aria-label="현황판 항목 이름" value={it.label} maxLength={40} onChange={e => put({ label: e.target.value })} className={`${inputCls} w-56 py-1.5`} />
                <span className="text-sm text-[#5B7180]">점수 배율</span>{numInput(it.weight, n => put({ weight: n }), `${it.label} 점수 배율`)}
                <button type="button" className="rounded-md border border-[#E3C3C0] px-3 py-1 text-sm text-[#A42A22] hover:bg-[#FDECEA]"
                  onClick={() => confirm(`「${it.label}」 항목을 지울까요? 지금까지 넣은 값도 현황판과 점수에서 빠져요.`) && patchCfg({ ...cfg, boardItems: cfg.boardItems.filter((_, j) => j !== i) })}>삭제</button>
              </div>
            );
          })}
          {!cfg.boardItems.length && <p className="text-sm text-[#7C93A2]">아직 추가한 항목이 없어요.</p>}
          <button type="button" disabled={cfg.boardItems.length >= MAX_BOARD_ITEMS} className={`${btn} mt-1 justify-self-start border-dashed disabled:opacity-50`}
            onClick={() => patchCfg({ ...cfg, boardItems: [...cfg.boardItems, { id: newId(), label: "새 항목", weight: 1 }] })}>+ 현황판 항목 추가</button>
        </div>
      </Fold>

      <Fold id="open" title="마감 보고에서 한 명 열어 두기" {...fold}>
        <p className="mt-1 text-sm text-[#5B7180]">체크한 항목은 그 치료사의 마감 보고에서 한 줄(환자 한 명, 기타 활동은 한 건)이 처음부터 열려 있고, 빼면 「추가」를 눌러야 열려요. 열린 줄을 비워 두면 보고에 들어가지 않아요. 토요외래는 토요일에만 열려요. 바꾼 뒤 아래 「설정 저장」을 눌러 주세요.</p>
        <div className="mt-4 overflow-x-auto">
          <table className="text-[15px]">
            <thead><tr className="border-b border-[#DCE5EA] text-[14px] text-[#5B7180]">
              <th scope="col" className="py-2 pr-6 text-left font-medium">이름</th>
              {OPEN_ROWS.map(k => <th key={k} scope="col" className="w-[6.5rem] py-2 text-center font-medium">{OPEN_ROW_LABEL[k]}</th>)}
            </tr></thead>
            <tbody>
              {members.filter(m => m.active).map(m => {
                const own = openRowsOf(cfg, m);
                return (
                  <tr key={m.id} className="border-b border-[#EEF2F4] last:border-b-0">
                    <th scope="row" className="py-1 whitespace-nowrap pr-6 text-left font-medium"><span className="mr-2 inline-block h-2 w-2 rounded-full align-middle" style={{ background: PART_COLOR[m.part] }} />{m.name}</th>
                    {OPEN_ROWS.map(k => {
                      const on = own.includes(k);
                      return <td key={k} className="p-0 text-center"><label className={`mx-1 my-0.5 grid cursor-pointer place-items-center rounded-md py-2 ${on ? "bg-[#E3F0F2]" : "hover:bg-[#F4F9FA]"}`}>
                        <input type="checkbox" checked={on} aria-label={`${m.name} ${OPEN_ROW_LABEL[k]} 열어 두기`} className="h-4 w-4 accent-[#0E6B78]"
                          onChange={() => patchCfg({ ...cfg, openRows: { ...cfg.openRows, [m.id]: on ? own.filter(x => x !== k) : [...own, k] } })} />
                      </label></td>;
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Fold>

      <Fold id="equipment" title="장비사용 (TTS)" {...fold}>
        <p className="mt-1 text-sm text-[#5B7180] [word-break:keep-all]">시작 전 보고에서 「장비」에 체크하면 전체스케줄 오른쪽의 「장비사용」에 환자 이름이 들어가요. 장비마다 쓸 사람을 골라 주세요. 한 장비를 여러 명이, 한 사람이 여러 장비를 쓸 수 있어요. 여러 장비를 쓰는 사람은 체크할 때 장비를 골라요. 아무도 정하지 않았을 때는 모두가 모든 장비를 쓸 수 있어요.</p>
        <EquipTable equipment={cfg.equipment} members={members} onChange={equipment => patchCfg({ ...cfg, equipment })} />
      </Fold>

      <Fold id="lists" title="마감 보고 선택 목록" {...fold}>
        <p className="mt-1 text-sm text-[#5B7180]">팀원이 마감 보고에서 네모 칸으로 고르는 목록이에요. 끌어서 순서를 바꾸고, 두 번 눌러 이름을 고쳐요. 끝에 「기타」 칸은 늘 붙어서 직접 적을 수 있어요.</p>
        <div className="mt-4 grid gap-4">
          {([["missedReasons", "3. 미실시 사유"], ["consultTopics", "8. 상담내용"], ["incidentItems", "10. 환자사건 사유선택"]] as const).map(([k, l]) => (
            <ChipList key={k} label={l} items={cfg[k]} onChange={list => patchCfg({ ...cfg, [k]: list })} />
          ))}
        </div>
      </Fold>

      <Fold id="rx" title="추가처방·토요외래·점심시간 치료항목" {...fold}>
        <p className="mt-1 text-sm text-[#5B7180]">팀원이 치료 구분(운동치료·작업치료·통증물리)을 누르고 그 안의 항목을 골라요. 끌어서 순서를 바꾸고, 두 번 눌러 이름을 고쳐요.</p>
        <div className="mt-4 grid gap-4">
          {cfg.rxGroups.map((g, i) => {
            const put = (p: Partial<RxGroup>) => { const next = { ...g, ...p }; patchCfg({ ...cfg, rxGroups: cfg.rxGroups.map((x, j) => (j === i ? next : x)), fees: moveFees(cfg.fees, g, next) }); };
            return (
              <div key={i} className="grid gap-2 border-t border-[#EEF2F4] pt-3 first:border-t-0 first:pt-0">
                <div className="flex items-center gap-2">
                  <input aria-label="치료 구분 이름" value={g.name} onChange={e => put({ name: e.target.value })} className={`${inputCls} w-44 font-semibold`} />
                  <button type="button" className="text-sm text-[#A42A22]" onClick={() => confirm(`「${g.name}」 구분을 통째로 지울까요?`) && patchCfg({ ...cfg, rxGroups: cfg.rxGroups.filter((_, j) => j !== i) })}>구분 삭제</button>
                </div>
                <ChipList label={`${g.name} 치료항목`} hideLabel items={g.items} onChange={items => put(withItems(g, items))} />
              </div>
            );
          })}
          <button type="button" className={`${btn} justify-self-start border-dashed`} onClick={() => patchCfg({ ...cfg, rxGroups: [...cfg.rxGroups, { name: "새 구분", items: [], once: [] }] })}>+ 치료 구분 추가</button>
        </div>
      </Fold>

      <Fold id="bid" title="BID 2회 적용 항목" {...fold}>
        <p className="mt-1 text-sm text-[#5B7180]">BID는 입원환자에게만 적용해요. 외래환자는 치료 구분과 상관없이 항목마다 하루 한 번만 세요. 체크한 항목은 BID를 누르면 2회로 세고, 체크를 뺀 항목은 BID를 눌러도 1회만 세요. 목록은 위의 추가처방 항목과 같아요. 바꾸면 지난 보고의 인원·수가·점수도 이 기준으로 다시 계산돼요.</p>
        <div className="mt-4 grid gap-3">
          {cfg.rxGroups.map((g, i) => {
            const setOnce = (once: string[]) => patchCfg({ ...cfg, rxGroups: cfg.rxGroups.map((x, j) => (j === i ? { ...x, once } : x)) });
            const all = [...g.items, OTHER];
            return (
              <div key={i} className="grid gap-2 border-t border-[#EEF2F4] pt-3 first:border-t-0 first:pt-0">
                <div className="flex items-center gap-3">
                  <p className="text-[15px] font-semibold">{g.name}</p>
                  <button type="button" className="text-sm text-[#0B5862] underline underline-offset-2" onClick={() => setOnce(g.once.length ? [] : all)}>{g.once.length ? "모두 2회" : "모두 1회"}</button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {all.map(it => {
                    const twice = !g.once.includes(it);
                    return (
                      <label key={it} className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-0.5 text-[14px] ${twice ? "border-[#8FC7A6] bg-[#EAF7EF] text-[#1F6B43]" : "border-[#C9D6DE] bg-white text-[#7C93A2]"}`}>
                        <input type="checkbox" checked={twice} aria-label={`${g.name} ${it} BID 2회 적용`} className="h-4 w-4 accent-[#0E6B78]"
                          onChange={() => setOnce(twice ? [...g.once, it] : g.once.filter(x => x !== it))} />{it}
                      </label>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </Fold>

      <Fold id="fees" title="치료항목 수가" {...fold}>
        <p className="mt-1 text-sm text-[#5B7180]">항목은 위의 「추가처방·토요외래·점심시간 치료항목」을 그대로 따라요. 풀네임, 코드, 금액을 적어 주세요. 같은 이름이라도 치료 구분마다 금액을 다르게 적을 수 있어요. 금액을 바꾸면 지난 보고의 수가도 새 금액으로 다시 계산돼요.</p>
        <fieldset className="mt-3">
          <legend className="text-[15px] font-semibold">입원환자 추가처방에 곱할 날수 <span className="ml-1 text-sm font-normal text-[#5B7180]">분석의 추가처방 금액에서 입원환자는 1일 처방금액에 고른 쪽의 날수를 곱해요. 둘 중 하나를 골라 주세요.</span></legend>
          <div className="mt-2 grid gap-2.5 lg:grid-cols-2">
            <div className={stayCard(cfg.stayMode === "visits")}>
              <div className="flex flex-wrap items-center gap-2 text-[15px]">
                <label className="inline-flex cursor-pointer items-center gap-2 font-semibold"><input type="radio" name="stay-mode" checked={cfg.stayMode === "visits"} onChange={() => patchCfg({ ...cfg, stayMode: "visits" })} className="h-[18px] w-[18px] accent-[#0E6B78]" />입원환자 평균 치료일수</label>
                <span className="inline-flex items-center gap-2"><input type="number" min={0} max={999} step={0.1} inputMode="decimal" value={cfg.stayDays || cfg.stayAuto || ""} placeholder="기록 없음" onChange={e => patchCfg({ ...cfg, stayDays: Math.min(999, Math.max(0, Number(e.target.value) || 0)) })} className={`${inputCls} w-24 py-1 text-right tabular-nums`} />일</span>
              </div>
              <p className="mt-1 text-[14px] text-[#3B5566] [word-break:keep-all]">{stay?.days ? <>업무 시작 전 보고로 계산한 값은 <b>{stay.days}일</b>이에요({dateKo(stay.from)} ~ {dateKo(stay.to)}, 입원 {stay.patients}번{stay.whole ? ", 지난해 전체" : ", 지난해 기록이 1년이 안 돼서 최초 기록일부터 최근까지"}).</> : "아직 입원환자가 적힌 시작 전 보고가 없어요. 보고가 쌓이면 자동으로 계산해 넣어요."} {cfg.stayDays ? <>지금은 팀장이 적은 <b>{cfg.stayDays}일</b>을 써요. <button type="button" onClick={() => patchCfg({ ...cfg, stayDays: 0 })} className="font-semibold text-[#0B5862] underline underline-offset-2">자동 계산값으로 되돌리기</button></> : "직접 고치면 고친 값을 쓰고, 지우면 자동 계산값으로 돌아와요."}</p>
      <p className="text-[13px] text-[#7C93A2] [word-break:keep-all]">입원환자가 치료받은 날(같은 날 여러 번은 하루)을 입원 한 번마다 세어 평균을 내요. 14일 넘게 스케줄에 없다가 다시 나오면 새로 입원한 것으로 봐요.</p>
            </div>
            <div className={stayCard(cfg.stayMode === "discharge")}>
              <div className="flex flex-wrap items-center gap-2 text-[15px]">
                <label className="inline-flex cursor-pointer items-center gap-2 font-semibold"><input type="radio" name="stay-mode" checked={cfg.stayMode === "discharge"} onChange={() => patchCfg({ ...cfg, stayMode: "discharge" })} className="h-[18px] w-[18px] accent-[#0E6B78]" />추가처방 후 퇴원일까지의 평균</label>
                <span className="inline-flex items-center gap-2"><input type="number" min={0} max={999} step={0.1} inputMode="decimal" aria-label="추가처방 후 퇴원일까지의 평균" value={rxDaysOf({ ...cfg, stayRx: rxAuto }) || ""} placeholder="기록없음"
                  onChange={e => { const n = Math.min(999, Math.max(0, Number(e.target.value) || 0)); patchCfg({ ...cfg, stayRxDays: n, stayRxFix: n > 0 && rxAuto > 0 }); }} className={`${inputCls} w-24 py-1 text-right tabular-nums`} />일</span>
              </div>
              <p className="mt-1 text-[14px] text-[#3B5566] [word-break:keep-all]">{stay?.rx.days ? <>퇴원한 환자 <b>{stay.rx.patients}명</b>의 평균이에요({dateKo(stay.from)} ~ {dateKo(stay.to)} 처방).</> : "추가처방을 받고 퇴원한 입원환자가 아직 없어요. 생기면 자동으로 계산해 넣어요."}{!!stay?.rx.open && ` 아직 입원 중인 ${stay.rx.open}명은 퇴원하면 넣어요.`} {rxAuto && cfg.stayRxFix ? <>지금은 팀장이 적은 <b>{cfg.stayRxDays}일</b>을 써요. <button type="button" onClick={() => patchCfg({ ...cfg, stayRxDays: 0, stayRxFix: false })} className="font-semibold text-[#0B5862] underline underline-offset-2">자동 계산값으로 되돌리기</button></>
                : rxAuto ? "직접 고치면 고친 값을 쓰고, 지우면 자동 계산값으로 돌아와요." : cfg.stayRxDays ? <>평균 기록이 나오기 전까지 팀장이 적은 <b>{cfg.stayRxDays}일</b>을 써요.</> : "그때까지는 직접 적은 값을, 적지 않으면 입원환자 평균 치료일수를 써요."}</p>
              <p className="text-[13px] text-[#7C93A2] [word-break:keep-all]">마감 보고의 추가처방에 나온 날부터 시작 전 보고에서 없어지기 전날까지 세요. 시작 전 보고가 있는 날만 세고(주말·공휴일은 빠져요), 담당 치료사가 보고를 내지 않은 날은 퇴원으로 보지 않아요.</p>
            </div>
          </div>
        </fieldset>
        <FeeExcel cfg={cfg} onApply={fees => patchCfg({ ...cfg, fees })} />
        <FeeTable cfg={cfg} onChange={fees => patchCfg({ ...cfg, fees })} />
      </Fold>

      <Fold id="weights" title="항목별 평가 점수" {...fold}>
        <p className="mt-1 text-sm text-[#5B7180]">건당(또는 명당) 점수예요. ▲▼ 로 0.1점씩 바꾸거나 직접 적어요. 빼는 점수는 앞에 −를 붙여 주세요. 근태는 팀장이 넣은 점수에 곱해요. 외래 추가처방은 「일수 곱하기」를 켜면 점수 × 일수예요(1점, 3일이면 3점). 「보내지 않음」은 평일에 시작 전 보고는 {DUE.start}, 마감 보고는 {DUE.end}이 되도록 없으면 적용되고, 늦게 보내도 그대로 남아요. 제때 보낸 뒤 고친 보고는 괜찮아요. 휴가인 날, 주말, 팀에서 아무도 보고하지 않은 날(공휴일), 팀장은 빼요. <b className="font-semibold text-[#0B5862]">여기서 고친 것은 「설정 저장」을 누르지 않아도 바로 저장돼 현황판에 반영돼요.</b></p>
        <p role="status" className={`mt-1 min-h-5 text-sm font-medium ${scoreMsg.startsWith("저장하지") ? "text-[#A42A22]" : "text-[#0B6B4F]"}`}>{scoreMsg}</p>
        <div className="mt-4 grid gap-x-8 gap-y-2 sm:grid-cols-2">
          {([
            ["noStart", `업무 시작 전 보고 보내지 않음(${DUE.start}에 적용함)`], ["noEnd", `업무 마감 보고 보내지 않음 (${DUE.end}에 적용함)`],
            ["schedule", "1. 스케줄 입력 칸당"], ["am830O", "2. 08:30 치료 O"], ["am830X", "2. 08:30 치료 X"], ["missed", "3. 미실시 환자 명당"],
            ["noMissed", "3. 미실시 없음 (마감 보고한 날)"], ["d3", "4. 3D 건당"], ["tetrax", "4. TETRAX 건당"], ["lunch", "5. 점심치료 명당"], ["saturday", "6. 토요외래 명당"],
            ["extra", "7. 입원환자 추가처방 명당 (BID 2명)"], ["extraOut", "7. 외래환자 추가처방 명당"], ["consult", "8. 상담 건당"], ["experience", "8. 환자경험 설명 명당"], ["praise", "9. 칭찬 건당"], ["complaint", "9. 불만 건당"],
            ...INCIDENT_KINDS.map(k => [`incident:${k}`, `10. ${k} 건당`]), ["attendance", "12. 근태 점수 배율 (수락한 기타 활동 점수 포함)"],
          ] as [keyof Weights | `incident:${string}`, string][]).map(([k, l]) => (
            <div key={k} className="flex items-center justify-between gap-3 border-b border-[#EEF2F4] py-1.5 text-[15px]">
              <span>{l}
                {k === "extraOut" && (
                  <button type="button" role="switch" aria-checked={w.extraOutDays} onClick={() => patchScores({ ...cfg, weights: { ...w, extraOutDays: !w.extraOutDays } })}
                    title="켜면 점수 × 일수, 끄면 일수와 상관없이 한 번만 더해요"
                    className={`ml-2 rounded-md border px-2 py-0.5 text-[13px] font-medium ${w.extraOutDays ? "border-[#0E6B78] bg-[#0E6B78] text-white" : "border-[#C9D6DE] bg-white text-[#3B5566] hover:border-[#0E6B78]"}`}>
                    {w.extraOutDays ? "✓ 일수 곱하기" : "일수 곱하기 꺼짐"}
                  </button>
                )}
              </span>
              {k.startsWith("incident:")
                ? numInput(w.incident[k.slice(9)] ?? 0, n => { if (w.incident[k.slice(9)] !== n) patchScores({ ...cfg, weights: { ...w, incident: { ...w.incident, [k.slice(9)]: n } } }); }, l)
                : numInput(w[k as keyof Weights] as number, n => setW(k as keyof Weights, n), l)}
            </div>
          ))}
        </div>
        <h3 className="mt-5 border-t border-[#EEF2F4] pt-4 text-[16px] font-semibold">업무자동화·점심시간 치료: 그날의 평균과 맡은 사람</h3>
        <p className="mt-1 text-sm text-[#5B7180] [word-break:keep-all]">항목을 맡은 사람을 이름을 눌러 골라요. 고르기 전에는 원래 하던 치료실의 팀원이 맡은 것으로 봐요. 맡은 사람을 바꾸면 지난 날짜의 점수도 새 기준으로 다시 계산해요. 「미반영」이면 평균을 쓰지 않고 적은 건수대로만 매겨요.</p>
        <div className="mt-3 grid gap-2">
          {FILL_KEYS.map(k => (
            <div key={k} className="rounded-md border border-[#DCE5EA] px-3 py-2 text-[15px]">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <b className="font-semibold">{itemLabel(cfg, k)}</b>
                {k === "lunch" && <span className="text-[13px] text-[#5B7180]">평소에 맡는 사람이에요. 그날 근무했는지는 마감 보고의 「당일근무」로 정해요.</span>}
                {cfg.fillWho[k] && <button type="button" onClick={() => { const fillWho = { ...cfg.fillWho }; delete fillWho[k]; patchScores({ ...cfg, fillWho }); }} className="rounded-md border border-[#C9D6DE] bg-white px-2 py-0.5 text-[13px] hover:border-[#0E6B78]">원래 치료실로 되돌리기</button>}
                <span className="ml-auto">{fillButtons(k)}</span>
              </div>
              {cfg.roomFill[k] && whoChips(k)}
            </div>
          ))}
        </div>
        <details open className="mt-3 rounded-md border border-[#DCE5EA] px-3 py-2">
          <summary className="cursor-pointer text-[15px] font-semibold">점수 기준 설명</summary>
          <div className="mt-2"><FillRule config={cfg} /></div>
        </details>
      </Fold>

      <Fold id="items" title="일일 업무보고 항목" {...fold}>
        <p className="mt-1 text-sm text-[#5B7180]">이름을 고치면 보고 화면·현황판·통계에 그 이름으로 나와요. 치료실 이름을 누르면 그 치료실의 마감 보고에서만 감추거나 다시 보이고, 「모두 감추기」는 모든 보고와 현황판·통계에서 빼요. 감춰도 지난 기록은 그대로 남아요. 바꾼 뒤 아래 「설정 저장」을 눌러 주세요.</p>
        <div className="mt-4 grid gap-1.5">
          {ITEM_KEYS.filter(k => k !== "schedule" && k !== "attendance").map(k => {
            const hidden = cfg.hidden.includes(k);
            return (
              <div key={k} className={`flex flex-wrap items-center gap-2 ${hidden ? "opacity-55" : ""}`}>
                <span className="w-6 text-right text-sm text-[#7C93A2]">{ITEM_NO[k]}</span>
                <input aria-label={`${ITEM_LABEL[k]} 이름`} value={cfg.itemLabels[k] ?? ITEM_LABEL[k]}
                  onChange={e => { const v = e.target.value; const l = { ...cfg.itemLabels }; if (!v.trim() || v === ITEM_LABEL[k]) delete l[k]; else l[k] = v; patchCfg({ ...cfg, itemLabels: l }); }}
                  className={`${inputCls} w-56 py-1.5`} />
                {cfg.itemLabels[k] && <span className="text-[13px] text-[#7C93A2]">원래 이름: {ITEM_LABEL[k]}</span>}
                {partButtons(k, cfg.itemLabels[k] ?? ITEM_LABEL[k])}
                <button type="button" onClick={() => toggleHidden(k)} className={hideBtn(hidden)}>{hidden ? "모두 다시 보이기" : "모두 감추기"}</button>
              </div>
            );
          })}
          <p className="mt-3 border-t border-[#EEF2F4] pt-3 text-[15px] font-semibold">추가한 항목</p>
          {cfg.items.map((it, i) => {
            const put = (p: Partial<CustomItem>) => patchCfg({ ...cfg, items: cfg.items.map((x, j) => (j === i ? { ...x, ...p } : x)) });
            const key = `custom:${it.id}`, hidden = cfg.hidden.includes(key);
            return (
              <div key={it.id} className={`flex flex-wrap items-center gap-2 ${hidden ? "opacity-55" : ""}`}>
                <input aria-label="항목 이름" value={it.label} onChange={e => put({ label: e.target.value })} className={`${inputCls} w-56 py-1.5`} />
                <select aria-label="입력 방식" value={it.type} onChange={e => put({ type: e.target.value as CustomItem["type"] })} className={`${inputCls} w-36 py-1.5`}>
                  <option value="ox">O/X</option><option value="number">숫자</option><option value="list">텍스트 목록</option>
                </select>
                <span className="text-sm text-[#5B7180]">점수</span>{numInput(it.weight, n => put({ weight: n }), "항목 점수")}
                {partButtons(key, it.label)}
                <button type="button" onClick={() => toggleHidden(key)} className={hideBtn(hidden)}>{hidden ? "모두 다시 보이기" : "모두 감추기"}</button>
                <button type="button" className="rounded-md border border-[#E3C3C0] px-3 py-1 text-sm text-[#A42A22] hover:bg-[#FDECEA]"
                  onClick={() => confirm(`「${it.label}」 항목을 지울까요? 이 항목에 적힌 지난 내용도 현황판에서 안 보여요.`) && patchCfg({ ...cfg, items: cfg.items.filter((_, j) => j !== i), hidden: cfg.hidden.filter(h => h !== key), partHidden: Object.fromEntries(Object.entries(cfg.partHidden).map(([p, l]) => [p, l.filter(h => h !== key)])) })}>삭제</button>
              </div>
            );
          })}
          {!cfg.items.length && <p className="text-sm text-[#7C93A2]">아직 추가한 항목이 없어요.</p>}
          <button type="button" className={`${btn} mt-1 justify-self-start border-dashed`}
            onClick={() => patchCfg({ ...cfg, items: [...cfg.items, { id: newId(), label: "새 항목", type: "number", weight: 0 }] })}>+ 보고 항목 추가</button>
        </div>
      </Fold>

      <Fold id="lunch" title="점심시간" {...fold}>
        <div className="mt-3 flex items-center gap-2">
          <input type="time" aria-label="점심 시작" value={cfg.lunch.from} onChange={e => patchCfg({ ...cfg, lunch: { ...cfg.lunch, from: e.target.value } })} className={`${inputCls} w-32`} />~
          <input type="time" aria-label="점심 끝" value={cfg.lunch.to} onChange={e => patchCfg({ ...cfg, lunch: { ...cfg.lunch, to: e.target.value } })} className={`${inputCls} w-32`} />
          <span className="text-sm text-[#5B7180]">스케줄 시간표에서 이 시간은 비워 둬요</span>
        </div>
      </Fold>

      <Fold id="satalert" title="토요일 환자 부족 알림" {...fold}>
        <SatAlertSetting value={cfg.satAlert} onChange={satAlert => patchCfg({ ...cfg, satAlert })} />
      </Fold>

      <Fold id="samemark" title="동명이인 표시" {...fold}>
        <SameMarkSetting value={cfg.sameMark} onChange={sameMark => patchCfg({ ...cfg, sameMark })} />
      </Fold>

      {cfgDirty && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-[#C9D6DE] bg-white/95 backdrop-blur">
          <div className="mx-auto flex max-w-5xl items-center gap-3 px-6 py-3">
            <span className="text-[15px] text-[#A86A00]">{restored ? "지난번에 저장하지 않고 닫은 설정을 되살렸어요. 저장해야 반영돼요." : "목록·수가·점수·항목 설정을 바꿨어요. 저장해야 반영돼요."}</span>
            <button onClick={dropCfg} className={`${btn} ml-auto`}>바꾼 것 버리기</button>
            <button onClick={saveCfg} className={primary}>설정 저장</button>
          </div>
        </div>
      )}
    </main>
  );
}

function MemberRow({ m, onSave, onToggle, onReset }: { m: Member; onSave: (name: string, part: string) => void; onToggle: () => void; onReset: () => void }) {
  const [name, setName] = useState(m.name);
  const [part, setPart] = useState<string>(m.part);
  const changed = name.trim() !== m.name || part !== m.part;
  const leader = m.role === "leader";
  return (
    <div className={`flex flex-wrap items-center gap-2 ${m.active ? "" : "opacity-55"}`}>
      <span className="h-2.5 w-2.5 rounded-full" style={{ background: PART_COLOR[part] }} />
      <input aria-label="이름" value={name} onChange={e => setName(e.target.value)} className={`${inputCls} w-36`} />
      <select aria-label={`${m.name} 치료실`} value={part} onChange={e => setPart(e.target.value)} className={`${inputCls} w-36`}>
        {PARTS.map(p => <option key={p}>{p}</option>)}
        {(leader || m.part === "관리") && <option value="관리">관리자</option>}
      </select>
      {leader && <span className="rounded-full bg-[#E3F0F2] px-2.5 py-0.5 text-[13px] font-semibold text-[#0B5862]">팀장</span>}
      {changed && <button className={primary} onClick={() => onSave(name.trim(), part)}>저장</button>}
      <button className={btn} onClick={onReset}>비밀번호 초기화</button>
      {!leader && <button className={btn} onClick={onToggle}>{m.active ? "명단에서 빼기" : "다시 넣기"}</button>}
      {!m.active && <span className="text-sm text-[#7C93A2]">빠진 팀원</span>}
    </div>
  );
}

function ChipList({ label, items, onChange, hideLabel }: { label: string; items: string[]; onChange: (v: string[]) => void; hideLabel?: boolean }) {
  const [add, setAdd] = useState("");
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [edit, setEdit] = useState<{ i: number; text: string } | null>(null);
  const push = () => {
    const t = add.trim();
    if (!t || t === "기타" || items.includes(t)) { setAdd(""); return; }
    onChange([...items, t]); setAdd("");
  };
  const move = (from: number, to: number) => {
    if (from === to || to < 0 || to >= items.length) return;
    const l = [...items]; const [x] = l.splice(from, 1); l.splice(to, 0, x); onChange(l);
  };
  const rename = () => {
    if (!edit) return;
    const t = edit.text.trim();
    if (t && t !== "기타" && !items.some((x, j) => x === t && j !== edit.i)) onChange(items.map((x, j) => (j === edit.i ? t : x)));
    setEdit(null);
  };
  return (
    <div className={hideLabel ? "" : "border-t border-[#EEF2F4] pt-3 first:border-t-0 first:pt-0"}>
      {!hideLabel && <p className="mb-2 text-[15px] font-semibold">{label}</p>}
      <div className="flex flex-wrap items-center gap-1.5">
        {items.map((it, i) => edit?.i === i ? (
          <input key={`edit-${i}`} autoFocus aria-label={`${it} 이름 고치기`} value={edit.text} onChange={e => setEdit({ i, text: e.target.value })} onBlur={rename}
            onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); rename(); } if (e.key === "Escape") setEdit(null); }}
            className={`${inputCls} w-36 py-0.5 text-[14px]`} />
        ) : (
          <span key={`${it}-${i}`} draggable title="끌어서 순서 바꾸기 · 두 번 눌러 이름 고치기"
            onDragStart={e => { setDrag(i); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", String(i)); }}
            onDragOver={e => { e.preventDefault(); if (over !== i) setOver(i); }}
            onDragLeave={() => setOver(o => (o === i ? null : o))}
            onDrop={e => { e.preventDefault(); if (drag != null) move(drag, i); setDrag(null); setOver(null); }}
            onDragEnd={() => { setDrag(null); setOver(null); }}
            onDoubleClick={() => setEdit({ i, text: it })}
            className={`inline-flex cursor-grab select-none items-center gap-1 rounded-full border py-0.5 pl-1.5 pr-1 text-[14px] active:cursor-grabbing ${drag === i ? "opacity-40" : ""} ${over === i && drag !== i ? "border-[#0E6B78] bg-[#E3F0F2] ring-2 ring-[#0E6B78]/30" : "border-[#C9D6DE] bg-[#F5F8FA]"}`}>
            <span aria-hidden className="text-[11px] leading-none text-[#9AACB8]">⋮⋮</span>
            {it}
            <button type="button" aria-label={`${it} 앞으로`} onClick={() => move(i, i - 1)} className="sr-only focus:not-sr-only">◀</button>
            <button type="button" aria-label={`${it} 뒤로`} onClick={() => move(i, i + 1)} className="sr-only focus:not-sr-only">▶</button>
            <button type="button" aria-label={`${it} 빼기`} onClick={() => onChange(items.filter((_, j) => j !== i))} className="grid h-5 w-5 place-items-center rounded-full text-[#A42A22] hover:bg-[#FDECEA]">×</button>
          </span>
        ))}
        <span className="rounded-full border border-dashed border-[#C9D6DE] px-3 py-0.5 text-[14px] text-[#7C93A2]">기타 (직접 입력)</span>
        <input aria-label={`${label} 새 항목`} placeholder="새 항목 적고 Enter" value={add} onChange={e => setAdd(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); push(); } }}
          className={`${inputCls} w-44 py-1 text-[14px]`} />
        <button type="button" onClick={push} disabled={!add.trim()} className="rounded-md border border-[#8FB0BC] px-2.5 py-1 text-[14px] text-[#0B5862] disabled:opacity-40">추가</button>
      </div>
    </div>
  );
}
