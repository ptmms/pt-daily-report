// 엑셀에 옮길 화면을 그리는 숨은 틀. 휴대폰에서 내려받아도 같은 모양이 나오게 늘 넓은 화면으로 그린다.
import type { Sheet } from "./book";
import { smallPng } from "./png";
import { shoot } from "./shoot";

const WIDTH = 1480;
/** 굴려서 보는 목록은 다 펴고, 움직이거나 붙어 다니는 것은 제자리에 둔다. */
const CSS = `html,body{margin:0;background:#fff!important;width:${WIDTH}px}
[data-sheet]{width:${WIDTH}px;background:#fff}
[data-sheet] *{max-height:none!important;overflow:visible!important;animation:none!important;transition:none!important}
[data-sheet] [data-xl="skip"]{display:none!important}
[data-sheet] .sticky{position:static!important}
[data-sheet] main{padding:0!important;margin:0!important;max-width:none!important}`;

const wait = (ms: number) => new Promise<void>(r => { window.setTimeout(r, ms); });

/** 지금 화면의 색과 글꼴을 그대로 가져온 빈 틀 */
export async function openFrame(): Promise<{ frame: HTMLIFrameElement; body: HTMLElement }> {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true"); frame.tabIndex = -1; frame.title = "엑셀로 옮길 화면";
  frame.style.cssText = `position:fixed;left:-20000px;top:0;width:${WIDTH}px;height:1000px;border:0;pointer-events:none`;
  document.body.append(frame);
  const doc = frame.contentDocument!;
  doc.documentElement.lang = "ko";
  const links: Promise<void>[] = [];
  for (const n of document.querySelectorAll<HTMLElement>('style, link[rel="stylesheet"]')) {
    const c = doc.importNode(n, true);
    if (c.tagName === "LINK") links.push(new Promise(done => { c.addEventListener("load", () => done()); c.addEventListener("error", () => done()); }));
    doc.head.append(c);
  }
  const own = doc.createElement("style"); own.textContent = CSS; doc.head.append(own);
  // 바깥 글꼴을 못 받는 곳에서도 멈추지 않게 오래 기다리지 않는다.
  await Promise.race([Promise.all(links), wait(4000)]);
  return { frame, body: doc.body };
}

/** 자료를 다 읽고 그래프까지 그려질 때까지 기다린다. */
export async function settled(body: HTMLElement) {
  const doc = body.ownerDocument;
  let last = -1, calm = 0;
  for (let i = 0; i < 300; i++) {
    await wait(50);
    const loading = body.querySelector(".animate-pulse"), n = body.getElementsByTagName("*").length, blank = [...body.querySelectorAll("canvas")].some(c => !c.width || !c.height);
    calm = !loading && !blank && n > 1 && n === last ? calm + 1 : 0;
    last = n;
    if (calm >= 3) { await Promise.race([doc.fonts.ready, wait(1500)]); return; }
  }
  throw new Error("엑셀로 옮길 화면을 다 그리지 못했어요. 잠시 뒤 다시 해 주세요");
}

/** 시트마다 숨 쉴 틈을 두어 화면이 멈춘 것처럼 보이지 않게 한다. */
export async function readSheets(body: HTMLElement): Promise<Sheet[]> {
  const out: Sheet[] = [];
  for (const s of body.querySelectorAll<HTMLElement>("[data-sheet]")) {
    const { pics, ...sheet } = shoot(s, s.dataset.sheet!), small: Sheet["pics"] = [];
    for (const { el, ...p } of pics) small.push({ ...p, png: await smallPng(el) });
    out.push({ ...sheet, pics: small }); await wait(0);
  }
  return out;
}

/** 보고 있는 화면을 그대로 본떠 시트 하나로 만든다. 고른 조건과 펼친 내용도 그대로 나온다. */
export async function copyScreen(root: HTMLElement, name: string): Promise<Sheet> {
  const { frame, body } = await openFrame();
  try {
    const box = body.ownerDocument.createElement("div"), copy = body.ownerDocument.importNode(root, true) as HTMLElement;
    box.dataset.sheet = name;
    // 옆으로 굴려 보는 표가 있으면 그만큼 넓게 편다.
    const wide = Math.max(...[...root.querySelectorAll<HTMLElement>("*")].map(e => (/auto|scroll/.test(getComputedStyle(e).overflowX) ? e.scrollWidth + 48 : 0)));
    if (wide > WIDTH) box.style.width = `${wide}px`;
    box.append(copy);
    // 복사본에는 적은 값과 그래프가 없으므로 옮겨 담는다.
    const was = root.querySelectorAll<HTMLInputElement>("input, select, textarea"), now = copy.querySelectorAll<HTMLInputElement>("input, select, textarea");
    was.forEach((x, i) => { if (x.type === "checkbox" || x.type === "radio") now[i].checked = x.checked; else if (x.type !== "file") now[i].value = x.value; });
    const drawn = root.querySelectorAll("canvas");
    copy.querySelectorAll("canvas").forEach((c, i) => {
      const img = body.ownerDocument.createElement("img");
      img.src = drawn[i].toDataURL("image/png"); img.alt = drawn[i].getAttribute("aria-label") ?? "그래프"; img.style.cssText = "display:block;width:100%;height:100%;object-fit:contain";
      c.replaceWith(img);
    });
    body.append(box);
    await settled(body);
    await Promise.all([...box.querySelectorAll("img")].map(i => i.decode().catch(() => { /* 못 읽는 그림은 뺀다 */ })));
    return (await readSheets(body))[0];
  } finally { frame.remove(); }
}
