// 개인별 분석의 「총평」: 분석과 통계의 숫자, 총평에 반영하기로 한 외부데이터를 팀장이 직원과 상담할 때 그대로 말할 수 있는 말투로 쓴다.
// 프로그램 안에서 숫자만 보고 쓰며, 밖으로 아무것도 보내지 않는다. 다른 직원의 이름은 넣지 않는다.
import { MAIN_TX, type Member, num } from "../domain";
import { type Agg, DOW, KPI, fmtU, josa, top } from "./analysis";
import { type ExtItem, highGood, inOrder, josa2, lowGood, mean, peopleTable, ro, sameScale } from "./ext";
import { extraValue } from "./extraStats";
import type { compareTo } from "./insights";

export type Review = { parts: { title: string; text: string }[]; /** 이 사람의 이름이 없어 넣지 못한 외부데이터 */ missed: string[]; used: string[] };
type Say = { w: number; text: string; /** 마무리에서 부탁할 말 */ ask?: string };

/** 「12월 한 달」「10월 1일부터 12월 30일까지」 */
export function spanText(from: string, to: string, today: string) {
  const md = (d: string) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8))}일`, y = from.slice(0, 4), end = new Date(Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)), 0)).getUTCDate() === Number(to.slice(8));
  if (from === to) return `${md(from)} 하루`;
  const here = y === today.slice(0, 4) ? "" : `${y}년 `;
  if (to > today) return from <= today ? `${here}${md(from)}부터 오늘까지` : `${here}${md(from)}부터 ${md(to)}까지`;
  if (from.endsWith("-01") && end) {
    if (from.slice(0, 7) === to.slice(0, 7)) return `${here}${Number(from.slice(5, 7))}월 한 달`;
    if (from.slice(5) === "01-01" && to.slice(5) === "12-31" && y === to.slice(0, 4)) return `${y}년 한 해`;
    if (y === to.slice(0, 4)) return `${here}${Number(from.slice(5, 7))}월부터 ${Number(to.slice(5, 7))}월까지`;
  }
  return `${here}${md(from)}부터 ${y === to.slice(0, 4) ? "" : `${to.slice(0, 4)}년 `}${md(to)}까지`;
}

/** 말로 읽기 쉽게 소수 첫째 자리까지만 */
const say1 = (n: number, pct = false) => `${num(n)}${pct ? "%" : ""}`;
/** 외부데이터에서 이 사람의 줄을 찾아 말로 옮긴다. */
function extSays(items: ExtItem[], m: Member, members: Member[]) {
  const good: string[] = [], care: string[] = [], plain: string[] = [], missed: string[] = [], used: string[] = [];
  for (const it of items) {
    const f = peopleTable(it.table, members), at = f ? f.who.flatMap((w, i) => (w?.id === m.id ? [i] : [])) : [];
    if (!f || !at.length) { missed.push(it.name); continue; }
    used.push(it.name);
    const { t } = f, src = josa2(it.name, "을", "를"), mine = at.map(i => t.rows[i]), rest = t.rows.filter((_, i) => f.who[i]);
    // 월·분기처럼 차례가 있는 칸이면 흐름을, 아니면 항목마다 견준다.
    if (inOrder(t.cols)) {
      for (const r of mine.slice(0, 2)) {
        const on = r.v.flatMap((n, i) => (n === null ? [] : [{ n, i }]));
        if (!on.length) continue;
        const a = on[0], b = on[on.length - 1], avg = mean(r.v)!, all = rest.length > 1 ? mean(rest.flatMap(x => x.v)) : null, pct = t.pct[a.i], topic = `${it.name} ${r.label}`;
        const d = a.n ? ((b.n - a.n) / Math.abs(a.n)) * 100 : 0, up = b.n > a.n, near = all !== null && Math.abs(avg - all) < Math.abs(all) * 0.03;
        const say = `「${src} 보면 ${t.cols[a.i]} ${say1(a.n, pct)}에서 ${t.cols[b.i]} ${ro(say1(b.n, pct))} ${on.length < 2 || Math.abs(d) < 5 ? "큰 변화 없이 꾸준하셨" : up ? "올라오셨" : "내려왔"}고, 전체로는 평균 ${say1(avg, pct)}${all === null ? "이에요" : near ? "쯤으로 다른 분들과 비슷해요" : `쯤으로 다른 분들 평균 ${say1(all, pct)}보다 ${avg > all ? "높아요" : "낮아요"}`}.`;
        if (on.length < 2 || Math.abs(d) < 5 || (!lowGood(topic) && !highGood(topic))) plain.push(say); else (up !== lowGood(topic) ? good : care).push(say);
      }
      continue;
    }
    const bits: { rel: number; g: number; c: string; val: string; avg: string; up: boolean; first: boolean }[] = [], same = sameScale(t), n = rest.length;
    for (const r of mine.slice(0, 2)) t.cols.forEach((c, i) => {
      const x = r.v[i], v = rest.map(q => q.v[i]).filter((q): q is number => q !== null), avg = mean(v);
      if (x === null || avg === null) return;
      // 한 자릿수 건수는 반 건도 안 되는 차이를 견주지 않는다.
      const tie = !t.pct[i] && Math.abs(avg) < 10 && Number.isInteger(x) && Math.abs(x - avg) < 0.5;
      const g = tie ? 0 : lowGood(c) ? -1 : highGood(c) || (same && highGood(it.name)) ? 1 : 0;
      bits.push({ rel: avg ? (x - avg) / Math.abs(avg) : 0, g, c, val: say1(x, t.pct[i]), avg: say1(avg, t.pct[i]), up: x > avg, first: v.length > 2 && x !== avg && v.every(q => (lowGood(c) ? q >= x : q <= x)) });
    });
    const by = (l: typeof bits, most: number) => l.sort((q, r) => Math.abs(r.rel) - Math.abs(q.rel)).slice(0, most);
    const nice = by(bits.filter(q => q.g && q.rel * q.g >= 0.03), 3), low = by(bits.filter(q => q.g && q.rel * q.g <= -0.05), 2);
    const than = (q: (typeof bits)[number]) => `${josa(q.c, "은", "는")} ${ro(q.val)} 평균 ${q.avg}보다 ${q.up ? "높" : "낮"}`, lead = `「${src} 보니 `;
    if (n > 1 && nice.length) { const no1 = nice.filter(q => q.first); good.push(`${lead}${nice.map((q, i) => `${than(q)}${i === nice.length - 1 ? "더라고요" : "고"}`).join(", ")}.${no1.length ? ` ${josa(no1.map(q => q.c).join(", "), "은", "는")} 함께 적힌 ${n}명 중에 제일 좋으셨어요.` : ""}`); }
    if (n > 1 && low.length) care.push(`${nice.length ? `${it.name}에서 ` : lead}${low.map((q, i) => `${than(q)}${i === low.length - 1 ? "더라고요" : "고"}`).join(", ")}.`);
    if (bits.length && (n < 2 || (!nice.length && !low.length))) plain.push(`「${src} 보면 ${bits.slice(0, 4).map(q => `${josa(q.c, "은", "는")} ${q.val}`).join(", ")}${n < 2 ? "로 적혀 있어요" : " 정도로 다른 분들과 비슷하세요"}.`);
  }
  if (care.length) care.push("이 부분은 어떻게 느끼고 계신지 선생님 이야기를 들어 보고 싶어요.");
  return { good, care, plain, missed, used };
}

export function personReview(x: { m: Member; a: Agg; p: Agg | null; team: Agg; /** 같은 치료실(본인 포함)의 합. 혼자면 null */ room: Agg | null; rank: ReturnType<typeof compareTo>["rank"]; was: string; from: string; to: string; today: string; ext: ExtItem[]; members: Member[] }): Review {
  const { m, a, p, team, room, was } = x, parts: Review["parts"] = [], b = a.b, call = `${m.name} 선생님`;
  const base = room ?? team, who = room ? `같은 ${m.part} 선생님들` : "우리 팀", v = (k: string, g = a) => KPI[k].get(g), per = (k: string, g: Agg) => (g.pd ? (g.b[k] ?? 0) / g.pd : 0);
  const e = extSays(x.ext, m, x.members), few = a.pd < 5;
  const pick = <T,>(l: T[]) => l[m.id % l.length];

  // 1. 여는 말
  const t = v("treated"), pt = p?.pd ? v("treated", p) : 0, chg = pt ? Math.round(((t - pt) / pt) * 100) : 0;
  let open = `${call}, ${spanText(x.from, x.to, x.today)} 정말 고생 많으셨어요. 보고해 주신 ${a.pd}일 동안 환자분을 모두 ${num(t)}명, 하루에 ${num(v("perDay"))}명꼴로 봐 주셨네요.`;
  if (pt && !few) open += chg >= 5 ? ` ${was}보다 ${chg}% 늘었는데, 그만큼 바쁘고 힘드셨을 것 같아요.` : chg <= -5 ? ` ${was}보다는 ${-chg}% 줄었는데, 휴가나 일정 영향도 있으니 숫자만 가지고 드리는 말씀은 아니에요.` : ` ${was}과 거의 비슷하게 꾸준히 해 주고 계세요.`;
  if (few) open += " 아직 며칠 되지 않은 기록이라, 오늘 드리는 말씀은 가볍게 참고만 해 주세요.";
  parts.push({ title: "여는 말", text: open });

  // 2·3. 잘하고 계신 점과 함께 이야기할 점
  const good: Say[] = [], care: Say[] = [];
  const cmp = (k: string) => { const y = v(k), z = v(k, base); return z ? ((y - z) / z) * 100 : 0; };
  const dPer = cmp("perDay"), rk = x.rank("perDay", m.id);
  if (dPer >= 5) good.push({ w: dPer, text: `하루에 보시는 환자가 ${num(v("perDay"))}명으로 ${who} 평균 ${num(v("perDay", base))}명보다 많아요.${rk.of > 3 && rk.n <= 3 ? ` 팀 전체로 봐도 ${rk.n === 1 ? "가장 많아요" : `${rk.n}번째예요`}.` : ""} 그만큼 팀에 큰 힘이 되고 있어요` });
  else if (dPer <= -15 && !few) care.push({ w: -dPer / 2, text: `하루 환자는 ${num(v("perDay"))}명으로 ${who} 평균 ${num(v("perDay", base))}명보다 조금 적었어요. 맡으신 업무나 환자 상태에 따라 다를 수 있으니, 혹시 스케줄 배정에서 불편한 점이 있었는지 먼저 듣고 싶어요`, ask: "스케줄 배정은 저와 같이 한번 살펴보고 조정해 봐요" });
  const mr = v("missRate"), tmr = v("missRate", base), pmr = p?.b.sch ? v("missRate", p) : null, why = top(a.reasons, 1)[0]?.[0];
  if (b.sch) {
    if (mr <= tmr - 1) good.push({ w: 12 + (tmr - mr) * 3, text: `미실시율이 ${num(mr)}%로 ${who} 평균 ${num(tmr)}%보다 낮아요. 환자분들 일정을 꼼꼼하게 챙겨 주신 덕분이라고 생각해요` });
    else if (mr >= tmr + 1) care.push({ w: 14 + (mr - tmr) * 3, text: `미실시율이 ${num(mr)}%로 ${who} 평균 ${num(tmr)}%보다 조금 높았어요.${why ? ` 사유는 「${why}」 쪽이 가장 많았고요.` : ""} 환자분 사정인 경우가 많으니 선생님 탓이라는 말씀은 아니고, 미리 줄일 방법이 있을지 같이 생각해 보고 싶어요`, ask: "빠지는 환자분들은 전날 미리 확인하는 방법부터 같이 해 봐요" });
    else if (pmr !== null && pmr - mr >= 2) good.push({ w: 10, text: `미실시율이 ${was} ${num(pmr)}%에서 ${num(mr)}%로 내려왔어요. 신경 써 주신 게 숫자로도 보여요` });
  }
  const dx = per("extra", base) ? ((per("extra", a) - per("extra", base)) / per("extra", base)) * 100 : 0;
  if (dx >= 10 && (b.extra ?? 0) >= 3) good.push({ w: Math.min(dx / 3, 25), text: `추가처방을 ${num(b.extra ?? 0)}명으로 꾸준히 챙겨 주셨어요. 하루로 나눠 보면 ${who} 평균보다 많은 편이에요` });
  const fd = cmp("feePerDay");
  if (fd >= 10 && dx < 10) good.push({ w: Math.min(fd / 4, 18), text: `환산 수가도 하루 ${fmtU(v("feePerDay"), "원")}으로 ${who} 평균보다 높게 나왔어요` });
  const praise = a.m.praise ?? 0, complaint = a.m.complaint ?? 0, inc = a.m.incident ?? 0;
  if (praise) good.push({ w: 22 + praise * 3, text: `환자분들께 칭찬을 ${num(praise)}번 받으셨어요. 저도 이야기 들으면서 참 뿌듯했어요` });
  if (complaint) care.push({ w: 24 + complaint * 3, text: `불편하다는 말씀이 ${num(complaint)}건 있었어요. 그때 상황이 어땠는지, 선생님도 마음이 쓰이셨을 텐데 직접 들어 보고 싶어요`, ask: "환자분 응대에서 어려운 상황이 생기면 혼자 안고 계시지 말고 바로 저한테 알려 주세요" });
  if (inc) care.push({ w: 26 + inc * 3, text: `환자사건이 ${num(inc)}건 있었는데, 많이 놀라셨을 것 같아요.${b.inc && (b.incReported ?? 0) < b.inc ? ` 보고서가 아직 적히지 않은 것도 ${num(b.inc - (b.incReported ?? 0))}건 있어요.` : ""} 누구 잘못인지 따지기보다 다시 일어나지 않게 무엇을 바꾸면 좋을지 이야기해 봐요`, ask: "비슷한 일이 생기지 않게 치료 전 확인할 것을 함께 정리해 봐요" });
  else if (!complaint && !few && praise === 0) good.push({ w: 6, text: "이 기간에 불만도 사고도 한 건 없이 안전하게 치료해 주셨어요" });
  const exp = extraValue("x:expRate", b);
  if ((b.consult ?? 0) >= 3) { if (exp >= 80) good.push({ w: 11, text: `상담하시면서 환자경험 설명을 ${num(exp)}%나 챙겨 주셨어요` }); else if (exp < 50) care.push({ w: 9, text: `상담 ${num(b.consult)}건 중에 환자경험 설명까지 이어진 것은 ${num(exp)}%였어요`, ask: "상담하실 때 환자경험 설명을 한마디만 더 붙여 주세요" }); }
  const er = v("endRate"), late = (a.points.noStart ?? 0) + (a.points.noEnd ?? 0), skip = a.pd - a.ended;
  if (!few && er >= 98 && late >= 0) good.push({ w: 9, text: "보고도 빠뜨리지 않고 성실하게 내 주셔서 제가 팀을 챙기는 데 큰 도움이 돼요" });
  else if (skip > 0 && er < 95) care.push({ w: 10 + skip, text: `마감 보고가 빠진 날이 ${skip}번 있었어요. 하루 끝이 바쁘시다는 건 잘 알아요`, ask: "마감 보고는 퇴근 전에 짧게라도 남겨 주세요" });
  else if (late < 0) care.push({ w: 8, text: "보고가 조금 늦거나 빠진 날이 있었어요. 바쁜 날이었을 수 있으니 언제가 어려우신지 알려 주세요", ask: "보고 시간이 맞지 않으면 편한 시간을 같이 정해 봐요" });
  const act = a.activities.get("긍정") ?? 0;
  if (act) good.push({ w: 13 + act, text: `치료 말고도 팀 활동에 ${num(act)}번 힘을 보태 주셨어요. 눈에 잘 안 띄는 일인데 정말 고맙습니다` });
  const pick3 = (l: Say[], n: number) => l.sort((q, r) => r.w - q.w).slice(0, n), g3 = pick3(good, 4), c3 = pick3(care, 3);
  const chain = (l: Say[], first: string[]) => l.map((s, i) => `${i === 0 ? first[m.id % first.length] : i === l.length - 1 && l.length > 2 ? "그리고 " : i === 1 ? "또 " : ""}${s.text}.`).join(" ");
  parts.push({ title: "잘하고 계신 점", text: g3.length || e.good.length ? [g3.length ? chain(g3, ["먼저 고마운 것부터 말씀드리면, ", "제일 먼저 말씀드리고 싶은 게 있어요. "]) : "", ...e.good].filter(Boolean).join(" ") : "숫자로 크게 튀는 부분은 없지만, 매일 맡은 자리를 묵묵히 지켜 주시는 것만으로도 팀에 큰 도움이 되고 있어요." });
  parts.push({ title: "함께 이야기할 점", text: c3.length || e.care.length ? [c3.length ? chain(c3, ["한 가지 같이 이야기해 보고 싶은 건, ", "조심스럽게 여쭤보고 싶은 것도 있어요. "]) : "", ...e.care].filter(Boolean).join(" ") : "이번에는 따로 아쉽다고 말씀드릴 부분이 없어요. 지금처럼만 해 주시면 충분해요." });

  // 4. 통계로 본 업무 모습
  const hr = top(a.hours, 1)[0], tx = MAIN_TX.map(k => [k, b[`tx_${k}`] ?? 0] as const).filter(q => q[1]).sort((q, r) => r[1] - q[1]).slice(0, 2), days = a.dow.map((d, i) => ({ i, v: d.days >= 2 ? d.sum / d.days : 0 })).filter(d => d.v).sort((q, r) => r.v - q.v), out = b.sch ? extraValue("x:outRate", b) : 0;
  const look: string[] = [];
  if (hr) look.push(`${hr[0].replace(/^0/, "")}대에 환자분이 가장 몰리고`);
  if (days.length > 1 && days[0].v - days[days.length - 1].v >= 1) look.push(`요일로는 ${DOW[days[0].i]}요일이 하루 ${num(days[0].v)}명으로 제일 바쁘고`);
  if (tx.length) look.push(`치료는 ${tx.map(q => q[0]).join(", ")} 비중이 크고`);
  if ((b.schOut ?? 0) + (b.schIn ?? 0) >= 10) look.push(`외래 환자분이 스케줄의 ${num(out)}%고`);
  if (look.length) parts.push({ title: "업무 모습", text: `평소 업무를 보면 ${look.join(", ").replace(/몰리고$/, "몰려요").replace(/바쁘고$/, "바빠요").replace(/크고$/, "커요").replace(/%고$/, "%예요")}. ${pick(["이 시간대에 몸이 힘들거나 벅차지는 않으세요?", "혹시 특히 버겁다고 느끼는 시간이 있으면 말씀해 주세요.", "체력적으로 무리되는 부분은 없는지 궁금해요."])}${e.plain.length ? ` ${e.plain.join(" ")}` : ""}` });
  else if (e.plain.length) parts.push({ title: "업무 모습", text: e.plain.join(" ") });

  // 5. 맺는 말
  const asks = c3.flatMap(s => (s.ask ? [s.ask] : [])).slice(0, 2);
  parts.push({ title: "맺는 말", text: `${asks.length ? `${asks.length > 1 ? "두" : "한"} 가지만 부탁드리면, ${asks.map((s, i) => (i ? `그리고 ${s}` : s)).join(". ")}. ` : ""}${pick(["제가 도와드릴 일이 있으면 언제든 편하게 말씀해 주세요. 선생님이 계셔서 늘 든든합니다.", "일하시면서 바뀌었으면 하는 점이 있으면 오늘 편하게 이야기해 주세요. 늘 고맙습니다.", "요즘 어떻게 지내시는지, 하고 싶은 공부나 맡고 싶은 일이 있는지도 듣고 싶어요. 항상 애써 주셔서 감사합니다."])}` });
  return { parts, missed: e.missed, used: e.used };
}
/** 복사할 글(소제목 없이) */
export const reviewText = (r: Review) => r.parts.map(p => p.text).join("\n\n");
