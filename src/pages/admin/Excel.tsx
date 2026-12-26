import { useState } from "react";
import ExcelTools from "../../components/ExcelTools";
import { useScreens } from "../../components/Screens";
import { inputCls } from "../../components/fields";
import { fetchRange } from "../../lib/adminData";
import { useSession } from "../../lib/session";

export default function Excel() {
  const { today, admin, ui } = useSession();
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const { draw, holder } = useScreens();
  const make = async () => {
    const [x, s, data] = await Promise.all([import("../../lib/excel"), import("./StatsView"), fetchRange(from, to)]);
    x.download([...await draw(s.statScreens(data, from, to, ui.statsLeader !== false)), ...x.buildWorkbook(data, from, to)], `물리치료팀_업무보고_${from}_${to}.xlsx`);
  };

  return (
    <main className="mx-auto max-w-4xl px-4 py-6 sm:px-6">
      <h1 className="text-[24px] font-bold tracking-[-0.02em]">엑셀 데이터 관리</h1>
      <section className="mt-5 rounded-lg bg-white p-6 shadow-[0_0_0_1px_#DCE5EA]">
        <p className="text-[15px] leading-7 text-[#5B7180] [word-break:keep-all]">
          내려받으면 통계 화면과 같은 모양의 치료실·개인 비교(그래프 포함), 그리고 일일집계, 상세내역, 수가및점수통계 표가 든 .xlsx 파일이 만들어져요.
          {admin && "빈 양식이나 내려받은 파일의 「상세내역」 시트를 채워 올리면 과거 보고를 한꺼번에 넣거나 고칠 수 있어요. 현황판과 통계 화면에도 같은 버튼이 있어요."}
        </p>
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <label className="grid gap-1 text-sm font-medium">시작일<input type="date" value={from} onChange={e => setFrom(e.target.value)} className={inputCls} /></label>
          <label className="grid gap-1 text-sm font-medium">종료일<input type="date" value={to} onChange={e => setTo(e.target.value)} className={inputCls} /></label>
        </div>
        {from > to && <p className="mt-2 text-sm text-[#A42A22]">종료일이 시작일보다 앞서요</p>}
        <div className="mt-4"><ExcelTools from={from} to={to} canUpload={admin} make={make} large /></div>
      </section>
      {holder}
    </main>
  );
}
