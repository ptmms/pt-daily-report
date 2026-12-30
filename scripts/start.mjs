// 「업무보고 실행.bat」, 「팀장 PC에 연결.bat」(--connect), 「자동 실행 설정.bat」(--setup), 「백업에서 되돌리기.bat」(--restore), 「업무보고 끄기.bat」(--stop)이 부른다.
// 켜고 나면 이 창은 닫혀도 된다. 업무보고는 창 없이 server.mjs 가 켜 둔다.
// 윈도우에 로그인할 때 저절로 켜질 때는 --auto 가 붙는다. 이때는 볼 사람이 없으므로 묻지 않는다.
// 기록과 설정은 한 PC(보통 팀장 PC)의 쓰던 폴더에만 있다. 다른 PC 나 새 폴더에서 그냥 켜면 처음 상태가 새로 만들어지므로,
// 기록이 없는 곳에서 켜면 무엇을 할지 먼저 묻는다. 고른 것은 이 PC 에 적어 두어 새 폴더로 받아도 이어진다.
import { spawn } from "node:child_process";
import { cpSync, existsSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { BACKUPS, describe, listBackups, readBackup, restore, sizeOf } from "./backup.mjs";
import { ensureInstalled } from "./install.mjs";
import { PORT, alive, parseAddress, startLink } from "./link.mjs";
import { anyBusy, autoOn, hasData, readPc, readRunning, root, runningFor, setAuto, stopRunning, takeLock, writePc } from "./pc.mjs";
import { LOG } from "./server.mjs";
import { ACCESS, addresses, writeAccess } from "./share.mjs";

const AUTO = process.argv.includes("--auto"), LOCAL = `http://127.0.0.1:${PORT}/`;
const say = (...l) => console.log(l.join("\n"));

/** 다른 폴더의 기록을 이 폴더로 베낀다. 원래 폴더는 그대로 둔다. 중간에 끊겨도 반쯤 베낀 것이 남지 않게 다 베낀 뒤 이름을 바꾼다. */
function bring(from) {
  const to = join(root, ".wrangler", "state"), part = `${to}.part`;
  rmSync(part, { recursive: true, force: true });
  cpSync(join(from, ".wrangler", "state"), part, { recursive: true });
  rmSync(to, { recursive: true, force: true });
  renameSync(part, to);
}

function openBrowser() {
  if (process.env.PT_REPORT_NO_BROWSER || AUTO) return;
  const [cmd, args] = process.platform === "win32" ? ["cmd", ["/c", "start", "", LOCAL]] : process.platform === "darwin" ? ["open", [LOCAL]] : ["xdg-open", [LOCAL]];
  spawn(cmd, args, { stdio: "ignore", detached: true, windowsHide: true }).on("error", () => say(`브라우저를 열지 못했어요. 주소창에 ${LOCAL} 을 적어 주세요.`)).unref();
}

let rl;
const ask = async q => { rl ??= createInterface({ input: process.stdin, output: process.stdout }); return (await rl.question(q)).trim(); };
const done = () => { rl?.close(); rl = undefined; };

const wait = ms => new Promise(r => setTimeout(r, ms));
const LINE = "────────────────────────────────────────";
/** 켜져 있다는 안내와 다른 PC 에서 들어올 주소 */
async function tell(...head) {
  const ips = await writeAccess();
  say("", LINE, ...head.map(x => `  ${x}`), `  다른 PC에서는 이 폴더의 「${ACCESS}」을 복사해 두 번 누르세요.`, "  이 PC의 주소",
    ...(ips.length ? ips.map(x => `      http://${x}:${PORT}`) : ["      (내부망에 아직 연결되지 않았어요. 연결되면 「자동 실행 설정.bat」에서 볼 수 있어요)"]), LINE, "");
}
/** 이번에 켜면서 적은 기록. 서버가 안 떴다는 되풀이와 오류의 위치 줄은 까닭을 가리므로 뺀다. */
function readLog() {
  try {
    // eslint-disable-next-line no-control-regex
    return readFileSync(LOG, "utf8").replace(/\x1b\[[0-9;]*m/g, "").split(/\r?\n/).filter(l => l.trim() && !/http proxy error|ECONNREFUSED 127\.0\.0\.1|^\s+at |hmr update|page reload/.test(l));
  } catch { return []; }
}
const COPY = ["새 버전의 파일이 일부만 바뀐 것 같아요.", "압축을 푼 폴더의 파일을 모두 골라 쓰던 폴더에 다시 복사하고, 물어보면 「대상 폴더의 파일 덮어쓰기」를 고르세요.", "「.wrangler」 폴더는 기록이니 지우지 마세요."];
/** 기록에서 알아볼 수 있는 까닭과 할 일 */
const CAUSES = [
  [/Build failed|No matching export|Could not resolve|Cannot find module|ERR_MODULE_NOT_FOUND/i, COPY],
  [/SQLITE_CORRUPT|SQLITE_NOTADB|disk image is malformed/i, ["기록 파일을 읽지 못했어요. 아무것도 지우지 말고 이 화면을 사진으로 보내 주세요.", "매일 백업해 둔 것이 있으면 「백업에서 되돌리기.bat」으로 되돌릴 수 있어요."]],
  [/SQLITE_BUSY|database is locked/i, ["다른 프로그램이 기록 파일을 쓰고 있어요. PC를 다시 시작한 뒤 다시 눌러 주세요."]],
  [/ENOSPC|SQLITE_FULL/i, ["PC의 저장 공간이 가득 찼어요. 공간을 비운 뒤 다시 눌러 주세요."]],
  [/spawn (UNKNOWN|EPERM|EACCES|ENOENT)|workerd.*(ENOENT|EPERM|EACCES)/i, ["실행 파일이 막혔어요. 병원 보안 프로그램(백신)이 막은 것 같아요. 전산팀에 workerd.exe 와 esbuild.exe 를 허용해 달라고 해 주세요."]],
  [/Port 5173 is already in use|EADDRINUSE|listen EACCES/i, ["업무보고가 쓰는 자리(5173)를 쓸 수 없어요. PC를 다시 시작한 뒤 다시 눌러 주세요."]],
];
const causeOf = lines => CAUSES.find(([re]) => lines.some(l => re.test(l)))?.[1];
/** 켜지지 않은 까닭을 보인다. */
function explain(lines) {
  say("", LINE, "  업무보고가 켜지지 않았어요. 기록은 그대로 있어요.", LINE, "", ...(causeOf(lines) ?? ["PC를 다시 시작한 뒤 다시 눌러 주세요."]), "그래도 안 되면 이 화면을 사진으로 보내 주세요.", "",
    ...lines.slice(-14).map(l => l.slice(0, 200)), "", `자세한 기록: ${LOG}`);
}
/** 기다리는 동안 멈춘 것처럼 보이지 않게 지난 시간을 보인다. 창에서는 한 줄을 고쳐 쓰고, 창이 아니면 10초마다 적는다. */
function progress() {
  const from = Date.now(), tty = process.stdout.isTTY;
  let last = 0;
  return { show() {
    const s = Math.round((Date.now() - from) / 1000);
    if (tty) process.stdout.write(`\r  ${s}초 지났어요. 보통 1분 안에 켜져요.   `);
    else if (s - last >= 10) { last = s; say(`  ${s}초 지났어요.`); }
  }, end() { if (tty) say(""); } };
}

/** 이 PC 에 기록을 두고 프로그램을 켠다. 설치처럼 볼 것이 있는 일은 이 창에서 끝내고, 켜 두는 것은 창 없는 server.mjs 에 맡긴다. */
async function serve(retried = false) {
  done();
  const unlock = await takeLock();
  let bg;
  // 자동 실행과 직접 누른 것이 겹치면, 먼저 켜지고 있는 쪽을 기다렸다가 화면만 연다.
  if (unlock) {
    if (await anyBusy([PORT, 8787])) { say(`이 PC의 다른 프로그램이 업무보고가 쓰는 자리(${PORT}, 8787)를 쓰고 있어요. PC를 다시 시작한 뒤 다시 눌러 주세요.`); return 1; }
    if (!ensureInstalled()) return 1;
    writePc({ mode: "server", folder: root });
    // 새 버전을 새 폴더에 받아 켰으면, 자동 실행도 이 폴더를 켜게 바꾼다. 그러지 않으면 다음에 예전 폴더가 켜져 기록이 나뉜다.
    if (autoOn()) try { setAuto(true); } catch (e) { console.warn(`자동 실행을 이 폴더로 바꾸지 못했어요 (${e.message}).`); }
    await unlock();
    bg = spawn(process.execPath, [join(root, "scripts", "server.mjs"), "--run"], { cwd: root, stdio: "ignore", detached: true, windowsHide: true });
    bg.on("error", e => { console.error(e.message); });
    bg.unref();
  }
  if (AUTO) { await wait(500); return bg && !bg.pid ? 1 : 0; }
  say("업무보고를 켜고 있어요. 잠시만 기다려 주세요…");
  const bar = progress(), from = Date.now(), mine = Boolean(bg);
  let told = false, broken = 0;
  for (const end = from + 240_000; Date.now() < end;) {
    if (await alive("127.0.0.1", PORT, 5000)) {
      bar.end();
      await tell("업무보고가 켜졌어요. 이 창을 닫아도 뒤에서 계속 켜져 있어요.", "끄려면 「업무보고 끄기.bat」을 누르세요. 기록은 매일 저절로 백업돼요.");
      openBrowser();
      return 0;
    }
    bar.show();
    if (bg && (!bg.pid || bg.exitCode)) break; // 0 이면 다른 쪽이 먼저 켠 것이니 기다린다.
    if (mine) {
      // 까닭이 분명한 오류가 15초 넘게 그대로면 끝까지 기다리지 않고 알린다.
      broken = causeOf(readLog()) ? broken || Date.now() : 0;
      if (broken && Date.now() - broken > 15_000) break;
    } else if (!told && Date.now() - from > 15_000 && runningFor() > 90) {
      // 뒤에 남아 있는 업무보고가 대답하지 않는다. 그대로 두면 몇 번을 눌러도 켜지지 않으므로 끄고 새로 켠다.
      told = true;
      bar.end();
      say("먼저 켜 둔 업무보고가 대답하지 않아요. 끄고 다시 켤게요. 기록은 그대로예요.");
      if (!retried && await stopRunning()) return serve(true);
      say("끄지 못했어요. 다른 창에서 켜고 있는 중이면 조금 더 기다려 주세요.", "아니면 이 창을 닫고 PC를 다시 시작한 뒤 다시 눌러 주세요. 기록은 그대로 있어요.");
    }
    await wait(1000);
  }
  bar.end();
  const lines = readLog();
  if (bg) await stopRunning();
  explain(lines);
  return 1;
}

/** 켜져 있는 업무보고를 끈다. 껐거나 이미 꺼져 있으면 true. */
async function turnOff() {
  say("끄고 있어요…");
  if (await stopRunning()) return true;
  say("끄지 못했어요. 업무보고의 검은 창이 열려 있으면 그 창을 닫고, 없으면 PC를 다시 시작한 뒤 다시 눌러 주세요.");
  return false;
}

/** 「업무보고 끄기.bat」 */
async function off() {
  if (!await anyBusy()) { say("업무보고가 꺼져 있어요."); return 0; }
  say("업무보고가 켜져 있어요. 끄면 다른 PC에서도 모두 접속이 끊겨요.", "적던 내용은 먼저 저장해 주세요.", "");
  if (await ask("끄려면 1, 그대로 두려면 Enter: ") !== "1") { say("그대로 켜 뒀어요."); return 0; }
  if (!await turnOff()) return 1;
  say("업무보고를 껐어요. 다시 켜려면 「업무보고 실행.bat」을 누르세요.");
  return 0;
}

/** 팀장 PC 에 연결한다. 연결이 안 되면 주소를 다시 묻는다. */
async function link(saved) {
  let address = saved;
  for (;;) {
    const at = parseAddress(address);
    if (at) {
      say(`팀장 PC(${at.host})에 연결하고 있어요…`);
      if (await alive(at.host, at.port)) {
        done();
        writePc({ mode: "client", address: `${at.host}:${at.port}` });
        await startLink(at);
        say("", "팀장 PC에 연결했어요. 기록과 설정은 팀장 PC에 저장돼요.", "이 창을 닫으면 연결이 끊겨요.", "");
        openBrowser();
        return new Promise(() => {});
      }
      say("", "연결하지 못했어요. 확인해 주세요.", "  · 팀장 PC에서 「업무보고 실행.bat」이 켜져 있나요?", "  · 팀장 PC의 주소가 바뀌지 않았나요? (팀장 PC에서 「자동 실행 설정.bat」을 누르면 나와요)", "  · 팀장 PC의 윈도우 방화벽이 막고 있지 않나요?", "");
    } else if (address) say("주소를 읽을 수 없어요. 10.0.0.5 처럼 적어 주세요.");
    if (!process.stdin.isTTY) return 1;
    const next = await ask(`팀장 PC의 주소${at ? ` (그대로 다시 하려면 Enter, 그만두려면 0)` : " (그만두려면 0)"}: `);
    if (next === "0") return 0;
    address = next || (at ? address : "");
  }
}

/** 기록이 없는 폴더에서 처음 켰을 때 */
async function choose(pc) {
  if (pc.folder && resolve(pc.folder) !== root && hasData(pc.folder)) {
    say("", "이 폴더에는 기록이 없고, 이 PC에서 전에 쓰던 폴더를 찾았어요.", `  ${pc.folder}`);
    if (!/^(n|아)/i.test(await ask("그 기록과 설정을 가져와서 이어서 쓸까요? (예: Enter / 아니오: n): "))) { bring(pc.folder); say("가져왔어요. 전에 쓰던 폴더는 그대로 남겨 뒀어요."); return serve(); }
  }
  for (;;) {
    say("", "이 폴더에는 아직 기록이 없어요. 어떻게 할까요?", "  1. 팀장 PC에 연결하기 (팀원 PC이거나, 팀장 PC에 이미 기록이 있을 때)", "  2. 전에 쓰던 폴더의 기록 가져오기 (새 버전을 새 폴더에 받았을 때)", "  3. 이 PC에 새로 만들기 (맨 처음 한 번만. 빈 상태로 시작해요)", "");
    const n = await ask("번호를 적고 Enter: ");
    if (n === "1") return link("");
    if (n === "3") return serve();
    if (n !== "2") continue;
    const dir = (await ask("전에 쓰던 폴더를 이 창으로 끌어다 놓고 Enter: ")).replace(/^["']|["']$/g, "");
    if (!dir) continue;
    if (!existsSync(dir)) say("그 폴더를 찾지 못했어요.");
    else if (resolve(dir) === root || !hasData(dir)) say("그 폴더에는 기록이 없어요. 「.wrangler」 폴더가 들어 있는 폴더를 골라 주세요.");
    else { bring(dir); say("가져왔어요. 전에 쓰던 폴더는 그대로 남겨 뒀어요."); return serve(); }
  }
}

/** 「자동 실행 설정.bat」. 켜면 이어서 프로그램도 켠다. */
async function setup(pc) {
  const running = await alive("127.0.0.1", PORT, 1500), last = listBackups().find(b => b.kind === "daily"), on = autoOn();
  say("", "자동 실행 설정", `  업무보고: ${running ? "켜져 있음" : "꺼져 있음"}`, `  자동 실행: ${on ? "켜져 있음" : "꺼져 있음"}`, `  마지막 백업: ${last ? last.at : "아직 없음"}`, `  백업 폴더: ${BACKUPS}`, `  이 PC의 주소: ${(await addresses()).map(x => `http://${x}:${PORT}`).join(", ") || "내부망에 연결되지 않음"}`, "");
  if (on) {
    if (await ask("그대로 두려면 Enter, 이 PC의 자동 실행을 끄려면 0: ") !== "0") return 0;
    setAuto(false);
    say("자동 실행을 껐어요. 지금 켜져 있는 업무보고는 그대로예요.");
    return 0;
  }
  if (!hasData(root)) { say("이 폴더에는 기록이 없어요. 기록이 있는 폴더를 이 PC에 통째로 복사한 뒤, 그 폴더에서 눌러 주세요."); return 1; }
  say("모두의 기록을 두는 PC(공용 PC) 한 대에서만 켜세요. 다른 PC에서 켜면 기록이 둘로 나뉘어요.", ...(pc.mode === "client" ? [`이 PC는 지금 다른 PC(${pc.address})에 연결해서 쓰고 있어요. 켜면 연결을 끊고 이 폴더의 기록을 써요.`] : []), `  이 폴더: ${root}`, "");
  if (await ask("이 PC가 공용 PC가 맞나요? 맞으면 1, 아니면 Enter: ") !== "1") { say("아무것도 바꾸지 않았어요."); return 0; }
  setAuto(true);
  writePc({ mode: "server", folder: root });
  say("", "이제 이 PC에서 윈도우에 로그인하면 업무보고가 저절로 켜져요.", "PC가 다시 시작되면 로그인까지는 해 주세요. 로그인하기 전에는 켜지지 않아요.", "");
  if (running) return 0;
  return serve();
}

/** 「백업에서 되돌리기.bat」 */
async function restoreFrom() {
  if (await anyBusy()) {
    say("업무보고가 켜져 있어요. 되돌리려면 먼저 꺼야 하고, 끄면 다른 PC에서도 모두 접속이 끊겨요.");
    if (await ask("끄고 이어서 하려면 1, 그만두려면 Enter: ") !== "1") return 0;
    if (!await turnOff()) return 1;
  }
  // 되돌리는 동안 다른 쪽에서 켜지지 않게 잡아 둔다.
  if (!await takeLock()) { say("업무보고가 다시 켜지고 있어요. 잠시 뒤에 다시 눌러 주세요."); return 1; }
  const all = listBackups();
  say("", "되돌릴 백업을 고르세요. 고른 때의 기록으로 바뀌고, 그 뒤에 적은 것은 사라져요.", `  이 폴더: ${root}`, "", ...all.map((b, i) => `  ${String(i + 1).padStart(2)}. ${b.at}  ${sizeOf(b.path)}${b.kind === "before" ? "  (되돌리기 직전)" : ""}`), ...(all.length ? [] : ["  이 PC에는 백업이 없어요."]), "");
  for (;;) {
    const v = (await ask("번호를 적거나 백업 파일을 이 창으로 끌어다 놓고 Enter (그만두려면 0): ")).replace(/^["']|["']$/g, "");
    if (v === "0") return 0;
    const path = /^\d+$/.test(v) ? all[Number(v) - 1]?.path : v;
    if (!path) continue;
    let dump;
    try { dump = readBackup(path); } catch (e) { say(`${e.message}. 다른 것을 골라 주세요.`); continue; }
    say("", `이 백업에는 ${describe(dump)}이 있어요.`);
    if (await ask("이 백업으로 되돌릴까요? 되돌리려면 1, 다시 고르려면 Enter: ") !== "1") continue;
    if (!ensureInstalled()) return 1;
    say("되돌리고 있어요. 이 창을 닫지 마세요…");
    const kept = await restore(dump);
    say("", "되돌렸어요. 「업무보고 실행.bat」을 눌러 확인해 주세요.", ...(kept ? [`바꾸기 직전의 기록도 남겨 뒀어요: ${kept}`] : []));
    return 0;
  }
}

async function main() {
  const pc = readPc(), wantLink = process.argv.includes("--connect");
  if (process.argv.includes("--setup")) return setup(pc);
  if (process.argv.includes("--restore")) return restoreFrom();
  if (process.argv.includes("--stop")) return off();
  if (await alive("127.0.0.1", PORT, 1500)) {
    if (wantLink) { say("업무보고가 이미 켜져 있어요. 「업무보고 끄기.bat」으로 끈 뒤(검은 창이 열려 있으면 그 창을 닫은 뒤) 다시 눌러 주세요."); return 1; }
    if (AUTO) return 0;
    // 새 버전을 새 폴더에 받아 눌렀는데 예전 폴더의 것이 뒤에서 켜져 있으면, 창이 없어 알아채기 어려우므로 묻는다.
    const { folder } = readRunning(), other = folder && pc.mode === "server" && resolve(folder) !== root && !hasData(root) && process.stdin.isTTY;
    if (other) say("", "다른 폴더의 업무보고가 켜져 있어요.", `  켜져 있는 폴더: ${folder}`, `  지금 누른 폴더: ${root}`, "새 버전으로 바꾸는 중이면 1을 적으세요. 켜져 있는 것을 끄고 이 폴더로 이어서 켜요.", "");
    if (!other || await ask("바꾸려면 1, 화면만 열려면 Enter: ") !== "1") {
      done();
      if (pc.mode === "client") say("업무보고가 이미 켜져 있어서 화면만 열게요.");
      else await tell("업무보고가 이미 켜져 있어서 화면만 열게요.", readRunning().key ? "새 버전으로 바꾸었으면 「업무보고 끄기.bat」으로 끄고 다시 눌러 주세요." : "새 버전으로 바꾸었으면 켜져 있는 검은 창을 닫고 다시 눌러 주세요.");
      openBrowser();
      return 0;
    }
    if (!await turnOff()) return 1;
  }
  if (wantLink) {
    say("이 PC를 팀장 PC에 연결해요. 앞으로 「업무보고 실행.bat」을 눌러도 팀장 PC의 기록이 열려요.", ...(hasData(root) ? ["이 PC에 따로 적어 둔 기록은 지우지 않고 그대로 두지만, 팀장 PC와 합쳐지지는 않아요."] : []), "이 PC에 기록을 두도록 되돌리려면 9 를 적으세요.", "");
    const v = await ask(`팀장 PC의 주소${pc.mode === "client" ? ` (${pc.address} 그대로면 Enter)` : ""}: `);
    if (v === "9") { writePc(hasData(root) ? { mode: "server", folder: root } : {}); say("되돌렸어요. 「업무보고 실행.bat」을 눌러 주세요."); return 0; }
    return link(v || pc.address || "");
  }
  if (pc.mode === "client") return link(pc.address);
  if (AUTO && !hasData(root)) { say("이 폴더에 기록이 없어 켜지 않았어요. 「업무보고 실행.bat」을 직접 눌러 주세요.", `  ${root}`); return 1; }
  if (hasData(root) || !process.stdin.isTTY) return serve();
  return choose(pc);
}

main().then(async code => {
  done();
  // 「업무보고 실행.bat」의 창은 잘 끝나면 저절로 닫힌다. 주소를 읽을 틈을 준다.
  if (!code && !AUTO && process.stdin.isTTY && !["--setup", "--restore", "--stop"].some(x => process.argv.includes(x))) { say("이 창은 10초 뒤에 저절로 닫혀요."); await wait(10_000); }
  process.exit(code);
}, e => { console.error(`\n실행하지 못했어요: ${e.message}`); done(); process.exit(1); });
