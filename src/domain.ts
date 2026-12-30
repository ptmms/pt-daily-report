// 보고 항목의 모양, 기본 설정, 점수·수가 계산. 화면과 서버가 같이 쓴다(컴포넌트를 import 하지 않는다).
import { holidayOf } from "./holidays";

export const PARTS = ["운동치료실", "통증물리실", "작업치료실"] as const;
export type Part = (typeof PARTS)[number] | "관리";
export const PART_COLOR: Record<string, string> = {
  운동치료실: "#0E6B78",
  통증물리실: "#2D5596",
  작업치료실: "#6A4C9C",
  관리: "#475569",
};

/** 사람마다 정해 둔 색(통계의 개인별 그래프, 휴가의 이름). 명단 순서대로 쓰고, 팀장은 늘 같은 색이다. */
export const PERSON_COLORS = ["#0E6B78", "#2D5596", "#6A4C9C", "#B7791F", "#2F855A", "#C0352B", "#4A5568", "#D53F8C", "#3182CE", "#805AD5"];
const LEADER_COLOR = "#10263A";
/** own: 설정에서 팀장이 고른 색(팀원 id → #rrggbb). 고르지 않은 사람은 처음 색 그대로다. */
export function personColors(members: Pick<Member, "id" | "role" | "active">[], own: Record<string, string> = {}): Map<number, string> {
  let i = 0;
  return new Map(members.filter(m => m.active !== 0).map(m => { const base = m.role === "leader" ? LEADER_COLOR : PERSON_COLORS[i++ % PERSON_COLORS.length]; return [m.id, own[m.id] ?? base]; }));
}

export const SEED_MEMBERS: { name: string; part: Part; role: "leader" | "member" }[] = [
  { name: "팀장", part: "관리", role: "leader" },
  { name: "이영민", part: "운동치료실", role: "member" },
  { name: "양은숙", part: "운동치료실", role: "member" },
  { name: "김민규", part: "운동치료실", role: "member" },
  { name: "고유진", part: "통증물리실", role: "member" },
  { name: "지용헌", part: "통증물리실", role: "member" },
  { name: "서예준", part: "통증물리실", role: "member" },
  { name: "오장환", part: "작업치료실", role: "member" },
  { name: "최성창", part: "작업치료실", role: "member" },
];
export const DEFAULT_PIN = "0000";

export type Member = { id: number; name: string; part: Part; role: "leader" | "member"; sort: number; active?: number; created_at?: string };

export const INCIDENT_KINDS = ["근접오류", "무해사건", "위해사건", "적신호사건"] as const;
export const SEVERE_INCIDENTS = ["위해사건", "적신호사건"];

export type BoardItem = { id: string; label: string; weight: number };
/** 현황판 추가 항목의 metrics 열쇠 */
export const boardKey = (id: string) => `board:${id}`;
export const MAX_BOARD_ITEMS = 30;
const cleanBoardItems = (v: unknown): BoardItem[] => {
  const seen = new Set<string>();
  return (Array.isArray(v) ? v : []).flatMap(x => {
    const id = String(x?.id ?? ""), label = String(x?.label ?? "").trim().slice(0, 40), w = Number(x?.weight);
    if (!/^[\w-]{1,60}$/.test(id) || seen.has(id)) return [];
    seen.add(id);
    return [{ id, label: label || "새 항목", weight: Number.isFinite(w) ? Math.max(-1000, Math.min(1000, w)) : 1 }];
  }).slice(0, MAX_BOARD_ITEMS);
};
export type CustomItem = { id: string; label: string; type: "ox" | "number" | "list"; weight: number };
/** 치료항목 수가. group 은 rxGroups 의 치료 구분이고, 비어 있으면 「기타」로 직접 적은 이름처럼 구분 없이 쓰는 항목이다. */
/** 장비와 그것을 쓸 치료사. 한 장비에 여러 명, 한 사람이 여러 장비를 쓸 수 있다. */
export type Equip = { id: string; name: string; users: number[] };
export const EQUIP_MAX = 8;
export type Fee = { group: string; name: string; full: string; code: string; price: number };
export type Weights = {
  schedule: number; am830O: number; am830X: number; missed: number;
  /** 추가처방: extra 는 입원(구분을 안 고른 환자 포함), extraOut 은 외래. extraOutDays 면 외래 점수에 일수를 곱한다. */
  extra: number; extraOut: number; extraOutDays: boolean;
  d3: number; tetrax: number; praise: number; complaint: number;
  incident: Record<string, number>; saturday: number; lunch: number; consult: number; experience: number; attendance: number;
  /** 보고를 안 낸 날(휴가·주말·팀 전체가 쉰 날은 빼고, 지난 날짜만) */
  noStart: number; noEnd: number;
  /** 마감 보고를 냈고 미실시 환자가 없는 날 */
  noMissed: number;
};
/** once: BID 를 눌러도 1회만 세는 항목(「기타」 포함 가능) */
export type RxGroup = { name: string; items: string[]; once: string[] };
/** 팀장일지 항목. repeat 는 이 항목을 골랐을 때 처음 채워지는 반복, row 는 「새로 적기」에서 놓인 줄(0부터 9까지). */
/** month·year 는 같은 날짜(7일)마다, monthw·yearw 는 같은 요일(첫째 월요일)마다 */
export type JournalRepeat = "" | "week" | "month" | "monthw" | "year" | "yearw";
export type JournalItem = { id: string; name: string; color: string; repeat: JournalRepeat; row: number };
export const JOURNAL_ROWS = 10;
/** 이모티콘 일지는 항목 id 가 emoji:😀 모양이다. 설정(journalEmojis)에는 화면에 놓을 이모티콘만 순서대로 둔다. */
export const EMOJI = "emoji:";
export const emojiOf = (item: string) => (item.startsWith(EMOJI) ? item.slice(EMOJI.length) : "");
const EMOJI_DEFAULT = ["⭐", "❗", "✅", "📌", "📢", "📞", "📅", "⏰", "💡", "🔧", "💊", "🏥", "🚑", "👥", "🎓", "🎉", "🎂", "💐", "🏆", "👍", "🙏", "😊", "😢", "🚫"];
/** 팀장을 보일지 따로 정하는 메뉴 */
export const LEADER_MENUS = { schedule: "전체스케줄", noshow: "부도율관리", stats: "통계", analysis: "분석" } as const;
export type LeaderMenu = keyof typeof LEADER_MENUS;
/** 토요일 환자 부족 알림에서 따로 세는 세 묶음. tx 는 치료마다 환자 한 명을 몇 명으로 세는가(SO 는 반 명). 치료를 여러 개 고른 환자는 치료마다 센다. */
export const SAT_GROUPS = [
  { key: "move", name: "운동치료", tx: { NDT: 1 }, how: "NDT" },
  { key: "pain", name: "통증물리", tx: { SO: 0.5, SS: 1, SP: 1 }, how: "SO(0.5명) + SS + SP" },
  { key: "work", name: "작업치료", tx: { Dys: 1, CCR: 1 }, how: "Dys + CCR" },
] as const satisfies readonly { key: string; name: string; tx: Record<string, number>; how: string }[];
export type SatCounts = Record<(typeof SAT_GROUPS)[number]["key"], number>;
export const satCounts = (list: Pick<Patient, "tx">[]): SatCounts =>
  Object.fromEntries(SAT_GROUPS.map(g => [g.key, list.reduce((n, p) => p.tx.reduce((k, t) => k + ((g.tx as Record<string, number>)[t] ?? 0), n), 0)])) as SatCounts;
/** 정한 수와 같거나 적은 묶음. 0 으로 정한 묶음은 보지 않는다. */
export const satLow = (min: SatCounts, n: SatCounts) => SAT_GROUPS.filter(g => min[g.key] > 0 && n[g.key] <= min[g.key]);
/**
 * 토요일 환자 부족 알림. 금요일 time 이 되면 세 묶음 가운데 하나라도 환자수가 min 과 같거나 적을 때 팀장에게 묻는다.
 * by: 세는 환자. fri 는 그 금요일의 스케줄, sat 은 다음 날 토요일의 스케줄.
 */
export type SatAlert = { on: boolean; time: string; min: SatCounts; by: "fri" | "sat" };
export const SAT_ALERT_ASK = "토요일 환자가 적습니다. 근무자를 조정하겠습니까?";
/**
 * 그날의 평균으로 점수를 고르게 하는 항목(업무자동화 3D·TETRAX, 점심시간 치료). from 은 맡은 사람(config.fillWho)을 고르기 전에 맡은 것으로 보는 치료실이고,
 * 이 항목의 「적용인원」에서 휴가자를 뺄 치료실이기도 하다(boardOff). 규칙은 meanFills 와 fillOf.
 */
export const ROOM_FILL = {
  d3: { from: ["운동치료실", "통증물리실"] },
  tetrax: { from: ["운동치료실", "통증물리실"] },
  lunch: { from: ["통증물리실"] },
} as const satisfies Record<string, { from: readonly Part[] }>;
export type FillKey = keyof typeof ROOM_FILL;
export const FILL_KEYS = Object.keys(ROOM_FILL) as FillKey[];
/** 이 항목을 맡은 사람인가. 설정에서 고르기 전에는 원래 하던 치료실(from)의 팀원이다. */
export const isDoer = (cfg: Config, k: FillKey, m: { id: number; part: string; role: string }) =>
  cfg.fillWho[k] ? cfg.fillWho[k]!.includes(m.id) : m.role !== "leader" && (ROOM_FILL[k].from as readonly string[]).includes(m.part) && !isHidden(cfg, k, m.part);
/** 현황판 「적용인원」에서 휴가자를 뺄 치료실. 업무자동화와 점심시간 치료(더보기의 점심 줄 포함)는 운동치료실과 통증물리실(전기치료)만, 나머지는 모두 뺀다. */
export const boardOff = (key: string, part: string) => !(FILL_KEYS.includes(key as FillKey) || key.startsWith("x:lunch")) || part === "운동치료실" || part === "통증물리실";
export type Config = {
  journalItems: JournalItem[];
  /** 팀장일지 처음 항목의 판(JOURNAL_V) */
  journalV: number;
  journalEmojis: string[];
  items: CustomItem[]; fees: Fee[]; weights: Weights; lunch: { from: string; to: string };
  missedReasons: string[]; lunchItems: string[]; consultTopics: string[]; incidentItems: string[];
  /** 추가처방·토요외래·점심시간 치료에서 고르는 치료항목. lunchItems 는 치료실 구분이 없던 예전 점심 기록을 읽을 때만 쓴다. */
  rxGroups: RxGroup[];
  /** 기본 항목 이름 바꾸기 (항목 키 → 새 이름) */
  itemLabels: Record<string, string>;
  /** 감춘 항목 키 (기본 항목, custom:<id>) */
  hidden: string[];
  /** 현황판에서 뺀 사람 id. 비어 있으면 모두 보인다(새 팀원은 기본으로 보임). */
  boardHidden: number[];
  /** 메뉴마다 팀장을 보일지. 현황판은 boardHidden 으로 정한다. */
  leaderOn: Record<LeaderMenu, boolean>;
  /** 치료실 → 그 치료실의 마감 보고에서만 감춘 항목 키. 모두에게서 감춘 것은 hidden. */
  partHidden: Record<string, string[]>;
  /** 팀원 id → 마감 보고에서 빈 줄 하나를 미리 열어 둘 항목. 정한 적이 없으면 openRowsOf 의 기본값. */
  openRows: Record<string, OpenRow[]>;
  /** 전체스케줄 「장비사용」의 장비들(보이는 순서) */
  equipment: Equip[];
  /** 팀원 id → 직접 고른 이름 색 */
  personColors: Record<string, string>;
  /** 현황판 평균을 나누는 적용인원. "*" 는 모든 줄, 항목 키는 그 줄만. 없으면 표에 나온 사람 수. */
  boardCounts: Record<string, number>;
  /** 현황판 맨 아래에 더 넣는 항목. 팀원이 적는 items 와 달리 팀장이 현황판에서 사람마다 값을 넣고, 값 × weight 를 총 평가 점수에 더한다. */
  boardItems: BoardItem[];
  /** 그날의 평균을 점수에 반영할지(ROOM_FILL) */
  roomFill: Record<FillKey, boolean>;
  /** 항목마다 맡은 사람의 id. 고른 적이 없는 항목은 없다(isDoer 의 기본값) */
  fillWho: Partial<Record<FillKey, number[]>>;
  /** 금요일에 환자가 적으면 팀장에게 토요일 근무자를 조정할지 묻는 알림 */
  satAlert: SatAlert;
  /** 시작 전 보고의 동명이인 이름 뒤에 붙이는 표시 */
  sameMark: string;
  /** 팀장이 고친 입원환자 평균 치료일수. 0 이면 고치지 않은 것이고, 시작 전 보고로 계산한 stayAuto 를 쓴다(stayOf). */
  stayDays: number;
  /** 분석 금액에 곱할 날수: visits 는 입원환자 평균 치료일수, discharge 는 추가처방 후 퇴원일까지의 평균 */
  stayMode: "visits" | "discharge";
  /** 추가처방 후 퇴원일까지의 평균(src/stay.ts). stayAuto 처럼 서버가 채운다. 0 이면 아직 퇴원한 환자가 없다. */
  stayRx: number;
  /** 팀장이 적은 「추가처방 후 퇴원일까지의 평균」. 기록이 없을 때 적은 값은 계산한 평균이 나오면 그것으로 바뀐다. */
  stayRxDays: number;
  /** 계산한 평균이 있는데도 팀장이 고친 값(stayRxDays)을 쓴다 */
  stayRxFix: boolean;
  /** 수가표를 마지막으로 바꿔 저장한 날. 서버가 적는다. */
  feesAt: string;
  /** 시작 전 보고로 계산한 평균(src/stay.ts). 서버가 읽을 때마다 새로 채운다(저장된 값은 쓰지 않는다). 0 이면 아직 계산할 기록이 없다. */
  stayAuto: number;
};

/** 마감 보고에서 한 줄씩 적는 항목(보고 화면 순서). 토요외래는 열어 두기로 해도 토요일에만 열린다. */
export const OPEN_ROWS = ["missed", "lunch", "saturday", "extra", "consult", "feedback", "incident", "activity"] as const;
export type OpenRow = (typeof OPEN_ROWS)[number];
export const OPEN_ROW_LABEL: Record<OpenRow, string> = { missed: "미실시 환자", lunch: "점심시간 치료", saturday: "토요외래", extra: "추가처방", consult: "환자상담", feedback: "칭찬/불만", incident: "환자사건", activity: "기타 활동" };
export const openRowsOf = (cfg: Config, m: { id: number; part: string }): OpenRow[] =>
  cfg.openRows[m.id] ?? OPEN_ROWS.filter(k => k === "missed" || k === "saturday" || (k === "lunch" && m.part === "통증물리실"));

export const OTHER = "기타";
export const PATIENT_TYPES = ["외래", "입원"] as const;
export type PatientType = (typeof PATIENT_TYPES)[number] | "";
export const MAIN_TX = ["NDT", "SO", "SS", "SP", "Dys", "CCR"];
/** 이 항목 앞에 구분선을 긋는다. */
export const MAIN_TX_SEP = "Dys";

// 이름이 바뀐 항목: 예전 보고·설정도 읽을 때 새 이름으로 맞춘다.
const fixMain = (x: string) => (x === "OS" ? "SO" : x === "CPT" ? "SP" : x);
const fixTx = (x: string) => (x === "SE" ? "SP" : x);
export const fixIncident = (x: string) => (x === "아차사고" ? "근접오류" : x);

/** 팀장일지 「새로 적기」의 처음 항목. 안쪽 배열 하나가 화면의 한 줄이다. */
const JOURNAL_DEFAULT: [string, string, string, JournalRepeat?][][] = [
  [["holiday", "휴일근무", "#F59F00"], ["weekly", "주간반복", "#2F9E44", "week"], ["monthly", "월간반복", "#0CA678", "month"], ["yearly", "년간반복", "#0B7285", "year"], ["safety", "환자안전", "#E03131"]],
  [["repair", "장비수리", "#A0522D"], ["stock", "장비입고", "#74B816"], ["discard", "장비폐기", "#868E96"], ["supply", "물품신청", "#C2871B"]],
  [["dept", "부서관리", "#3B5BDB"], ["improve", "업무개선", "#1098AD"], ["facility", "시설개선", "#5F7A8C"], ["environ", "환경개선", "#37B24D"], ["assist", "부서지원", "#22B8CF"]],
  [["plan", "기획업무", "#4263EB"], ["record", "실적관리", "#E8590C"], ["review", "실적분석", "#D9480F"], ["count", "통계작업", "#7950F2"]],
  [["eduup", "교육△", "#7048E8"], ["edudown", "교육▽", "#9C6ADE"], ["consult", "상담", "#D6336C"], ["interview", "면담", "#C2255C"], ["payment", "결제", "#E67700"], ["complaint", "민원", "#C92A2A"]],
  [["notice", "공지", "#1C7ED6"], ["training", "훈련", "#AE3EC9"], ["evaluate", "평가", "#0C8599"], ["meeting", "회의", "#364FC7"], ["workshop", "워크숍", "#66A80F"], ["academy", "산학", "#9775FA"], ["intern", "실습생", "#20A27A"], ["temp", "임시직", "#8D6E63"]],
  [["work", "업무", "#5C7080"], ["trip", "출장", "#1971C2"], ["personal", "개인", "#A61E4D"], ["condolence", "조문", "#212529"], ["visit", "병문안", "#F783AC"], ["dues", "과비", "#B08900"], ["chief", "부서장", "#0B4F6C"]],
];
/** 처음 항목에서 빠진 것(id → [이름, 색]). 예전에 이 항목으로 적은 일지는 이름과 색을 그대로 보인다. */
export const JOURNAL_RETIRED: Record<string, [string, string]> = { memo: ["메모필독", "#E03131"], edu: ["교육", "#7048E8"], approve: ["결제승인", "#E8590C"], support: ["지원", "#22B8CF"] };
/** 처음 항목의 판. 이 숫자보다 낮은 설정은 읽을 때 새 배치로 한 번 옮긴다. */
const JOURNAL_V = 2;

/** 줄이 정해지지 않은 항목은 앞에서부터 한 줄 너비만큼 채워 넣고, 빈 줄은 없앤다. 항목은 늘 줄 순서대로 둔다. */
function withRows(list: (Omit<JournalItem, "row"> & { row?: unknown })[]): JournalItem[] {
  let at = 0, used = 0;
  const out = list.map(x => {
    const w = x.name.length * 11.3 + 19;
    if (typeof x.row === "number" && Number.isInteger(x.row) && x.row >= 0) return { ...x, row: Math.min(JOURNAL_ROWS - 1, x.row) };
    if (used && used + w > 540 && at < JOURNAL_ROWS - 1) { at++; used = 0; }
    used += w;
    return { ...x, row: at };
  }).sort((a, b) => a.row - b.row);
  const rows = [...new Set(out.map(x => x.row))];
  return out.map(x => ({ ...x, row: rows.indexOf(x.row) }));
}

export const DEFAULT_CONFIG: Config = {
  journalItems: JOURNAL_DEFAULT.flatMap((l, row) => l.map(([id, name, color, repeat]) => ({ id, name, color, repeat: repeat ?? "", row }))),
  journalV: JOURNAL_V,
  journalEmojis: EMOJI_DEFAULT,
  items: [],
  fees: [],
  weights: {
    schedule: 0, am830O: 2, am830X: 0, missed: 0, extra: 1, extraOut: 1, extraOutDays: true, d3: 1, tetrax: 1, praise: 5, complaint: -3,
    incident: { 근접오류: 0, 무해사건: 0, 위해사건: 0, 적신호사건: 0 }, saturday: 1, lunch: 1, consult: 1, experience: 1, attendance: 1,
    noStart: 0, noEnd: 0, noMissed: 0,
  },
  lunch: { from: "12:30", to: "13:30" },
  missedReasons: ["컨디션저하", "격리", "치료거부", "검사시술", "회진", "외출", "퇴원준비", "보호자부재", "잊어버림", "노쇼", "지각"],
  lunchItems: ["Cryo", "IR", "US", "TENS", "EST", "Sim", "Com", "C-T", "L-T", "SO", "SS", "SP", "ESWT", "WP", "TTS", "ICP"],
  consultTopics: ["재활/치료상담", "퇴원상담", "보호자교육", "심리지지", "고충상담"],
  incidentItems: ["낙상", "화상", "골절", "신체손상", "CPR", "질식", "수액막힘", "수액뽑힘"],
  rxGroups: [
    { name: "운동치료", items: ["NDT", "Mat", "Gait", "FES", "TTS", "Com", "평가"], once: [] },
    { name: "작업치료", items: ["ALD", "DysP", "연FES", "Com", "Comp", "평가"], once: [] },
    { name: "통증물리", items: ["Cryo", "IR", "US", "TENS", "EST", "Sim", "Com", "C-T", "L-T", "SO", "SS", "SP", "ESWT", "WP", "TTS", "ICP"], once: [] },
  ],
  itemLabels: {},
  hidden: [],
  boardHidden: [],
  leaderOn: { schedule: true, noshow: true, stats: true, analysis: true },
  partHidden: {},
  openRows: {},
  equipment: ["TTS(전)", "TTS1", "TTS2", "TTS3"].map((name, i) => ({ id: `tts${i}`, name, users: [] })),
  personColors: {},
  boardCounts: {},
  boardItems: [],
  roomFill: { d3: true, tetrax: true, lunch: true },
  fillWho: {},
  satAlert: { on: true, time: "15:00", min: { move: 20, pain: 20, work: 10 }, by: "fri" },
  sameMark: "☆",
  stayDays: 0,
  stayMode: "visits",
  stayRx: 0,
  stayRxDays: 0,
  stayRxFix: false,
  feesAt: "",
  stayAuto: 0,
};
function cleanEquipment(raw: unknown): Equip[] | null {
  if (!Array.isArray(raw)) return null;
  const seen = new Set<string>();
  return raw.flatMap(x => {
    const id = String(x?.id ?? "").slice(0, 40), name = String(x?.name ?? "").replace(/,/g, " ").trim().slice(0, 20);
    if (!id || !name || seen.has(id)) return [];
    seen.add(id);
    return [{ id, name, users: cleanIds(x?.users) }];
  }).slice(0, EQUIP_MAX);
}
/** 이 치료사가 쓸 수 있는 장비. 아직 아무 장비에도 사람을 정하지 않았으면 모두가 모든 장비를 쓴다. */
export const equipOf = (cfg: Pick<Config, "equipment">, memberId: number) => (cfg.equipment.some(e => e.users.length) ? cfg.equipment.filter(e => e.users.includes(memberId)) : cfg.equipment);
/** 다른 치료사에게 옮긴 환자의 장비를 그 치료사가 쓰는 장비로 맞춘다. 쓸 장비가 없으면 뺀다. */
export function fitEquip({ equip, ...p }: Patient, cfg: Pick<Config, "equipment">, memberId: number): Patient {
  const own = equipOf(cfg, memberId), to = !equip ? undefined : own.some(e => e.id === equip) ? equip : own[0]?.id;
  return to ? { ...p, equip: to } : p;
}
/** 분석에서 입원환자 추가처방 금액에 곱하는 날수. 고른 방식의 값이 아직 없으면 평균 치료일수(고친 값, 계산한 값), 그것도 없으면 1일. */
/** 추가처방 후 퇴원일까지의 평균으로 쓸 날수. 0 이면 기록이 없다. */
export const rxDaysOf = (cfg: Pick<Config, "stayRx" | "stayRxDays" | "stayRxFix">) => (cfg.stayRxFix && cfg.stayRxDays) || cfg.stayRx || cfg.stayRxDays;
export const stayOf = (cfg: Config) => (cfg.stayMode === "discharge" && rxDaysOf(cfg)) || cfg.stayDays || cfg.stayAuto || 1;
/** 파트에 맞는 처방 묶음 이름(처음 고를 때). */
export const PART_RX: Record<string, string> = { 운동치료실: "운동치료", 작업치료실: "작업치료", 통증물리실: "통증물리" };

/** 팀원 id 목록 */
export const cleanIds = (v: unknown): number[] => (Array.isArray(v) ? [...new Set(v.map(Number))].filter(n => Number.isInteger(n) && n > 0).slice(0, 200) : []);
const strList = (v: unknown, d: string[]) => {
  if (!Array.isArray(v)) return d;
  const l = [...new Set(v.map(String).map(s => s.trim()).filter(s => s && s !== OTHER))];
  // 처음에 넣어 둔 「예시)」 목록만 있으면 새 기본 목록으로 바꾼다.
  return l.length && l.every(s => s.startsWith("예시)")) ? d : l;
};
const txList = (v: unknown) => (Array.isArray(v) ? v.map(x => fixTx(String(x).trim())) : v);
const groups = (v: unknown): RxGroup[] =>
  Array.isArray(v) ? v.map(g => {
    const items = strList(txList(g?.items), []);
    const once = Array.isArray(g?.once) ? [...new Set(txList(g.once) as string[])].filter(x => x === OTHER || items.includes(x)) : [];
    return { name: String(g?.name ?? "").trim(), items, once };
  }).filter(g => g.name) : DEFAULT_CONFIG.rxGroups;
const incidentWeights = (v: Record<string, number> | undefined) => {
  const { 아차사고: old, ...rest } = v ?? {};
  return { ...DEFAULT_CONFIG.weights.incident, ...(old === undefined ? {} : { 근접오류: old }), ...rest };
};

/**
 * 치료항목 수가를 지금 모양으로. 예전에는 이름과 단가만 있었으므로, 이름이 같은 치료항목이 있는 구분마다 그 단가를 옮긴다.
 * 목록에서 빠진 항목의 단가도 지난 보고 때문에 남긴다.
 */
function cleanFees(v: unknown, rx: RxGroup[]): Fee[] {
  const out = new Map<string, Fee>(), old: Fee[] = [];
  for (const f of arr(v).slice(0, 3000)) {
    const x: Fee = { group: str(f?.group).trim().slice(0, 40), name: fixTx(str(f?.name).trim().slice(0, 60)), full: str(f?.full).trim().slice(0, 100), code: str(f?.code).trim().slice(0, 40), price: Math.max(0, Math.round(Number(f?.price)) || 0) };
    if (!x.name || x.name.startsWith("예시)")) continue;
    if (x.group) { const k = feeKey(x.group, x.name); if (!out.has(k)) out.set(k, x); } else old.push(x);
  }
  for (const x of old) {
    const at = rx.filter(g => g.items.includes(x.name));
    for (const g of at.length ? at : [{ name: "" }]) { const k = feeKey(g.name, x.name); if (!out.has(k)) out.set(k, { ...x, group: g.name }); }
  }
  return [...out.values()];
}
export const feeKey = (group: string, name: string) => `${group}|${name}`;
const priceMaps = new WeakMap<Config, Map<string, number>>();
/** 치료항목 한 번의 금액. 같은 이름이라도 치료 구분마다 다를 수 있다. 구분을 모르면 이름이 같은 첫 단가를 쓴다. */
export function priceOf(cfg: Config, group: string, item: string, etc: string) {
  let m = priceMaps.get(cfg);
  if (!m) {
    m = new Map();
    for (const f of cfg.fees) { m.set(feeKey(f.group, f.name), f.price); if (!m.has(`*|${f.name}`)) m.set(`*|${f.name}`, f.price); }
    priceMaps.set(cfg, m);
  }
  const name = (item === OTHER ? etc : item).trim();
  const own = m.get(feeKey(group, name)) ?? m.get(feeKey("", name));
  return own ?? (cfg.rxGroups.find(g => g.name === group)?.items.includes(name) ? 0 : m.get(`*|${name}`) ?? 0);
}
const cleanColors = (v: unknown): Record<string, string> => (v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([id, c]) => /^[1-9]\d*$/.test(id) && /^#[0-9a-f]{6}$/i.test(String(c))).slice(0, 200).map(([id, c]) => [id, String(c)])) : {});
const cleanCounts = (v: unknown): Record<string, number> => (v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, n]) => [k.slice(0, 60), Math.floor(Number(n))] as const).filter(([, n]) => n >= 1 && n <= 999).slice(0, 200)) : {});

const REPEATS: JournalRepeat[] = ["", "week", "month", "monthw", "year", "yearw"];
export const cleanRepeat = (v: unknown): JournalRepeat => (REPEATS.includes(v as JournalRepeat) ? (v as JournalRepeat) : "");
const journalItems = (v: unknown): JournalItem[] => {
  if (!Array.isArray(v)) return DEFAULT_CONFIG.journalItems;
  const seen = new Set<string>();
  return withRows(v.map(x => ({ id: String(x?.id ?? "").trim().slice(0, 40), name: String(x?.name ?? "").trim().slice(0, 20), color: /^#[0-9a-f]{6}$/i.test(x?.color) ? String(x.color) : "#5C7080", repeat: cleanRepeat(x?.repeat), row: x?.row }))
    .filter(x => x.id && x.name && !seen.has(x.id) && !!seen.add(x.id)).slice(0, 100));
};

/** 새 배치로 한 번 옮긴다. 이름이 같은 항목은 쓰던 색과 반복을 이어받고, 빠진 처음 항목은 치우고, 직접 만들거나 이름을 바꾼 항목은 맨 아랫줄에 남긴다. */
function moveJournal(old: JournalItem[]): JournalItem[] {
  const byName = new Map(old.map(x => [x.name, x])), used = new Set<string>();
  const base = DEFAULT_CONFIG.journalItems.map(x => { const o = byName.get(x.name); if (o) used.add(o.id); return o ? { ...o, row: x.row } : x; });
  const rest = old.filter(x => !used.has(x.id) && JOURNAL_RETIRED[x.id]?.[0] !== x.name).map(x => ({ ...x, row: JOURNAL_DEFAULT.length }));
  // 이름을 바꿔 쓰던 처음 항목은 번호를 그대로 지키고, 같은 번호의 새 항목에는 다른 번호를 준다.
  const kept = new Set([...used, ...rest.map(x => x.id)]);
  return [...base.map(x => (!used.has(x.id) && kept.has(x.id) ? { ...x, id: `${x.id}-2` } : x)), ...rest];
}

const journalEmojis = (v: unknown): string[] =>
  Array.isArray(v) ? [...new Set(v.map(x => String(x).trim()))].filter(x => x.length <= 24 && /^(\p{Extended_Pictographic}|\p{Regional_Indicator}|[0-9#*]\uFE0F?\u20E3)/u.test(x)).slice(0, 60) : EMOJI_DEFAULT;

const cleanSatAlert = (v: Partial<SatAlert> | undefined): SatAlert => {
  const d = DEFAULT_CONFIG.satAlert, n = (k: keyof SatCounts) => { const x = Math.floor(Number(v?.min?.[k] ?? d.min[k])); return Number.isFinite(x) ? Math.min(999, Math.max(0, x)) : d.min[k]; };
  return { on: v?.on !== false, time: /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v?.time)) ? String(v!.time) : d.time, min: { move: n("move"), pain: n("pain"), work: n("work") }, by: v?.by === "sat" ? "sat" : "fri" };
};
/** 동명이인 표시로 쓸 수 있는 글자만 세 글자까지. 이름을 나누거나 엑셀에서 읽을 때 쓰는 글자와 띄어쓰기는 뺀다. */
export const cleanMark = (v: unknown) => [...String(v ?? "").replace(/[\s,，·/|:()"']/g, "")].slice(0, 3).join("");
const days1 = (v: unknown) => Math.min(999, Math.max(0, Math.round((Number(v) || 0) * 10) / 10));
export function mergeConfig(raw: Partial<Config> | null | undefined): Config {
  const c = raw ?? {}, rx = groups(c.rxGroups);
  return {
    journalItems: Array.isArray(c.journalItems) && (Number(c.journalV) || 0) < JOURNAL_V ? moveJournal(journalItems(c.journalItems)) : journalItems(c.journalItems),
    journalV: JOURNAL_V,
    journalEmojis: journalEmojis(c.journalEmojis),
    items: Array.isArray(c.items) ? c.items : DEFAULT_CONFIG.items,
    fees: cleanFees(c.fees, rx),
    // 외래 점수가 따로 없던 설정은 그때 쓰던 추가처방 점수를 그대로 이어받는다.
    weights: { ...DEFAULT_CONFIG.weights, extraOut: c.weights?.extra ?? DEFAULT_CONFIG.weights.extraOut, ...(c.weights ?? {}), incident: incidentWeights(c.weights?.incident) },
    lunch: { ...DEFAULT_CONFIG.lunch, ...(c.lunch ?? {}) },
    missedReasons: strList(c.missedReasons, DEFAULT_CONFIG.missedReasons),
    lunchItems: strList(txList(c.lunchItems), DEFAULT_CONFIG.lunchItems),
    consultTopics: strList(c.consultTopics, DEFAULT_CONFIG.consultTopics),
    incidentItems: strList(c.incidentItems, DEFAULT_CONFIG.incidentItems),
    rxGroups: rx,
    itemLabels: c.itemLabels && typeof c.itemLabels === "object" ? Object.fromEntries(Object.entries(c.itemLabels).filter(([, v]) => typeof v === "string" && v.trim())) : {},
    hidden: Array.isArray(c.hidden) ? c.hidden.map(String) : [],
    boardHidden: cleanIds(c.boardHidden),
    // 예전의 「전체스케줄에도 적용하기」를 켜 두었던 설정은 전체스케줄에서 팀장을 뺀 채로 이어받는다.
    leaderOn: Object.fromEntries(Object.keys(LEADER_MENUS).map(k => [k, c.leaderOn ? c.leaderOn[k as LeaderMenu] !== false : !(k === "schedule" && (c as { boardOnSchedule?: unknown }).boardOnSchedule === true && cleanIds(c.boardHidden).length)])) as Config["leaderOn"],
    partHidden: Object.fromEntries(PARTS.flatMap(p => { const l = c.partHidden?.[p]; return Array.isArray(l) && l.length ? [[p, [...new Set(l.map(String))]]] : []; })),
    openRows: c.openRows && typeof c.openRows === "object" ? Object.fromEntries(Object.entries(c.openRows).filter(([id, v]) => /^[1-9]\d*$/.test(id) && Array.isArray(v)).map(([id, v]) => [id, OPEN_ROWS.filter(k => v.includes(k))])) : {},
    equipment: cleanEquipment(c.equipment) ?? DEFAULT_CONFIG.equipment,
    personColors: cleanColors(c.personColors),
    boardCounts: cleanCounts(c.boardCounts),
    boardItems: cleanBoardItems(c.boardItems),
    roomFill: Object.fromEntries(FILL_KEYS.map(k => [k, c.roomFill?.[k] !== false])) as Config["roomFill"],
    fillWho: Object.fromEntries(FILL_KEYS.flatMap(k => (Array.isArray(c.fillWho?.[k]) ? [[k, cleanIds(c.fillWho[k])]] : []))),
    satAlert: cleanSatAlert(c.satAlert),
    sameMark: cleanMark(c.sameMark) || DEFAULT_CONFIG.sameMark,
    stayDays: days1(c.stayDays),
    stayMode: c.stayMode === "discharge" ? "discharge" : "visits",
    stayRx: days1(c.stayRx),
    stayRxDays: days1(c.stayRxDays),
    stayRxFix: c.stayRxFix === true && days1(c.stayRxDays) > 0,
    feesAt: /^\d{4}-\d{2}-\d{2}$/.test(String(c.feesAt)) ? String(c.feesAt) : "",
    stayAuto: days1(c.stayAuto),
  };
}

// --- 보고서 모양 ---------------------------------------------------------------------------
/** inOff: 반휴·휴가로 쉬는 시간에 일부러 넣은 환자. 이 표시가 있어야 반휴 중에도 보이고 센다(지난 스케줄을 이어받아 남은 환자는 세지 않는다). */
/** missed: 시작 전 보고의 「미실시」. 체크하면 같은 날 마감 보고의 미실시 환자에 들어간다. */
export type Patient = { name: string; type: PatientType; tx: string[]; inOff?: true; missed?: true; /** 전체스케줄에서 아직 안 낸 사람에게 옮기거나 넣은 환자. 내기 전에도 그 사람의 칸에 보인다 */ moved?: true; /** 인수인계에 적은 메모. 그날 것이라 다음 날로 이어받지 않는다 */ memo?: string; /** 쓸 장비(설정 equipment 의 id). 전체스케줄의 「장비사용」에 나온다 */ equip?: string; /** 전체스케줄의 치료 시간표에서 확장한 길이(분). long 은 제 시간부터 아래로(제 칸까지), up 은 위로. 없으면 한 칸이고, 늘 한 사람으로 센다. 일일 보고에는 보이지 않는다 */ long?: number; up?: number; /** 장비사용에서 확장한 길이. 치료 시간표와 따로다 */ gearLong?: number; gearUp?: number; /** 전체스케줄에서 다른 치료사로 옮겨 온 환자의 원래 치료사(번호). 이름 앞에 그 성을 보여 주기만 하고 이름에는 넣지 않는다 */ home?: number };
export type StartReport = { interval: 30 | 20; halfAm: boolean; halfPm: boolean; lunchOn: boolean; slots: Record<string, Patient[]> };
/** auto: 시작 전 보고의 미실시 체크로 들어온 줄. 체크를 빼면 같이 빠진다. */
export type MissedRow = { name: string; type: PatientType; bid: boolean; reason: string; etc: string; auto?: true };
/** 추가처방·토요외래 한 줄: 묶음(운동/작업/통증) 안에서 여러 치료항목을 고른다. days 는 외래 추가처방의 일수(0 = 안 적음, 1일로 센다). */
export type RxRow = { name: string; type: PatientType; days: number; bid: boolean; group: string; items: string[]; etc: string; /** 셀 때만 붙는다(onceOut): again 은 같은 날 앞줄에 이미 나온 외래환자, span 은 그 환자의 가장 긴 일수 */ again?: true; span?: number };
export type IncidentRow = { kind: string; type: PatientType; reported: boolean; items: string[]; etc: string; reason: string };
export type LunchRow = { name: string; staff: boolean; type: PatientType; group: string; items: string[]; etc: string; /** 셀 때만 붙는다(onceOut) */ again?: true };
/** 기타 활동. 긍정은 +1점, 부정은 −1점을 제안하고, 팀장이 수락해야 근태확인 점수에 들어간다. */
export type ActivityRow = { kind: "" | "긍정" | "부정"; reason: string };
export type ConsultRow = { name: string; type: PatientType; topics: string[]; etc: string; always: boolean };
export type EndReport = {
  am830: "O" | "X" | "";
  missed: MissedRow[];
  extra: RxRow[];
  d3: number;
  tetrax: number;
  feedback: { name: string; type: PatientType; /** "" 는 구분을 푼 줄. 건수에 들어가지 않는다 */ kind: "" | "칭찬" | "불만"; reason: string }[];
  incidents: IncidentRow[];
  saturday: RxRow[];
  lunch: LunchRow[];
  /** 점심시간 치료의 「당일근무」. 환자를 적으면 고르지 않아도 근무한 것이다(lunchOnDuty) */
  lunchDuty?: boolean;
  consults: ConsultRow[];
  activities: ActivityRow[];
  custom: Record<string, string | number | string[]>;
};

export const emptyEnd = (): EndReport => ({
  am830: "", missed: [], extra: [], d3: 0, tetrax: 0, feedback: [], incidents: [], saturday: [], lunch: [], consults: [], activities: [], custom: {},
});
export const emptyStart = (): StartReport => ({ interval: 30, halfAm: false, halfPm: false, lunchOn: false, slots: {} });
/** 인수인계 메모의 길이 */
export const MEMO_MAX = 300;
export const blankPatient = (): Patient => ({ name: "", type: "", tx: [] });
export const blankRx = (group = ""): RxRow => ({ name: "", type: "", days: 0, bid: false, group, items: [], etc: "" });
export const MAX_DAYS = 365;
export const cleanDays = (v: unknown) => Math.min(MAX_DAYS, Math.max(0, Math.floor(Number(v)) || 0));

const ptype = (v: unknown): PatientType => (v === "외래" || v === "입원" ? v : "");
const arr = (v: unknown) => (Array.isArray(v) ? v : []);
const str = (v: unknown) => (v == null ? "" : String(v));

const STRETCH = ["long", "up", "gearLong", "gearUp"] as const;
/** 확장한 길이들만 골라낸다 */
export const stretchOf = (p: unknown): Pick<Patient, (typeof STRETCH)[number]> => { const x = (p ?? {}) as Record<string, unknown>; return Object.fromEntries(STRETCH.flatMap(k => (Number.isInteger(x[k]) && (x[k] as number) > 0 && (x[k] as number) <= 540 ? [[k, x[k]]] : []))); };
/** 예전 모양(칸마다 글자 한 줄)도 새 모양으로 바꾼다. */
export function normalizeStart(d: unknown): StartReport {
  const raw = (d ?? {}) as Record<string, unknown>;
  const slots: Record<string, Patient[]> = {};
  for (const [t, v] of Object.entries((raw.slots ?? {}) as Record<string, unknown>)) {
    if (Array.isArray(v)) slots[t] = v.map(p => ({ name: str(p?.name), type: ptype(p?.type), tx: [...new Set(arr(p?.tx).map(x => fixMain(String(x))))], ...(p?.inOff ? { inOff: true as const } : {}), ...(p?.missed ? { missed: true as const } : {}), ...(p?.moved ? { moved: true as const } : {}), ...(Number.isInteger(p?.home) && p.home > 0 ? { home: p.home as number } : {}), ...(typeof p?.memo === "string" && p.memo.trim() ? { memo: p.memo.slice(0, MEMO_MAX) } : {}), ...(typeof p?.equip === "string" && p.equip ? { equip: p.equip.slice(0, 40) } : {}), ...stretchOf(p?.equip ? p : { long: p?.long, up: p?.up }) }));
    else if (typeof v === "string") slots[t] = v.split(/[,，]/).map(s => s.trim()).filter(Boolean).map(name => ({ name, type: "", tx: [] }));
  }
  return { interval: raw.interval === 20 ? 20 : 30, halfAm: !!raw.halfAm, halfPm: !!raw.halfPm, lunchOn: !!raw.lunchOn, slots };
}

export function normalizeEnd(d: Partial<EndReport> | null | undefined): EndReport {
  const r = (d ?? {}) as Record<string, unknown>;
  const e = { ...emptyEnd(), ...(d ?? {}), custom: { ...(d?.custom ?? {}) } } as EndReport;
  // BID 는 입원환자에게만 적용한다. 외래로 고른 줄에 남은 표시는 읽지 않는다.
  const twice = (x: Record<string, unknown>) => !!x?.bid && x?.type !== "외래";
  e.missed = arr(r.missed).map(x => ({ name: str(x?.name), type: twice(x) ? "입원" : ptype(x?.type), bid: twice(x), reason: str(x?.reason), etc: str(x?.etc), ...(x?.auto ? { auto: true as const } : {}) }));
  // 예전 모양: { name, type, item } / { name, item }
  const rx = (x: Record<string, unknown>): RxRow => ({
    name: str(x?.name), type: twice(x) ? "입원" : ptype(x?.type), days: x?.type === "외래" ? cleanDays(x?.days) : 0, bid: twice(x), group: str(x?.group),
    items: [...new Set((Array.isArray(x?.items) ? x.items.map(String) : x?.item ? [str(x.item)] : []).map(fixTx))], etc: str(x?.etc),
  });
  e.extra = arr(r.extra).map(rx);
  e.saturday = arr(r.saturday).map(rx);
  // 구분을 일부러 푼 줄("")은 빈 채로 둔다. 건수와 점수에는 들어가지 않는다.
  e.incidents = arr(r.incidents).map(x => ({
    kind: x?.kind === "" ? "" : fixIncident(str(x?.kind)) || INCIDENT_KINDS[0], type: ptype(x?.type), reported: !!x?.reported,
    items: arr(x?.items).map(String), etc: str(x?.etc), reason: str(x?.reason),
  }));
  e.feedback = arr(r.feedback).map(x => ({ name: str(x?.name), type: ptype(x?.type), kind: x?.kind === "" ? "" : x?.kind === "불만" ? "불만" : "칭찬", reason: str(x?.reason) }));
  e.lunch = arr(r.lunch).map(x => ({
    name: str(x?.name), staff: !!x?.staff, type: ptype(x?.type), group: str(x?.group),
    items: [...new Set((Array.isArray(x?.items) ? (x.items as unknown[]).map(String) : x?.item ? [str(x.item)] : []).map(fixTx))], etc: str(x?.etc),
  }));
  if (r.lunchDuty === true) e.lunchDuty = true; else delete e.lunchDuty;
  e.consults = arr(r.consults).map(x => ({
    name: str(x?.name), type: ptype(x?.type), topics: arr(x?.topics).map(String), etc: str(x?.etc ?? x?.note), always: !!x?.always,
  }));
  e.activities = arr(r.activities).map(x => ({ kind: x?.kind === "긍정" || x?.kind === "부정" ? x.kind : "", reason: str(x?.reason) }));
  return e;
}

/** 그날 점심시간 치료를 근무했는가: 「당일근무」를 골랐거나 환자를 적었다. 고르는 칸이 없던 지난 보고는 환자로 안다. */
export const lunchOnDuty = (e: Pick<EndReport, "lunch" | "lunchDuty">) => !!e.lunchDuty || e.lunch.some(r => r.name.trim());

const toMin = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
const toHm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export type SlotPart = "am" | "lunch" | "pm";
/** 08:30~17:30 시간표를 오전·점심·오후로 나눈다. */
export function makeSlots(interval: number, lunch: { from: string; to: string }) {
  const out: { time: string; part: SlotPart }[] = [];
  const lf = toMin(lunch.from), lt = toMin(lunch.to);
  for (let m = toMin("08:30"); m < toMin("17:30"); m += interval) out.push({ time: toHm(m), part: m < lf ? "am" : m < lt ? "lunch" : "pm" });
  return out;
}

/** 반휴로 쉬는 구간인가 */
export const halfOff = (s: StartReport, part: SlotPart) => (part === "am" && s.halfAm) || (part === "pm" && s.halfPm);
/** 이 칸에서 실제로 세는 환자. 닫힌 점심은 빼고, 반휴인 구간은 일부러 넣은 환자(inOff)만 센다. */
export const slotPatients = (s: StartReport, slot: { time: string; part: SlotPart }) =>
  slot.part === "lunch" && !s.lunchOn ? [] : (s.slots[slot.time] ?? []).filter(p => p.name.trim() && (p.inOff || !halfOff(s, slot.part)));
export const schedulePatients = (s: StartReport, lunch: Config["lunch"]) =>
  makeSlots(s.interval, lunch).flatMap(slot => slotPatients(s, slot).map(p => ({ ...p, time: slot.time })));
/** 치료 시간표의 확장(long·up)과 장비사용의 확장(gearLong·gearUp). 둘은 서로 따로다. */
type Stretch = Pick<Patient, "long" | "up" | "gearLong" | "gearUp" | "inOff">;
/**
 * 환자가 차지하는 칸들과 그 처음·끝(분). 환자는 늘 제 시간(time)에 있고 위아래로 칸만 넓힌다. 확장하지 않았으면 그 칸 하나다.
 * 닫힌 점심이나 쉬는 시간(일부러 넣은 환자는 빼고)을 만나면 거기서 멈춘다. inGear 면 장비사용의 확장을 본다.
 */
export function coverOf(s: StartReport, lunch: Config["lunch"], time: string, p: Stretch, inGear = false): { times: string[]; from: number; to: number } {
  const at = toMin(time), long = (inGear ? p.gearLong : p.long) ?? 0, up = (inGear ? p.gearUp : p.up) ?? 0, times = [time];
  if (long > s.interval || up > 0) {
    const l = makeSlots(s.interval, lunch), k = l.findIndex(x => x.time === time), shut = (x: (typeof l)[number]) => (x.part === "lunch" && !s.lunchOn) || (!p.inOff && halfOff(s, x.part));
    for (let i = k + 1; k >= 0 && i < l.length && toMin(l[i].time) < at + long && !shut(l[i]); i++) times.push(l[i].time);
    for (let i = k - 1; i >= 0 && toMin(l[i].time) >= at - up && !shut(l[i]); i--) times.unshift(l[i].time);
  }
  return { times, from: toMin(times[0]), to: toMin(times[times.length - 1]) + s.interval };
}
/** 장비를 쓰는 환자 한 명. from·to 는 장비사용에서 확장한 것까지 넣은 자정부터의 분이고, i 는 그 시간 안에서 몇 번째 환자인가. */
export type EquipUse = { time: string; i: number; from: number; to: number; name: string; equip: string; /** 외래·입원. 고르지 않았으면 없다 */ type?: Patient["type"]; /** 미실시. 이름은 남지만 장비를 쓰지 않으므로 겹침으로 보지 않는다 */ missed?: true };
/** 한 사람의 시작 전 보고에서 장비를 쓰는 환자들. 미실시로 체크해도 이름은 남고(missed), 반휴로 쉬는 시간에 남은 환자는 뺀다. */
export const equipUses = (s: StartReport, lunch: Config["lunch"]): EquipUse[] =>
  makeSlots(s.interval, lunch).flatMap(({ time, part }) => part === "lunch" && !s.lunchOn ? [] : (s.slots[time] ?? []).flatMap((p, i): EquipUse[] => {
    const { from, to } = coverOf(s, lunch, time, p, true);
    return p.equip && p.name.trim() && (p.inOff || !halfOff(s, part)) ? [{ time, i, from, to, name: p.name.trim(), equip: p.equip, ...(p.type ? { type: p.type } : {}), ...(p.missed ? { missed: true as const } : {}) }] : [];
  }));
/** 같은 시간에 그 장비를 쓰는 환자들(미실시는 뺀다) */
export const sameTime = <T extends { equip: string; from: number; to: number; missed?: true }>(l: T[], equip: string, from: number, to: number) => l.filter(u => !u.missed && u.equip === equip && u.from < to && from < u.to);

/** 지난 보고의 스케줄을 새 날에 이어받는다. 반휴, 쉬는 시간에 넣은 표시, 미실시 표시, 인수인계 메모, 전체스케줄에서 확장한 칸은 그날 것이라 버린다. */
export const carryStart = (d: unknown): StartReport => {
  const s = normalizeStart(d);
  return { ...s, halfAm: false, halfPm: false, slots: Object.fromEntries(Object.entries(s.slots).map(([t, l]) => [t, l.map(({ inOff: _, missed: __, memo: ___, moved: ____, long: _____, up: ______, gearLong: _______, gearUp: ________, home: _________, ...p }) => p)])) };
};

/**
 * 두 곳에서 따로 고친 시작 전 보고를 합친다. base 는 둘 다 고치기 전, theirs 는 먼저 저장된 것(전체스케줄 등), mine 은 내가 적던 것이다.
 * 같은 환자를 서로 다르게 고쳐 어느 쪽인지 알 수 없으면 null 이다.
 */
export function mergeStart(...all: [base: StartReport, theirs: StartReport, mine: StartReport]): StartReport | null {
  const [base, theirs, mine] = all.map(normalizeStart);
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  if (same(base, theirs)) return mine;
  if (same(base, mine) || same(mine, theirs)) return theirs;
  if (theirs.interval !== mine.interval) return null;
  const pick = <T,>(b: T, t: T, m: T) => (same(b, m) ? t : m);
  const slots: StartReport["slots"] = {}, keyed = (s: StartReport, time: string) => {
    const seen = new Map<string, number>();
    return (s.slots[time] ?? []).filter(p => p.name.trim()).map(p => { const n = nameKey(p.name), i = seen.get(n) ?? 0; seen.set(n, i + 1); return { k: `${n}|${i}`, p }; });
  };
  for (const time of [...new Set([base, theirs, mine].flatMap(s => Object.keys(s.slots)))].sort()) {
    const b = new Map(keyed(base, time).map(x => [x.k, x.p])), t = keyed(theirs, time), m = new Map(keyed(mine, time).map(x => [x.k, x.p])), list: Patient[] = [];
    for (const { k, p } of t) {
      const was = b.get(k), now = m.get(k);
      if (!now) { if (!was) list.push(p); else if (!same(was, p)) return null; continue; }
      if (!was || same(p, now)) { list.push(now); continue; }
      // 한 환자에서 서로 다른 칸을 고쳤으면(장비와 치료처럼) 둘 다 살린다.
      const out = { ...now } as Record<string, unknown>, bw = was as Record<string, unknown>, tw = p as Record<string, unknown>, nw = now as Record<string, unknown>;
      for (const f of new Set([...Object.keys(bw), ...Object.keys(tw), ...Object.keys(nw)])) {
        if (!same(bw[f], tw[f]) && !same(bw[f], nw[f]) && !same(tw[f], nw[f])) return null;
        const v = pick(bw[f], tw[f], nw[f]);
        if (v === undefined) delete out[f]; else out[f] = v;
      }
      list.push(out as Patient);
    }
    for (const [k, p] of m) if (!t.some(x => x.k === k)) { const was = b.get(k); if (!was) list.push(p); else if (!same(was, p)) return null; }
    slots[time] = list;
  }
  // 같은 환자를 서로 다른 시간으로 옮겼으면 두 번 나오게 된다.
  const count = (s: StartReport["slots"]) => { const n = new Map<string, number>(); for (const p of Object.values(s).flat()) if (p.name.trim()) n.set(nameKey(p.name), (n.get(nameKey(p.name)) ?? 0) + 1); return n; };
  const nb = count(base.slots), nt = count(theirs.slots), nm = count(mine.slots);
  for (const [k, n] of count(slots)) if (n > (nb.get(k) ?? 0) + Math.max(0, (nt.get(k) ?? 0) - (nb.get(k) ?? 0)) + Math.max(0, (nm.get(k) ?? 0) - (nb.get(k) ?? 0))) return null;
  return { interval: mine.interval, halfAm: pick(base.halfAm, theirs.halfAm, mine.halfAm), halfPm: pick(base.halfPm, theirs.halfPm, mine.halfPm), lunchOn: pick(base.lunchOn, theirs.lunchOn, mine.lunchOn), slots };
}

/** 환자이름에 CPT 라고 적은 줄인가(대소문자·전각 상관없음). 전체스케줄에 옅은 빗금이 깔린다. */
export const isCpt = (name: string) => /CPT/i.test(name.normalize("NFKC"));
/** 이름에 CPT 를 적는 순간 입원이 골라진다. 그 뒤 직접 바꾼 구분은 다시 건드리지 않는다. */
export const cptType = (was: string, name: string): { type?: "입원" } => (isCpt(name) && !isCpt(was) ? { type: "입원" } : {});
/** 이름을 맞춰 볼 때 쓰는 값. 띄어쓰기 차이는 같은 사람으로 본다. */
export const nameKey = (s: string) => s.replace(/\s+/g, "");
/** 시작 전 보고에서 미실시로 체크한 환자를 마감 보고의 줄로. 같은 환자를 두 번 체크하면 BID(입원), 외래 환자는 몇 번을 체크해도 하루 한 줄이다. */
export function missedOf(s: StartReport, lunch: Config["lunch"]): MissedRow[] {
  const rows: MissedRow[] = [];
  for (const p of schedulePatients(s, lunch)) {
    if (!p.missed) continue;
    if (p.type === "외래" && rows.some(r => r.type === "외래" && nameKey(r.name) === nameKey(p.name))) continue;
    const twin = p.type === "외래" ? undefined : rows.find(r => !r.bid && r.type !== "외래" && nameKey(r.name) === nameKey(p.name));
    if (twin) { twin.bid = true; twin.type = "입원"; }
    else rows.push({ name: p.name.trim(), type: p.type, bid: false, reason: "", etc: "", auto: true });
  }
  return rows;
}
/**
 * 새로 적은 환자(t 시간의 i 번째)와 같은 이름이 이미 있는가. 외래는 오전과 오후에 함께 있을 때, 입원은 오전끼리나 오후끼리 두 번 있을 때다
 * (입원이 오전과 오후에 한 번씩 있는 것은 BID 라 묻지 않는다). 점심시간은 오후로 본다. 있으면 그 시간과, 동명이인으로 바꿀 이름을 준다.
 * 이름 뒤에 mark(설정 sameMark)를 붙이고, 이미 있으면 하나 더 붙인다(홍길동☆, 홍길동☆☆).
 */
export function sameName(s: StartReport, lunch: Config["lunch"], t: string, i: number, mark: string): { at: string; next: string } | null {
  const me = s.slots[t]?.[i], key = me && nameKey(me.name);
  if (!key || !me.type) return null;
  const from = toMin(lunch.from), pm = (x: string) => toMin(x) >= from;
  let at = "";
  const names = new Set<string>();
  for (const [x, l] of Object.entries(s.slots).sort()) l.forEach((p, j) => {
    names.add(nameKey(p.name));
    if (at || (x === t && j === i) || nameKey(p.name) !== key || (p.type && p.type !== me.type)) return;
    if ((me.type === "외래") === (pm(x) !== pm(t))) at = x;
  });
  if (!at) return null;
  let tail = mark;
  while (names.has(key + tail)) tail += mark;
  return { at, next: me.name.trim() + tail };
}
/** 체크한 환자를 마감 보고의 미실시 환자에 맞춘다. 직접 적은 줄과 골라 둔 사유는 그대로 둔다. */
export function syncMissed(rows: MissedRow[], want: MissedRow[]): MissedRow[] {
  const left = [...want], out: MissedRow[] = [];
  for (const r of rows) {
    if (!r.name.trim()) { if (r.reason || r.type) out.push(r); continue; }
    const i = left.findIndex(w => nameKey(w.name) === nameKey(r.name));
    if (i < 0) { if (!r.auto) out.push(r); continue; }
    const [w] = left.splice(i, 1);
    out.push(r.auto ? { ...r, type: w.type || r.type, bid: w.bid } : { ...r, type: r.type || w.type });
  }
  return [...out, ...left];
}

export const choiceText = (picked: string[] | string, etc: string) =>
  (Array.isArray(picked) ? picked : picked ? [picked] : []).map(x => (x === OTHER ? `기타(${etc.trim()})` : x)).join(", ");

const filled = <T extends { name: string }>(rows: T[]) => rows.filter(r => r.name.trim());
/**
 * 외래환자는 치료 구분과 상관없이 항목마다 하루 한 번만 센다. 셈할 때만 쓰고 저장하지 않는다.
 * 같은 이름의 외래환자가 한 항목에 여러 줄이면 미실시는 첫 줄만 남기고, 추가처방·토요외래·점심은 둘째 줄부터 again 을 달아 인원에서 빼고 이미 나온 치료항목을 지운다.
 * 토요외래는 구분을 적지 않으므로 외래로 본다. 다른 사람이면 이름 뒤에 동명이인 표시(sameMark)가 있어 따로 센다.
 */
export function onceOut(e: EndReport): EndReport {
  const rx = <T extends { name: string; type: PatientType; items: string[]; etc: string; days?: number; again?: true; span?: number }>(rows: T[], out: (r: T) => boolean): T[] => {
    const seen = new Map<string, { first: T; items: Set<string> }>();
    return rows.flatMap(r => {
      if (!r.name.trim() || !out(r)) return [r];
      const key = nameKey(r.name), had = seen.get(key), of = (it: string) => (it === OTHER ? `${OTHER}:${r.etc.trim()}` : it);
      if (!had) { const first = { ...r, ...(r.days === undefined ? {} : { span: r.days }) }; seen.set(key, { first, items: new Set(r.items.map(of)) }); return [first]; }
      if (r.days !== undefined) had.first.span = Math.max(had.first.span ?? 0, r.days);
      const items = r.items.filter(it => !had.items.has(of(it)));
      for (const it of items) had.items.add(of(it));
      return items.length ? [{ ...r, items, again: true as const }] : [];
    });
  };
  const missed = new Set<string>(), isOut = (r: { type: PatientType }) => r.type === "외래";
  return {
    ...e, extra: rx(e.extra, isOut), saturday: rx(e.saturday, r => r.type !== "입원"), lunch: rx(e.lunch, isOut),
    missed: e.missed.filter(r => { if (!isOut(r) || !r.name.trim()) return true; const k = nameKey(r.name); if (missed.has(k)) return false; missed.add(k); return true; }),
  };
}
/** 셈할 때 쓰는 마감 보고 */
export const tallyEnd = (d: Partial<EndReport> | null | undefined) => onceOut(normalizeEnd(d));
/** 인원으로 세는 줄 */
export const headRows = <T extends { name: string; again?: true }>(rows: T[]) => filled(rows).filter(r => !r.again);

/** BID(하루 두 번)는 두 명으로 센다. */
export const heads = (rows: { name: string; bid?: boolean }[]) => filled(rows).reduce((n, r) => n + (r.bid ? 2 : 1), 0);

/** BID 일 때 이 치료항목을 몇 번 세나. 설정에서 「BID 2회 적용」을 끈 항목은 1회. */
export const itemTimes = (r: RxRow, item: string, cfg: Config) =>
  r.bid && !cfg.rxGroups.find(g => g.name === r.group)?.once.includes(item) ? 2 : 1;
/** 추가처방·토요외래 한 줄을 몇 명으로 세나. 2회 적용 항목이 하나라도 있으면(또는 항목을 안 골랐으면) BID 는 2명. */
export const rxTimes = (r: RxRow, cfg: Config) => (r.again ? 0 : r.bid && (!r.items.length || r.items.some(it => itemTimes(r, it, cfg) === 2)) ? 2 : 1);
export const rxHeads = (rows: RxRow[], cfg: Config) => filled(rows).reduce((n, r) => n + rxTimes(r, cfg), 0);

/** 추가처방 점수: 입원과 외래의 명당 점수가 다르고, 외래는 설정에 따라 일수를 곱한다. */
export const extraPoints = (rows: RxRow[], cfg: Config) => filled(rows).reduce((s, r) => {
  const w = cfg.weights;
  return s + rxTimes(r, cfg) * (r.type === "외래" ? w.extraOut * (w.extraOutDays ? Math.max(1, r.span ?? r.days) : 1) : w.extra);
}, 0);
/** 점심 치료의 치료실. 구분이 없던 예전 기록은 예전 점심 목록과 가장 많이 겹치는 치료실로 본다. */
export function lunchGroup(r: LunchRow, cfg: Config) {
  if (r.group || !r.items.length) return r.group;
  const same = (g: RxGroup) => g.items.filter(x => cfg.lunchItems.includes(x)).length;
  const g = [...cfg.rxGroups].sort((a, b) => same(b) - same(a))[0];
  return g && r.items.every(x => x === OTHER || g.items.includes(x)) ? g.name : "";
}

/** 보고 항목. 일일 보고 화면의 순서이고, 현황판의 행·통계의 항목·설정의 점수도 이 순서다. */
export const ITEM_KEYS = [
  "schedule", "am830", "missed", "d3", "tetrax", "lunch", "saturday", "extra", "consult", "experience", "praise", "complaint", "incident", "activity", "attendance",
] as const;
export type ItemKey = (typeof ITEM_KEYS)[number];
export const ITEM_LABEL: Record<ItemKey, string> = {
  schedule: "시간별 환자 스케줄", am830: "08:30 환자 치료", missed: "미실시 환자", extra: "추가처방", d3: "업무자동화 (3D)",
  tetrax: "업무자동화 (TETRAX)", praise: "칭찬", complaint: "불만", incident: "환자사건", saturday: "토요외래",
  lunch: "점심시간 치료", consult: "환자상담", experience: "환자경험 설명", activity: "기타 활동", attendance: "근태확인",
};
export const ITEM_NO: Record<ItemKey, string> = {
  schedule: "1", am830: "2", missed: "3", d3: "4", tetrax: "4", lunch: "5", saturday: "6", extra: "7",
  consult: "8", experience: "8", praise: "9", complaint: "9", incident: "10", activity: "11", attendance: "12",
};
export const ITEM_UNIT: Record<ItemKey, string> = {
  schedule: "명", am830: "회", missed: "명", extra: "명", d3: "건", tetrax: "건", praise: "건", complaint: "건",
  incident: "건", saturday: "명", lunch: "명", consult: "건", experience: "명", activity: "건", attendance: "점",
};

export type Expected = { start: boolean; end: boolean };
export type DayInput = {
  start?: StartReport | null; end?: EndReport | null; attendance?: number | null;
  /** 팀장이 수락한 기타 활동 점수. 근태확인 점수에 더한다. */
  activity?: number;
  /** 현황판 추가 항목(설정 boardItems)에 팀장이 넣은 값. 보고가 없는 날에도 점수에 더한다. */
  board?: Record<string, number>;
  /** 휴가인 날 */
  leave?: boolean;
  /** 치료실. 치료실별로 감춘 항목의 점수를 매기지 않는 데 쓴다. */
  part?: string;
  /** 보고를 냈어야 하는 때가 지났는지(reportExpected). 휴가면 보지 않는다. */
  expected?: Expected;
  /** 마감 시각을 넘겨 처음 낸 보고(isLate). 안 낸 것과 같은 점수를 매긴다. */
  late?: Partial<Expected>;
  /** 그날의 평균을 넣은 항목(fillOf). 현황판과 점수에만 쓴다. */
  fill?: Fill;
  /** 팀장이 고치기 전의 평균. fill 과 다르면 고친 값이 들어가 있다. */
  avg?: Fill;
  /** 팀이 근무한 평일에 이 사람이 일한 날(on)인가 휴가인 날(off)인가. 기간의 하루 평균을 낼 때 쓴다(fillPeriod). */
  shift?: "on" | "off";
};
export type Metrics = Record<string, number>;

const scored = (rows: ActivityRow[]) => rows.filter(r => r.kind);
/** 기타 활동으로 제안하는 점수: 긍정 +1, 부정 −1 */
export const activityProposal = (rows: ActivityRow[]) => scored(rows).reduce((n, r) => n + (r.kind === "긍정" ? 1 : -1), 0);
/** 수락할 때의 내용. 보고가 나중에 바뀌면 달라져서 다시 확인하게 된다. 적은 것이 없으면 빈 글. */
export const activityBasis = (end: unknown) => { const l = scored(normalizeEnd(end as Partial<EndReport>).activities).map(r => [r.kind, r.reason.trim()]); return l.length ? JSON.stringify(l) : ""; };
/** 팀장이 기타 활동을 확인한 기록. state 가 ok 이고 내용(basis)이 그대로일 때만 점수에 더한다. */
export type ActivityMark = { work_date: string; member_id: number; points: number; state: "ok" | "no"; basis: string; decided_by: string };
export const activityPoints = (mark: ActivityMark | undefined, end: unknown) => (mark?.state === "ok" && mark.basis && mark.basis === activityBasis(end) ? mark.points : 0);

/** 하루 한 사람의 항목별 수치(보고에 적은 건수). 추가 항목은 custom:<id>. */
export function metrics(day: DayInput, cfg: Config): Metrics {
  const e = day.end ? tallyEnd(day.end) : null;
  const m: Metrics = {
    schedule: day.start ? schedulePatients(normalizeStart(day.start), cfg.lunch).length : 0,
    am830: e?.am830 === "O" ? 1 : 0,
    missed: e ? heads(e.missed) : 0,
    extra: e ? rxHeads(e.extra, cfg) : 0,
    d3: e ? Number(e.d3) || 0 : 0,
    tetrax: e ? Number(e.tetrax) || 0 : 0,
    praise: e ? e.feedback.filter(f => f.kind === "칭찬" && (f.name || f.reason)).length : 0,
    complaint: e ? e.feedback.filter(f => f.kind === "불만" && (f.name || f.reason)).length : 0,
    incident: e ? e.incidents.filter(i => i.kind).length : 0,
    saturday: e ? headRows(e.saturday).length : 0,
    lunch: e ? headRows(e.lunch).length : 0,
    consult: e ? filled(e.consults).length : 0,
    experience: e ? filled(e.consults).filter(c => c.always).length : 0,
    activity: e ? scored(e.activities).length : 0,
    attendance: (Number(day.attendance) || 0) + (day.activity ?? 0),
  };
  for (const it of cfg.items) {
    const v = e?.custom[it.id];
    m[`custom:${it.id}`] = it.type === "ox" ? (v === "O" ? 1 : 0) : it.type === "number" ? Number(v) || 0 : Array.isArray(v) ? v.filter(x => x.trim()).length : 0;
  }
  for (const it of cfg.boardItems) m[boardKey(it.id)] = day.board?.[it.id] ?? 0;
  return m;
}
/** 현황판 추가 항목의 점수: 항목 열쇠마다 값 × 배율 */
export const boardPoints = (day: DayInput, cfg: Config): [string, number][] => (day.board ? cfg.boardItems.flatMap(it => { const v = day.board![it.id]; return v ? [[boardKey(it.id), v * it.weight] as [string, number]] : []; }) : []);

/** 항목 없이 저절로 붙는 점수의 이름 */
export const DUTY_LABEL = { noStart: "업무 시작 전 보고 보내지 않음", noEnd: "업무 마감 보고 보내지 않음", noMissed: "미실시 없음" } as const;
export type DutyKey = keyof typeof DUTY_LABEL;
export const DUTY_KEYS = Object.keys(DUTY_LABEL) as DutyKey[];
/** 팀장이 직접 정한 값을 board_scores 에 넣는 열쇠. duty:… 는 아래 세 줄, fill:… 은 평균을 대신하는 값이다. */
export const dutyId = (k: DutyKey) => `duty:${k}`;
export const fillId = (k: FillKey) => `fill:${k}`;
/** 하루의 횟수: 팀장이 정한 값이 있으면 그 값, 없으면 저절로 센 값(autoDuties) */
export function duties(day: DayInput, cfg: Config): Record<DutyKey, number> {
  const auto = autoDuties(day, cfg);
  return Object.fromEntries(DUTY_KEYS.map(k => [k, day.board?.[dutyId(k)] ?? Number(auto[k])])) as Record<DutyKey, number>;
}
/** 보고를 안 냈거나 늦게 냈거나 미실시가 없는 날인가. 휴가인 날은 미제출을 보지 않는다. */
export function autoDuties(day: DayInput, cfg: Config): Record<DutyKey, boolean> {
  const due = day.leave ? undefined : day.expected;
  return {
    noStart: !!due?.start && (!day.start || !!day.late?.start),
    noEnd: !!due?.end && (!day.end || !!day.late?.end),
    noMissed: !!day.end && !isHidden(cfg, "missed", day.part) && !heads(normalizeEnd(day.end).missed),
  };
}

export type Fill = Partial<Record<FillKey, number>>;
/** 마감 보고 한 건의 건수 */
export type DoneRow = { work_date: string; member_id: number; /** 「당일근무」를 골랐는가 */ duty?: number } & Record<FillKey, number>;
/** 항목 → 날짜 → 그날의 평균. 평균이 없는 날은 없다. */
export type Fills = Record<FillKey, Record<string, number>>;
type Person = { id: number; part: string; role: string; active?: number; created_at?: string };
export const isWorkday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay() % 6 !== 0 && !holidayOf(d);
const round2 = (n: number) => Math.round(n * 100 + 1e-7) / 100;
/** 그날 일했는가(on). 휴가인데도 마감 보고를 냈으면 일한 것으로 본다. 휴가면 off, 셀 것이 없는 날(주말, 공휴일, 팀이 아무도 보고하지 않은 날, 앞날)은 undefined. */
export function shiftOf(date: string, m: Person, day: { worked: Set<string>; leave: boolean; ended: boolean }): "on" | "off" | undefined {
  if (!isWorkday(date)) return undefined;
  if (day.ended) return "on";
  return m.active !== 0 && workDay(date, m, day.worked) ? (day.leave ? "off" : "on") : undefined;
}
/**
 * 날마다의 평균 = 맡은 사람들이 실제로 한 건수의 합 ÷ 그날 일한 맡은 사람 수(휴가 빼고, 보고를 안 낸 사람은 넣는다).
 * 점심시간 치료는 그날 「당일근무」인 사람만 맡은 사람으로 센다. 설정에서 고른 사람이어도 고르지 않은 날은 빼고, 고르지 않은 사람이어도 근무한 날은 넣는다.
 * 맡은 사람 가운데 마감 보고를 낸 사람이 없거나 모두 0건이면 평균이 없다. 미반영으로 둔 항목은 비운다.
 */
export function meanFills(rows: DoneRow[], members: Person[], leaves: Leave[], worked: Set<string>, cfg: Config): Fills {
  const at = new Map(rows.map(r => [`${r.work_date}|${r.member_id}`, r])), dates = [...new Set(rows.map(r => r.work_date))].filter(isWorkday);
  return Object.fromEntries(FILL_KEYS.map(k => {
    const list = cfg.roomFill[k] ? members.filter(m => k === "lunch" || isDoer(cfg, k, m)) : [], out: Record<string, number> = {};
    if (list.length) for (const d of dates) {
      let sum = 0, n = 0;
      for (const m of list) {
        const r = at.get(`${d}|${m.id}`);
        if (k === "lunch" && !(r && (r.duty || r.lunch))) continue;
        if (r) sum += r[k];
        if (shiftOf(d, m, { worked, leave: onLeave(leaves, m.id, d), ended: !!r }) === "on") n++;
      }
      if (n && round2(sum / n) > 0) out[d] = round2(sum / n);
    }
    return [k, out];
  })) as Fills;
}
/**
 * 이 사람의 그날에 평균을 넣을 항목. 한 건수가 평균보다 적으면 평균까지 올리고, 많으면 그대로 둔다(넣지 않는다).
 * 맡은 사람은 마감 보고를 냈을 때만 올린다(안 냈으면 0). 점심시간 치료는 「당일근무」가 아니면 맡지 않은 날이라, 맡은 사람도 보고와 상관없이 평균을 받는다. 맡지 않은 사람은 보고와 상관없이 일한 날이면 넣는다(팀장은 맡은 항목만). 휴가인 날은 아무것도 넣지 않는다.
 */
export function fillOf(fills: Fills | undefined, date: string, m: Person | undefined, end: unknown, shift: DayInput["shift"], cfg: Config): Fill | undefined {
  if (!fills || !m || shift !== "on") return undefined;
  const out: Fill = {};
  let e: ReturnType<typeof doneOf> | null = null;
  for (const k of FILL_KEYS) {
    const mean = fills[k]?.[date];
    if (!mean) continue;
    e ??= doneOf(end);
    if (isDoer(cfg, k, m) ? k !== "lunch" && !end : m.role === "leader" && !(k === "lunch" && e.duty)) continue;
    if (e[k] < mean) out[k] = mean;
  }
  return Object.keys(out).length ? out : undefined;
}
/** 마감 보고에 적은 건수(metrics 와 같은 기준) */
const doneOf = (end: unknown): Record<FillKey, number> & { duty: boolean } => {
  if (!end) return { d3: 0, tetrax: 0, lunch: 0, duty: false };
  const e = tallyEnd(end as EndReport);
  return { d3: Number(e.d3) || 0, tetrax: Number(e.tetrax) || 0, lunch: headRows(e.lunch).length, duty: lunchOnDuty(e) };
};
export type FillSum = { /** 일한 날 */ days: number; /** 일한 날의 합계와 하루 평균(건수, 점수) */ n: number; p: number; perN: number; perP: number; /** 휴가인 날만큼 하루 평균으로 채운 건수와 점수 */ offN: number; offP: number };
/**
 * 기간의 점수를 고르게 하는 항목: 하루 점수를 더해 일한 날로 나눈 하루 평균. 기간 합계에는 휴가인 날을 본인의 하루 평균으로 채워, 휴가를 쓴 사람이 불리하지 않게 한다.
 */
export function fillPeriod(days: DayInput[], cfg: Config): Partial<Record<FillKey, FillSum>> {
  const keys = FILL_KEYS.filter(k => cfg.roomFill[k] && !cfg.hidden.includes(k)), off = days.filter(d => d.shift === "off").length, on = days.filter(d => d.shift === "on");
  if (!keys.length) return {};
  const m = on.map(d => (d.end || d.fill ? { ...doneOf(d.end), ...d.fill } : null));
  return Object.fromEntries(keys.map(k => {
    let n = 0, p = 0;
    for (const x of m) if (x) { n += x[k]; p += round1(x[k] * cfg.weights[k]); }
    const c = on.length, perN = c ? n / c : 0, perP = c ? p / c : 0;
    return [k, { days: c, n, p, perN, perP, offN: perN * off, offP: round1(perP * off) }];
  }));
}
/** 기간 합계에 더할, 휴가인 날의 점수 */
export const offPoints = (days: DayInput[], cfg: Config) => (days.some(d => d.shift === "off") ? Object.values(fillPeriod(days, cfg)).reduce((n, x) => n + x.offP, 0) : 0);
/** 평균을 부여한 항목에 팀장이 고친 값(board_scores 의 fill:…)이 있으면 그 값을 쓴다. */
export const fixFill = (fill: Fill | undefined, board: Record<string, number> | undefined): Fill | undefined =>
  fill && board ? Object.fromEntries(Object.entries(fill).map(([k, v]) => [k, board[fillId(k as FillKey)] ?? v])) : fill;
/** 현황판에 적는 수치: 보고에 적은 건수에 부여한 평균(fill)을 넣은 것 */
export const boardMetrics = (day: DayInput, cfg: Config): Metrics => ({ ...metrics(day, cfg), ...day.fill });

/** 소수 둘째 자리에서 반올림. 0.35 × 3 같은 계산의 끝자리 오차를 먼저 없앤다. */
export const round1 = (n: number) => (Math.sign(n) * Math.round(Math.abs(n) * 10 + 1e-7)) / 10 || 0;
/**
 * 하루 한 사람의 항목별 점수. 0점은 넣지 않는다. 총 평가 점수는 언제나 이것을 더한 값이다.
 * 모두에게서 감춘 항목(hidden)은 현황판에 줄이 없으므로 점수도 매기지 않는다. 기타 활동은 근태확인에 들어간다.
 */
export function itemPoints(day: DayInput, cfg: Config): Record<string, number> {
  const m = boardMetrics(day, cfg), w = cfg.weights, e = day.end ? tallyEnd(day.end) : null, out: Record<string, number> = {};
  const put = (k: string, v: number) => { const p = round1(v); if (p && !cfg.hidden.includes(k)) out[k] = p; };
  for (const k of ["schedule", "missed", "d3", "tetrax", "lunch", "saturday", "consult", "experience", "praise", "complaint", "attendance"] as const) put(k, m[k] * w[k]);
  put("am830", e?.am830 === "O" ? w.am830O : e?.am830 === "X" ? w.am830X : 0);
  put("extra", extraPoints(e?.extra ?? [], cfg));
  put("incident", (e?.incidents ?? []).reduce((n, i) => n + (w.incident[i.kind] ?? 0), 0));
  for (const it of cfg.items) put(`custom:${it.id}`, (m[`custom:${it.id}`] ?? 0) * it.weight);
  for (const [k, v] of boardPoints(day, cfg)) put(k, v);
  for (const [k, n] of Object.entries(duties(day, cfg))) put(k, n * w[k as DutyKey]);
  return out;
}
export const score = (day: DayInput, cfg: Config) => round1(Object.values(itemPoints(day, cfg)).reduce((a, b) => a + b, 0));

/** 추가처방·토요외래·점심치료의 치료항목을 단가로 환산한 금액. */
export function fee(day: DayInput, cfg: Config) {
  if (!day.end) return 0;
  const e = tallyEnd(day.end);
  let sum = 0;
  for (const r of [...e.extra, ...e.saturday]) if (r.name.trim()) for (const it of r.items) sum += priceOf(cfg, r.group, it, r.etc) * itemTimes(r, it, cfg);
  for (const r of e.lunch) if (r.name.trim()) for (const it of r.items) sum += priceOf(cfg, lunchGroup(r, cfg), it, r.etc);
  return sum;
}

export const hasSevere = (end: EndReport | null | undefined) => !!end?.incidents?.some(i => SEVERE_INCIDENTS.includes(i.kind));

export type Period = "day" | "week" | "month" | "quarter" | "year" | "custom";
/** 부도율관리·현황판·통계·분석의 기간 단추. 날짜를 고르면 그날부터 1주일·1개월·3개월·1년(spanOf), 고르지 않으면 달력의 주·달·분기·해(periodRange)다. */
export const SPAN_PERIODS: [Period, string][] = [["day", "당일"], ["week", "주간"], ["month", "월간"], ["quarter", "분기별"], ["year", "년간"], ["custom", "기간별"]];
/** 분석 > 기타 활동 칸의 기간 */
export const ACTIVITY_PERIODS: [Period, string][] = SPAN_PERIODS.slice(2);
const SPAN_MONTHS: Partial<Record<Period, number>> = { month: 1, quarter: 3, year: 12 };
/** n 달 뒤(앞)의 같은 날. 없는 날이면 그달 마지막 날. */
export function addMonths(d: string, n: number) {
  const t = Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1 + n, y = Math.floor(t / 12), m = t % 12, last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return `${String(y).padStart(4, "0")}-${String(m + 1).padStart(2, "0")}-${String(Math.min(last, Number(d.slice(8)))).padStart(2, "0")}`;
}
/** 기준일부터 그 기간만큼. 12월 25일의 월간은 12월 25일 ~ 1월 24일이다. */
export function spanOf(period: Period, base: string, from = base, to = base): [string, string] {
  if (period === "week") return [base, addDays(base, 6)];
  const n = SPAN_MONTHS[period];
  return n ? [base, addDays(addMonths(base, n), -1)] : periodRange(period, base, from, to);
}
/** 같은 길이만큼 앞뒤로 옮긴 기준일. */
export const shiftSpan = (period: Period, base: string, dir: 1 | -1) => addMonths(addDays(base, dir * (period === "week" ? 7 : period === "day" ? 1 : 0)), dir * (SPAN_MONTHS[period] ?? 0));
/** n 년을 옮긴 같은 날짜. 2월 29일은 28일로 본다. */
export const shiftYear = (d: string, n: number) => { const y = Number(d.slice(0, 4)) + n, x = `${String(y).padStart(4, "0")}${d.slice(4)}`; return x.endsWith("-02-29") && new Date(Date.UTC(y, 1, 29)).getUTCMonth() !== 1 ? `${y}-02-28` : x; };
export function periodRange(period: Period, base: string, from: string, to: string): [string, string] {
  if (period === "year") return [`${base.slice(0, 4)}-01-01`, `${base.slice(0, 4)}-12-31`];
  if (period === "day") return [base, base];
  if (period === "week") {
    const dow = new Date(`${base}T00:00:00Z`).getUTCDay();
    const mon = addDays(base, -((dow + 6) % 7));
    return [mon, addDays(mon, 6)];
  }
  if (period === "month" || period === "quarter") {
    const y = Number(base.slice(0, 4)), mo = Number(base.slice(5, 7));
    const startM = period === "month" ? mo : Math.floor((mo - 1) / 3) * 3 + 1, len = period === "month" ? 1 : 3;
    const first = `${y}-${String(startM).padStart(2, "0")}-01`;
    const next = new Date(Date.UTC(y, startM - 1 + len, 1)).toISOString().slice(0, 10);
    return [first, addDays(next, -1)];
  }
  return from <= to ? [from, to] : [to, from];
}
/** 기간 단위로 한 칸 앞뒤로 옮긴 기준 날짜. */
export function shiftBase(period: Period, base: string, dir: 1 | -1) {
  if (period === "day") return addDays(base, dir);
  if (period === "week") return addDays(base, dir * 7);
  const n = period === "month" ? 1 : 3;
  const t = new Date(`${base.slice(0, 7)}-01T00:00:00Z`); t.setUTCMonth(t.getUTCMonth() + dir * n);
  return t.toISOString().slice(0, 10);
}
export const datesBetween = (from: string, to: string) => { const out: string[] = []; for (let d = from; d <= to && out.length < 400; d = addDays(d, 1)) out.push(d); return out; };

// --- 날짜·숫자 -----------------------------------------------------------------------------
export const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
export const todayKst = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};
export const dateKo = (d: string) => {
  const t = new Date(`${d}T00:00:00Z`);
  return `${t.getUTCFullYear()}년 ${t.getUTCMonth() + 1}월 ${t.getUTCDate()}일 (${WEEKDAYS[t.getUTCDay()]})`;
};
export const num = (n: number) => (Math.round(n * 10) / 10).toLocaleString("ko-KR");
export const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
export const timeKo = (iso: string) => {
  const t = new Date(iso);
  return t.toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Seoul" });
};

/** 팀장이 바꾼 이름이 있으면 그 이름. */
export const itemLabel = (cfg: Config, key: string) => cfg.itemLabels[key] || (ITEM_LABEL as Record<string, string>)[key] || cfg.items.find(i => `custom:${i.id}` === key)?.label || key;
/** 감춘 항목인가. part 를 주면 그 치료실에서만 감춘 것도 본다. */
export const isHidden = (cfg: Config, key: string, part?: string) => cfg.hidden.includes(key) || (!!part && !!cfg.partHidden[part]?.includes(key));
/** 그 치료실 사람이 쓰는 마감 보고의 설정 */
export const configFor = (cfg: Config, part: string): Config => (cfg.partHidden[part] ? { ...cfg, hidden: [...cfg.hidden, ...cfg.partHidden[part]] } : cfg);
// --- 휴가·보고할 날 -------------------------------------------------------------------------
export type Leave = { id: number; member_id: number; start_date: string; end_date: string };
/** 반차. 하루에 하나, half 는 am(오전) / pm(오후). 하루 휴가(leaves)와 따로 저장한다. */
export type Half = "am" | "pm";
export type HalfLeave = { id: number; member_id: number; day: string; half: Half };
export const HALF_LABEL: Record<Half, string> = { am: "오전반차", pm: "오후반차" };
export const halfOf = (list: HalfLeave[], memberId: number, date: string): Half | undefined => list.find(h => h.member_id === memberId && h.day === date)?.half;
/** 오전반차인 날은 09:00 시작 전 보고를, 오후반차인 날은 18:00 마감 보고를 안 내도 미제출로 보지 않는다. */
export const withHalf = (e: Expected, half?: Half): Expected => ({ start: e.start && half !== "am", end: e.end && half !== "pm" });
/** 오전·오후반차를 구별하는 색 */
export const HALF_COLOR: Record<Half, string> = { am: "#B45309", pm: "#4648A8" };
/** 휴가 달력에 누구나 넣는 행사. */
export type TeamEvent = { id: number; member_id: number; start_date: string; end_date: string; text: string; name: string };
/** 휴가 달력의 메모. shared 가 0 이면 쓴 사람에게만 보인다(서버가 다른 사람에게는 보내지 않는다). */
export type LeaveMemo = TeamEvent & { shared: number };
/** 그날 쉬는 시간. 휴가는 오전과 오후 모두, 반차는 그쪽만. 시작 전 보고의 오전반휴·오후반휴가 이대로 켜진다. */
export const offHalves = (leaves: Leave[], halves: HalfLeave[], memberId: number, date: string) => {
  const h = halfOf(halves, memberId, date), all = onLeave(leaves, memberId, date);
  return { am: all || h === "am", pm: all || h === "pm" };
};
export const onLeave = (leaves: Leave[], memberId: number, date: string) => leaves.some(l => l.member_id === memberId && l.start_date <= date && date <= l.end_date);

const kstDate = (utc: string) => { const t = Date.parse(`${utc.replace(" ", "T")}Z`); return Number.isFinite(t) ? new Date(t + 9 * 3600e3).toISOString().slice(0, 10) : ""; };
/** 이 시각(한국 시간)이 되도록 보고가 없으면 「보내지 않음」 점수를 매긴다. 나중에 보고를 내도 점수는 남는다. */
export const DUE = { start: "09:00", end: "18:00" } as const;
/**
 * 마감 시각을 넘겨 처음 낸 보고인가. 제때 낸 뒤 고친 것은 늦은 것이 아니다(submitted_at 은 처음 낸 시각).
 * 엑셀로 새로 넣은 보고는 실제로 낸 시각을 몰라서(submitted_at 이 빔, 예전 것은 두 시각이 같음) 늦은 것으로 보지 않는다.
 */
export function isLate(r: { work_date: string; kind: "start" | "end"; submitted_at: string; updated_at: string; edited_by: string }) {
  const t = Date.parse(r.submitted_at);
  if (!Number.isFinite(t) || (r.edited_by.endsWith("(엑셀)") && r.submitted_at === r.updated_at)) return false;
  return t >= Date.parse(`${r.work_date}T${DUE[r.kind]}:00+09:00`);
}
/** 오늘 어느 보고의 마감이 지났는지. 값이 바뀌면 점수를 다시 계산한다. */
export function dueNow(now = Date.now()): Expected & { today: string } {
  const k = new Date(now + 9 * 3600e3), hm = k.toISOString().slice(11, 16);
  return { today: k.toISOString().slice(0, 10), start: hm >= DUE.start, end: hm >= DUE.end };
}
/** 팀이 근무한 날인가: 오늘까지의 평일, 팀에서 누구라도 보고한 날(공휴일 제외), 명단에 들어온 뒤. 팀장은 보지 않는다. */
function workDay(date: string, m: { role: string; created_at?: string }, worked: Set<string>, today = dueNow().today) {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
  return dow >= 1 && dow <= 5 && date <= today && m.role !== "leader" && worked.has(date) && (!m.created_at || date >= kstDate(m.created_at));
}
/**
 * 보고를 냈어야 하는가: 팀이 근무한 날(workDay). 오늘은 DUE 시각부터.
 * 휴가는 따로 본다(dutyPoints).
 */
export function reportExpected(date: string, m: { role: string; created_at?: string }, worked: Set<string>, now = Date.now()): Expected {
  const t = dueNow(now), ok = workDay(date, m, worked, t.today);
  return { start: ok && (date < t.today || t.start), end: ok && (date < t.today || t.end) };
}

// --- 달력·팀장일지 ---------------------------------------------------------------------------
/** 달(YYYY-MM)의 달력에 나오는 날짜. 일요일부터 토요일까지 주 단위로 채운다. */
/** 달력에서 고른 날짜들. 이어진 날은 한 묶음이고, 묶음끼리는 겹치거나 붙어 있지 않다. */
export type DateRange = { start: string; end: string };
export function addRange(list: DateRange[], r: DateRange): DateRange[] {
  const out: DateRange[] = [];
  for (const x of [...list, r].sort((a, b) => a.start.localeCompare(b.start))) {
    const last = out[out.length - 1];
    if (last && x.start <= addDays(last.end, 1)) { if (x.end > last.end) last.end = x.end; }
    else out.push({ ...x });
  }
  return out;
}
export const inRanges = (list: DateRange[], d: string) => list.some(r => r.start <= d && d <= r.end);
export function toggleDay(list: DateRange[], d: string): DateRange[] {
  if (!inRanges(list, d)) return addRange(list, { start: d, end: d });
  return list.flatMap(r => (d < r.start || d > r.end ? [r] : [{ start: r.start, end: addDays(d, -1) }, { start: addDays(d, 1), end: r.end }].filter(x => x.start <= x.end)));
}
export const rangeDates = (list: DateRange[]) => list.flatMap(r => datesBetween(r.start, r.end));

/** 위쪽 메뉴. 순서는 사람마다 끌어서 바꾼다. */
export const MENUS = ["report", "schedule", "leave", "journal", "history", "jobs", "noshow", "admin", "stats", "analysis", "excel", "settings"] as const;
export type Menu = (typeof MENUS)[number];
export const MENU_LABEL: Record<Menu, string> = { report: "일일 보고", schedule: "전체스케줄", leave: "휴가", journal: "팀장일지", history: "내 이력", jobs: "직무관리", noshow: "부도율관리", admin: "현황판", stats: "통계", analysis: "분석", excel: "엑셀", settings: "설정" };
/** 메뉴마다 무엇을 하는 곳인지. 설정 > 보기 권한에서 가리키면 보인다. */
export const MENU_HELP: Record<Menu, string> = {
  report: "업무 시작 전 보고와 업무 마감 보고를 적어 내는 곳이에요. 팀장 지시사항도 여기서 받고 회신해요.",
  schedule: "모든 치료사의 하루 환자 스케줄을 한 표로 보여요. 팀원은 자기 환자만 고칠 수 있어요.",
  leave: "휴가, 반차, 대체휴가, 행사, 메모, 토요근무를 달력으로 보고 자기 휴가를 넣어요.",
  journal: "팀장이 날짜별로 적은 일지와 월별 중점사항을 봐요. 팀원은 읽기만 해요.",
  history: "자기가 낸 보고와 점수를 날짜별로 봐요.",
  jobs: "자기 주업무와 보조업무를 적고, 오늘할일을 체크해요. 팀장은 모두의 업무를 봐요(오늘할일은 본인만 봐요).",
  noshow: "미실시(부도) 환자를 모아 횟수와 부도율을 보고, 주시환자에게 문자나 카카오톡을 보내요.",
  admin: "모두의 하루 보고를 한 표로 모아 봐요. 팀원은 보기만 하고 고칠 수 없어요.",
  stats: "기간과 치료실, 치료사를 골라 항목별 그래프와 표를 봐요.",
  analysis: "팀, 파트, 개인별로 지난 기간이나 전년과 견주어 분석해요.",
  excel: "메뉴마다의 엑셀을 한곳에서 내려받고 올려요. 볼 수 있는 메뉴의 자료만 나오고, 올리기는 그 메뉴를 고칠 수 있는 만큼만 돼요.",
  settings: "팀원, 권한, 치료항목, 수가, 점수 기준을 봐요. 팀원은 읽기만 하고 바꾸기는 팀장만 해요.",
};
/** 설정에서 따로 켜 주는 고치기 권한. 처음에는 아무도 없다. menu 는 그 메뉴에 권한자임을 표시하는 곳. */
export const GRANTS = [
  { key: "schedule_editors", label: "모두의 스케줄 고치기", menu: "schedule", help: "전체스케줄에서 다른 치료사의 환자도 넣고, 고치고, 옮길 수 있어요." },
  { key: "memo_editors", label: "휴가 메모 고치기", menu: "leave", help: "휴가 달력에서 다른 사람이 쓴 「전체보기」 메모를 고치고 지울 수 있어요." },
  { key: "saturday_editors", label: "토요근무표 고치기", menu: "leave", help: "휴가 달력의 토요근무를 추가하고, 지우고, 다른 토요일로 옮길 수 있어요. 자동으로 작성하는 것은 팀장만 해요." },
  { key: "comp_editors", label: "대체휴가 입력하기", menu: "leave", help: "모든 팀원의 대체휴가(발생·소요 시간)를 보고, 넣고, 고치고, 지울 수 있어요. 받지 않은 팀원은 자기 것을 보기만 해요." },
  { key: "watch_editors", label: "주시 기준 정하기", menu: "noshow", help: "부도율관리에서 주시환자로 볼 횟수와 부도율 기준을 바꿀 수 있어요." },
] as const satisfies readonly { key: string; label: string; menu: Menu; help: string }[];
export type Grant = (typeof GRANTS)[number]["key"];
/** 한 팀원의 권한을 글 목록으로: view:메뉴, edit:고치기 권한, delegate(위임 관리자). 바뀐 것을 알릴 때 견준다. */
export const accessName = (k: string) => k === "delegate" ? "관리자 위임(현황판·통계·분석·엑셀 고치기)" : k.startsWith("view:") ? `${MENU_LABEL[k.slice(5) as Menu] ?? "없어진 메뉴"} 보기` : GRANTS.find(g => `edit:${g.key}` === k)?.label ?? "없어진 권한";

/** 저장된 순서를 쓰되, 없는 메뉴는 원래 순서대로 뒤에 붙인다. */
export function menuOrder(raw: unknown): Menu[] {
  const saved = Array.isArray(raw) ? [...new Set(raw)].filter((k): k is Menu => (MENUS as readonly unknown[]).includes(k)) : [];
  return [...saved, ...MENUS.filter(k => !saved.includes(k))];
}
/** 위쪽 메뉴에 사람마다 정한 색. 정하지 않은 메뉴는 무색이다. */
export type MenuColors = Partial<Record<Menu, string>>;
export const cleanMenuColors = (raw: unknown): MenuColors => Object.fromEntries(Object.entries((raw ?? {}) as Record<string, unknown>).filter(([k, v]) => (MENUS as readonly string[]).includes(k) && typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v)));
/** 팀장이 팀원에게 따로 줄 수 있는 보기 권한. REPORT_VIEWS 는 같은 자료(/admin/range)를 읽는 메뉴, ADMIN_VIEWS 는 위임 관리자에게 늘 있는 메뉴. */
export const REPORT_VIEWS = ["admin", "stats", "analysis", "excel"] as const satisfies readonly Menu[];
export const ADMIN_VIEWS = [...REPORT_VIEWS, "schedule", "noshow"] as const satisfies readonly Menu[];
/** 따로 빼지 않으면 누구나 보는 메뉴. 전체스케줄에서 팀원은 자기 환자만 고친다. */
export const BASE_VIEWS = ["report", "leave", "schedule", "noshow"] as const satisfies readonly Menu[];
export const VIEW_MENUS = [...BASE_VIEWS, ...REPORT_VIEWS, "journal", "settings"] as const satisfies readonly Menu[];
export type View = (typeof VIEW_MENUS)[number];
export type Views = Record<string, View[]>;
/** 이 팀원이 볼 수 있는 메뉴. 정한 적이 없으면 기본 메뉴만 본다. */
export const viewsOf = (views: Views, id: number): View[] => views[id] ?? [...BASE_VIEWS];
/** 팀원 id → 볼 수 있는 메뉴. 빈 목록은 모두 뺀 것이다. */
export function cleanViews(raw: unknown): Views {
  const src: [string, unknown][] = raw && typeof raw === "object" ? Object.entries(raw) : [];
  const out: Views = {};
  for (const [id, v] of src.slice(0, 200)) {
    if (/^[1-9]\d*$/.test(id) && Array.isArray(v)) out[id] = VIEW_MENUS.filter(k => v.includes(k));
  }
  return out;
}
/**
 * 저장된 보기 권한을 읽는다. 지금은 { v: 4, views }. v 3 에서는 부도율관리가, v 2 에서는 전체스케줄도 기본이 아니었으므로 켠 채로 읽고,
 * 그 전 것에는 일일 보고·휴가도 없었으므로(모두에게 보였다) 함께 켠다.
 * 더 예전에는 id 목록만 있었고 현황판·통계·분석을 함께 볼 수 있었다.
 */
export function storedViews(raw: unknown): Views {
  const r = raw as { v?: unknown; views?: unknown } | null;
  if (r && !Array.isArray(r) && r.v === 4) return cleanViews(r.views);
  if (r && !Array.isArray(r) && (r.v === 3 || r.v === 2)) return Object.fromEntries(Object.entries(cleanViews(r.views)).map(([id, l]) => [id, VIEW_MENUS.filter(k => k === "noshow" || (k === "schedule" && r.v === 2) || l.includes(k))]));
  const old = cleanViews(Array.isArray(raw) ? Object.fromEntries(raw.map(id => [String(id), ["admin", "stats", "analysis"]])) : raw);
  return Object.fromEntries(Object.entries(old).map(([id, l]) => [id, VIEW_MENUS.filter(k => l.includes(k) || (BASE_VIEWS as readonly View[]).includes(k))]));
}

export function monthWeeks(month: string): (string | null)[][] {
  const first = `${month}-01`, days: (string | null)[] = [...Array(new Date(`${first}T00:00:00Z`).getUTCDay()).fill(null), ...datesBetween(first, periodRange("month", first, "", "")[1])];
  while (days.length % 7) days.push(null);
  return Array.from({ length: days.length / 7 }, (_, i) => days.slice(i * 7, i * 7 + 7));
}
const dayGap = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400e3);
/** 달력에서 from 날에 잡은 기간을 to 날로 끌었을 때의 새 기간. 길이는 그대로다. */
export const shiftRange = (r: DateRange, from: string, to: string): DateRange => ({ start: addDays(r.start, dayGap(from, to)), end: addDays(r.end, dayGap(from, to)) });
/** 일지를 from 날에서 to 날로 끌었을 때의 시작일과 끝나는 날. 매월·매년 반복은 놓은 날의 날짜(며칠)나 요일(몇째 무슨 요일)을 따른다. */
export function shiftJournal(e: JournalEntry, from: string, to: string): { date: string; until: string | null } {
  let date = shiftRange({ start: e.work_date, end: e.work_date }, from, to).start;
  if (e.repeat && e.repeat !== "week") {
    const n = (d: string) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1, t = n(e.work_date) + n(to) - n(from);
    const m = `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`, last = periodRange("month", `${m}-01`, "", "")[1];
    date = e.repeat === "month" || e.repeat === "year" ? [`${m}-${to.slice(8)}`, last].sort()[0] : sameWeekday(to, m);
  }
  return { date, until: e.repeat_until && addDays(e.repeat_until, dayGap(e.work_date, date)) };
}
export type JournalEntry = { id: number; work_date: string; item: string; item_name: string; text: string; repeat: JournalRepeat; repeat_until: string | null; /** HH:MM. 적지 않았으면 비어 있다 */ time?: string | null; sort?: number | null; checked?: string[] };
/** 하루 안의 일지 순서: 시각을 적은 것이 시간순으로 먼저, 그다음은 끌어서 정한 순서, 먼저 넣은 순서. */
const minutesOf = (t?: string | null) => (t ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : 9999);
export const byJournalTime = (a: JournalEntry, b: JournalEntry) => minutesOf(a.time) - minutesOf(b.time) || (a.sort ?? 1e9) - (b.sort ?? 1e9) || a.id - b.id;
/** 월별 중점사항. state 는 보고 있는 달 기준: done(실행), carried(다음 달로 넘김), 없으면 아직. */
export type Goal = { id: number; month: string; text: string; yearly: number; state: "done" | "carried" | null };
/** YYYY-MM 에 n 달을 더한다. */
export const shiftMonth = (ym: string, n: number) => {
  const t = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1 + n;
  return `${String(Math.floor(t / 12)).padStart(4, "0")}-${String((t % 12) + 1).padStart(2, "0")}`;
};
/** 그달의 몇째 요일인가(1~5). 다섯째는 없는 달이 있어 「마지막」으로 본다. */
export const nthOf = (d: string) => Math.ceil(Number(d.slice(8)) / 7);
/** d 와 같은 몇째 무슨 요일이 month(YYYY-MM) 달에서는 며칠인가 */
export function sameWeekday(d: string, month: string) {
  const dow = (x: string) => new Date(`${x}T00:00:00Z`).getUTCDay(), first = `${month}-01`;
  const day = 1 + ((dow(d) - dow(first) + 7) % 7) + (nthOf(d) - 1) * 7, last = Number(periodRange("month", first, "", "")[1].slice(8));
  return `${month}-${String(day > last ? day - 7 : day).padStart(2, "0")}`;
}
/** 「첫째 월요일」 */
export const weekdayText = (d: string) => `${["첫째", "둘째", "셋째", "넷째", "마지막"][nthOf(d) - 1]} ${WEEKDAYS[new Date(`${d}T00:00:00Z`).getUTCDay()]}요일`;
/** 이 일지가 그날 보이는가. 매월 31일처럼 없는 날은 그달 마지막 날로 본다. */
export function journalOn(e: JournalEntry, date: string) {
  if (date === e.work_date) return true;
  if (!e.repeat || date < e.work_date || (e.repeat_until && date > e.repeat_until)) return false;
  if (e.repeat === "week") return (Date.parse(`${date}T00:00:00Z`) - Date.parse(`${e.work_date}T00:00:00Z`)) % (7 * 86400e3) === 0;
  if (e.repeat.startsWith("year") && date.slice(5, 7) !== e.work_date.slice(5, 7)) return false;
  if (e.repeat === "monthw" || e.repeat === "yearw") return date === sameWeekday(e.work_date, date.slice(0, 7));
  const last = periodRange("month", date, "", "")[1].slice(8), want = e.work_date.slice(8);
  return date.slice(8) === (want > last ? last : want);
}
/** 새벽 1시부터 아침 9시 전까지는 시작 전 보고, 나머지는 마감 보고. */
export const kindByHour = (now = Date.now()): "start" | "end" => { const h = new Date(now + 9 * 3600e3).getUTCHours(); return h >= 1 && h < 9 ? "start" : "end"; };

// --- 개인 설정(묶음 버튼) -------------------------------------------------------
export type RxBundle = { group: string; items: string[]; etc: string };
export type RxPrefs = { bundles: (RxBundle | null)[] };
/** 맨 위 값은 추가처방, 토요외래와 점심시간 치료는 따로 저장한다. */
export type Prefs = RxPrefs & { saturday: RxPrefs; lunch: RxPrefs };
export const BUNDLES = 5;
/** 화면에서 고른 것 가운데 어느 PC 에서 로그인해도 따라오는 것. 고른 적이 없으면 비어 있다. */
export type UiPrefs = {
  /** 전체스케줄의 장비사용 창 */ gear?: boolean;
  /** 통계의 「팀장 포함」 */ statsLeader?: boolean;
  /** 설정에서 펴 둔 칸 */ settingsOpen?: string[];
  /** 문자·카카오톡에 적어 둔 내용 */ smsText?: string;
};
export function cleanUi(raw: unknown): UiPrefs {
  const r = (raw ?? {}) as Record<string, unknown>;
  return {
    ...(typeof r.gear === "boolean" ? { gear: r.gear } : {}), ...(typeof r.statsLeader === "boolean" ? { statsLeader: r.statsLeader } : {}),
    ...(Array.isArray(r.settingsOpen) ? { settingsOpen: [...new Set(r.settingsOpen.map(x => str(x).slice(0, 40)))].slice(0, 40) } : {}),
    ...(typeof r.smsText === "string" ? { smsText: r.smsText.slice(0, 2000) } : {}),
  };
}
export function cleanPrefs(raw: unknown): Prefs {
  const r = (raw ?? {}) as Record<string, unknown>;
  return { ...rxPrefs(r), saturday: rxPrefs(r.saturday), lunch: rxPrefs(r.lunch) };
}
function rxPrefs(raw: unknown): RxPrefs {
  const r = (raw ?? {}) as Record<string, unknown>, list = arr(r.bundles);
  return {
    bundles: Array.from({ length: BUNDLES }, (_, i) => {
      const b = list[i], items = [...new Set(arr(b?.items).map(x => fixTx(String(x)).slice(0, 40)))].slice(0, 60);
      return items.length ? { group: str(b?.group).slice(0, 40), items, etc: str(b?.etc).slice(0, 200) } : null;
    }),
  };
}

/** 팀원 id → 한 해 전체 휴가수(0.5일 단위). 0 이나 빈 값은 정하지 않은 것이다. */
export function cleanTotals(raw: unknown): Record<string, number> {
  const src: [string, unknown][] = raw && typeof raw === "object" ? Object.entries(raw) : [];
  return Object.fromEntries(src.slice(0, 200).map(([id, v]) => [id, Math.round(Number(v) * 2) / 2] as const).filter(([id, v]) => /^[1-9]\d*$/.test(id) && v > 0 && v <= 366));
}

/** 팀장일지 달력이 차지하는 너비(%). 사람마다 저장하고, 0 이면 처음 너비. */
export const cleanWidth = (v: unknown) => { const n = Math.round(Number(v) * 10) / 10; return n >= 30 && n <= 85 ? n : 0; };

export const isSaturday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay() === 6;
