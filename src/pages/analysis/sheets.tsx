import type { Screen } from "../../components/Screens";
import { PARTS, dateKo } from "../../domain";
import { aggregate } from "../../lib/analysis";
import type { Ctx } from "./Layout";
import More from "./More";
import Part from "./Part";
import Person from "./Person";
import Team from "./Team";

/** 엑셀에 담을 분석 화면: 네 가지 분석과, 보고가 있는 팀원마다 한 장 */
export function analysisScreens(c: Omit<Ctx, "act">): Screen[] {
  const say = (f: string, t: string) => (f === t ? dateKo(f) : `${dateKo(f)} ~ ${dateKo(t)}`);
  const page = (title: string, node: React.ReactNode, name = title): Screen => ({ name, node: (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div><h1 className="text-[24px] font-bold text-[#10263A]">{title}</h1><p className="text-[15px] text-[#5B7180]">{say(c.cur.from, c.cur.to)}{c.prev && ` (${c.was} ${say(c.prev.from, c.prev.to)})`}</p></div>
      {node}
    </div>
  ) });
  const people = [...PARTS, "관리"].flatMap(p => c.members.filter(m => m.part === p)).filter(m => aggregate(c.cur.idx, [m], c.cur.dates, c.cfg).pd);
  return [
    page("물리치료팀 분석", <Team />), page("치료실별 분석", <Part />), page("개인별 분석: 팀원 전체", <Person first="all" />, "팀원 전체"),
    ...people.map(m => page(`개인별 분석: ${m.name}`, <Person first={String(m.id)} />, m.name)), page("분석 더보기", <More />),
  ];
}
