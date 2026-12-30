/**
 * 화면 안에서 되묻는 창. 브라우저의 confirm 은 여러 번 뜨면 「이 페이지에서 추가 대화상자를 만들지 않음」으로 막힐 수 있고,
 * 그 뒤로는 삭제를 눌러도 아무 일이 일어나지 않는다. 그래서 여러 번 지우는 현황판에서는 이 창을 쓴다.
 * 첫 줄은 제목, 나머지는 설명이다. Enter 는 yes, Esc 는 취소.
 */
export function ask(text: string, yes = "삭제"): Promise<boolean> {
  return new Promise(done => {
    const [title, ...rest] = text.split("\n"), box = document.createElement("dialog");
    const el = (tag: string, cls: string, s = "") => { const x = document.createElement(tag); x.className = cls; x.textContent = s; return x; };
    box.className = "m-auto w-[min(440px,calc(100vw-2rem))] rounded-xl border-t-4 border-[#C0352B] bg-white p-5 text-[#10263A] shadow-2xl backdrop:bg-[#10263A]/45";
    box.setAttribute("aria-label", title);
    box.append(el("h2", "text-[18px] font-bold", title));
    if (rest.length) box.append(el("p", "mt-2 whitespace-pre-line text-[15px] leading-relaxed text-[#3B5566] [word-break:keep-all]", rest.join("\n")));
    const line = el("div", "mt-4 flex justify-end gap-2"), no = el("button", "rounded-md border border-[#C9D6DE] bg-white px-4 py-2 text-[15px] font-medium hover:border-[#0E6B78]", "취소") as HTMLButtonElement;
    const ok = el("button", "rounded-md bg-[#A42A22] px-5 py-2 text-[15px] font-semibold text-white hover:bg-[#8A211A]", yes) as HTMLButtonElement;
    let answer = false;
    no.type = ok.type = "button";
    no.onclick = () => box.close();
    ok.onclick = () => { answer = true; box.close(); };
    line.append(no, ok); box.append(line);
    // 아래에 열린 창의 단축키와 닫기에 번지지 않게 한다.
    box.addEventListener("keydown", e => e.stopPropagation());
    box.addEventListener("close", () => { box.remove(); done(answer); }, { once: true });
    document.body.append(box);
    box.showModal(); ok.focus();
  });
}
