import { useEffect, useState } from "react";
import { type EndReport, type StartReport, dateKo, fee, hasSevere, metrics, num, score, timeKo, won } from "../domain";
import { api } from "../lib/api";
import { useSession } from "../lib/session";

type Row = { work_date: string; kind: "start" | "end"; data: unknown; updated_at: string; edited_by: string };

export default function History() {
  const { config } = useSession();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [att, setAtt] = useState<Record<string, number>>({});
  const [error, setError] = useState("");

  useEffect(() => {
    api<{ reports: Row[]; attendance: { work_date: string; score: number }[] }>("/api/reports/history")
      .then(r => { setRows(r.reports); setAtt(Object.fromEntries(r.attendance.map(a => [a.work_date, a.score]))); })
      .catch(e => setError(e.message));
  }, []);

  const days = [...new Set((rows ?? []).map(r => r.work_date))];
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
                const day = { start: s?.data as StartReport, end: e?.data as EndReport, attendance: att[d] };
                const m = metrics(day, config);
                return (
                  <tr key={d} className="border-t border-[#E6ECF0]">
                    <td className="px-4 py-3 font-medium">{dateKo(d)}{hasSevere(day.end) && <span className="ml-2 rounded bg-[#C0352B] px-1.5 py-0.5 text-xs text-white">위해사건</span>}</td>
                    <td className="px-3 py-3 text-sm text-[#3B5566]">{s ? timeKo(s.updated_at) : "—"}</td>
                    <td className="px-3 py-3 text-sm text-[#3B5566]">{e ? timeKo(e.updated_at) : "—"}{e?.edited_by && <span className="block text-xs text-[#A86A00]">{e.edited_by} 수정</span>}</td>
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
