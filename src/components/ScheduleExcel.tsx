import { api } from "../lib/api";
import { type DayData, canEditSchedule } from "../lib/schedule";
import { useSession } from "../lib/session";
import ExcelBar from "./ExcelBar";

const excel = () => import("../lib/excelSchedule");

/** 전체스케줄 엑셀 내려받기·올리기·빈양식. 올리면 달라지는 것을 먼저 보여 주고, 확인해야 저장한다. */
export default function ScheduleExcel({ date, screen, canUpload, onSaved }: { date: string; /** 엑셀 첫 시트에 옮길 화면 */ screen: () => HTMLElement | null; canUpload: boolean; onSaved: () => void }) {
  const { me, today, config, can } = useSession();
  const down = async () => { const el = screen(), [x, d, { copyScreen }] = await Promise.all([excel(), api<DayData>(`/api/schedule?date=${date}`), import("../lib/xl/frame")]); x.downloadSchedule(d, date, config, el ? await copyScreen(el, "전체스케줄 화면") : undefined); };
  const up = async (file: File) => {
    const p = await (await excel()).schedulePlan(file, config, today, (id, d, day) => canEditSchedule({ all: day.all, canReport: can("report"), me: me!.id, today }, id, d));
    if (!p) throw new Error("「스케줄」 시트가 없어요. 엑셀을 내려받거나 빈양식을 받아 그 모양대로 적어 주세요");
    return p;
  };
  const blank = async () => { const [x, { download }] = await Promise.all([excel(), import("../lib/excel")]); download(x.scheduleBlank(date, me!), "전체스케줄_빈양식.xlsx"); };
  return <ExcelBar className="ml-auto" down={down} up={canUpload ? up : undefined} blank={canUpload ? blank : undefined} onSaved={onSaved} />;
}
