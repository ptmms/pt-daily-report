import { useEffect, useState } from "react";
import { type EndReport, HALF_LABEL, type HalfLeave, type Leave, type StartReport, dateKo, datesBetween, halfOf, onLeave, reportExpected, todayKst, fee, hasSevere, isLate, metrics, num, score, timeKo, withHalf, won } from "../domain";
import { api } from "../lib/api";
import { useSession } from "../lib/session";

type Row = { work_date: string; kind: "start" | "end"; data: unknown; submitted_at: string; updated_at: string; edited_by: string };

export default function History() {
  const { config, me } = useSession();
  const [info, setInfo] = useState<{ leaves: Leave[]; halves: HalfLeave[]; worked: Set<string>; created_at?: string }>({ leaves: [], halves: [], worked: new Set() });
  const [rows, setRows] = useState<Row[] | null>(null);
  const [att, setAtt] = useState<Record<string, number>>({});
  const [error, setError] = useState("");

  useEffect(() => {
    api<{ reports: Row[]; attendance: { work_date: string; score: number }[]; leaves: Leave[]; halves: HalfLeave[]; worked: string[]; created_at?: string }>("/api/reports/history")
      .then(r => {
        setInfo({ leaves: r.leaves, halves: r.halves, worked: new Set(r.worked), created_at: r.created_at }); setRows(r.reports); setAtt(Object.fromEntries(r.attendance.map(a => [a.work_date, a.score]))); })
      .catch(e => setError(e.message));
  }, []);

  const reported = new Set((rows ?? []).map(r => r.work_date));
  const half = (d: string) => (me ? halfOf(info.halves, me.id, d) : undefined);
  const expectedOn = (d: string) => (me ? withHalf(reportExpected(d, { role: me.role, created_at: info.created_at }, info.worked), half(d)) : undefined);
  const isExpected = (d: string) => { const x = expectedOn(d); return !!x && (x.start || x.end); };
  const isLeave = (d: string) => !!me && onLeave(info.leaves, me.id, d);
  // 첫 보고부터 오늘까지: 보고한 날에, 휴가인 날과 보고를 안 낸 날도 같이 보여 준다.
  const oldest = [...reported].sort()[0], last = [...reported, todayKst()].sort().at(-1)!;
  const from = oldest && datesBetween(oldest, last).length >= 400 ? null : oldest;
  const days = (from ? datesBetween(from, last).filter(d => reported.has(d) || isLeave(d) || isExpected(d)) : [...reported].sort()).reverse();
  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <h1 className="text-[26px] font-bold tracking-[-0.02em]">내 보고 이력</h1>
      <p className="mt-1 text-[15px] text-[#5B7180]">최근 보고를 날짜별로 모아 봤어요. 점수와 수가는 팀장이 정한 기준으로 계산돼요.</p>
      {error && <p role="alert" className="mt-4 text-[#A42A22]">{error}</p>}
      {rows && !days.length && <p className="mt-10 rounded-lg bg-white p-8 text-center text-[#5B7180] shadow-[0_0_0_1px_#DCE5EA]">아직 제출한 보고가 없어요. 일일 보고에서 첫 보고를 올려 주세요.</p>}
      {days.length > 0 && (
        <div className="mt-6 overflow-x-auto rounded-lg bg-white shadow-[0_0_0_1px_#DCE5EA]">
          <table className="w-full min-w-[720px] text-[15px]">
            <thead className="bg-[#F5F8FA] text-left text-sm text-[#5B7180]">
              <tr>
                <th className="px-4 py-3 font-medium">날짜</th><th className="px-3 py-3 font-medium">시작 전</th><th className="px-3 py-3 font-medium">마감</th>
                <th className="px-3 py-3 text-right font-medium">스케줄</th><th className="px-3 py-3 text-right font-medium">추가처방</th>
                <th className="px-3 py-3 text-right font-medium">3D·TETRAX</th><th className="px-3 py-3 text-right font-medium">상담</th>
                <th className="px-3 py-3 text-right font-medium">환산 수가</th><th className="px-4 py-3 text-right font-medium">점수</th>
              </tr>
            </thead>
            <tbody>
              {days.map(d => {
                const s = rows!.find(r => r.work_date === d && r.kind === "start");
                const e = rows!.find(r => r.work_date === d && r.kind === "end");
                const day = { start: s?.data as StartReport, end: e?.data as EndReport, attendance: att[d], leave: isLeave(d), expected: expectedOn(d), late: { start: !!s && isLate(s), end: !!e && isLate(e) } };
                const late = (k: "start" | "end") => !day.leave && day.expected?.[k] && day.late[k] && <span className="ml-1.5 rounded bg-[#FDECEA] px-1.5 py-0.5 text-xs text-[#A42A22]">늦음</span>;
                const none = (k: "start" | "end") => day.leave ? <span className="rounded bg-[#FCE8EF] px-1.5 py-0.5 text-[#8A1F44]">휴가</span> : day.expected?.[k] ? <span className="text-[#A42A22]">안 냄</span> : "—";
                const m = metrics(day, config);
                return (
                  <tr key={d} className="border-t border-[#E6ECF0]">
                    <td className="px-4 py-3 font-medium">{dateKo(d)}{half(d) && <span className="ml-2 rounded bg-[#FFF4DC] px-1.5 py-0.5 text-xs text-[#7A5200]">{HALF_LABEL[half(d)!]}</span>}{hasSevere(day.end) && <span className="ml-2 rounded bg-[#C0352B] px-1.5 py-0.5 text-xs text-white">위해사건</span>}</td>
                    <td className="px-3 py-3 text-sm text-[#3B5566]">{s ? timeKo(s.updated_at) : none("start")}{late("start")}</td>
                    <td className="px-3 py-3 text-sm text-[#3B5566]">{e ? timeKo(e.updated_at) : none("end")}{late("end")}{e?.edited_by && <span className="block text-xs text-[#A86A00]">{e.edited_by} 수정</span>}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{m.schedule}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{m.extra}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{m.d3} · {m.tetrax}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{m.consult}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{won(fee(day, config))}</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">{num(score(day, config))}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
