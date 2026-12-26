// 「업무보고 실행.bat」과 「팀장 PC에 연결.bat」이 부른다.
// 기록과 설정은 한 PC(보통 팀장 PC)의 쓰던 폴더에만 있다. 다른 PC 나 새 폴더에서 그냥 켜면 처음 상태가 새로 만들어지므로,
// 기록이 없는 곳에서 켜면 무엇을 할지 먼저 묻는다. 고른 것은 이 PC 에 적어 두어 새 폴더로 받아도 이어진다.
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir, networkInterfaces } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { ensureInstalled } from "./install.mjs";
import { PORT, alive, parseAddress, startLink } from "./link.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const HOME = process.env.PT_REPORT_HOME || join(process.env.LOCALAPPDATA || join(homedir(), ".local", "share"), "pt-daily-report");
const MEMO = join(HOME, "pc.json"), LOCAL = `http://127.0.0.1:${PORT}/`;
const say = (...l) => console.log(l.join("\n"));

/** 이 PC 의 쓰임. { mode: "client", address } 또는 { mode: "server", folder } */
const readPc = () => { try { const v = JSON.parse(readFileSync(MEMO, "utf8")); return v && typeof v === "object" ? v : {}; } catch { return {}; } };
const writePc = v => { try { mkdirSync(HOME, { recursive: true }); writeFileSync(MEMO, JSON.stringify(v, null, 2)); } catch (e) { console.warn(`이 PC의 설정을 적어 두지 못했어요 (${e.message}). 다음에 다시 물어볼 수 있어요.`); } };

/** 그 폴더에 적어 둔 기록이 있는가 */
const dbOf = dir => join(dir, ".wrangler", "state", "v3", "d1");
function hasData(dir) {
  try { return readdirSync(dbOf(dir), { recursive: true }).some(f => String(f).endsWith(".sqlite")); } catch { return false; }
}
/** 다른 폴더의 기록을 이 폴더로 베낀다. 원래 폴더는 그대로 둔다. 중간에 끊겨도 반쯤 베낀 것이 남지 않게 다 베낀 뒤 이름을 바꾼다. */
function bring(from) {
  const to = join(root, ".wrangler", "state"), part = `${to}.part`;
  rmSync(part, { recursive: true, force: true });
  cpSync(join(from, ".wrangler", "state"), part, { recursive: true });
  rmSync(to, { recursive: true, force: true });
  renameSync(part, to);
}

function openBrowser() {
  if (process.env.PT_REPORT_NO_BROWSER) return;
  const [cmd, args] = process.platform === "win32" ? ["cmd", ["/c", "start", "", LOCAL]] : process.platform === "darwin" ? ["open", [LOCAL]] : ["xdg-open", [LOCAL]];
  spawn(cmd, args, { stdio: "ignore", detached: true, windowsHide: true }).on("error", () => say(`브라우저를 열지 못했어요. 주소창에 ${LOCAL} 을 적어 주세요.`)).unref();
}

let rl;
const ask = async q => { rl ??= createInterface({ input: process.stdin, output: process.stdout }); return (await rl.question(q)).trim(); };
const done = () => { rl?.close(); rl = undefined; };

/** 이 PC 에 기록을 두고 프로그램을 켠다. */
async function serve() {
  done();
  if (!ensureInstalled()) return 1;
  writePc({ mode: "server", folder: root });
  const p = spawn(process.execPath, [join(root, "scripts", "dev.mjs")], { cwd: root, stdio: "inherit" });
  let over = false;
  const code = new Promise(ok => { p.on("exit", c => { over = true; ok(c ?? 0); }); p.on("error", e => { over = true; console.error(e.message); ok(1); }); });
  for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => p.kill(s));
  for (let i = 0; i < 180 && !over; i++) {
    if (await alive("127.0.0.1", PORT, 2000)) {
      const ips = Object.values(networkInterfaces()).flat().filter(x => x && x.family === "IPv4" && !x.internal).map(x => x.address);
      say("", "────────────────────────────────────────", "  업무보고가 켜졌어요. 이 창을 닫으면 꺼져요.", "  다른 PC에서는 「팀장 PC에 연결.bat」을 누르고 아래 주소를 적으세요.", ...ips.map(x => `      ${x}`), "────────────────────────────────────────", "");
      openBrowser();
      break;
    }
    await new Promise(r => setTimeout(r, 1000));
  }
  return code;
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
      say("", "연결하지 못했어요. 확인해 주세요.", "  · 팀장 PC에서 「업무보고 실행.bat」이 켜져 있나요?", "  · 팀장 PC의 주소가 바뀌지 않았나요? (팀장 PC의 검은 창에 적혀 있어요)", "  · 팀장 PC의 윈도우 방화벽이 막고 있지 않나요?", "");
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

async function main() {
  const pc = readPc(), wantLink = process.argv.includes("--connect");
  if (await alive("127.0.0.1", PORT, 1500)) {
    if (wantLink) { say("업무보고가 이미 켜져 있어요. 그 검은 창을 닫은 뒤 다시 눌러 주세요."); return 1; }
    say("업무보고가 이미 켜져 있어서 화면만 열게요.", "새 버전으로 바꾸는 중이면, 먼저 켜져 있는 검은 창을 닫고 다시 눌러 주세요.");
    openBrowser();
    return 0;
  }
  if (wantLink) {
    say("이 PC를 팀장 PC에 연결해요. 앞으로 「업무보고 실행.bat」을 눌러도 팀장 PC의 기록이 열려요.", ...(hasData(root) ? ["이 PC에 따로 적어 둔 기록은 지우지 않고 그대로 두지만, 팀장 PC와 합쳐지지는 않아요."] : []), "이 PC에 기록을 두도록 되돌리려면 9 를 적으세요.", "");
    const v = await ask(`팀장 PC의 주소${pc.mode === "client" ? ` (${pc.address} 그대로면 Enter)` : ""}: `);
    if (v === "9") { writePc(hasData(root) ? { mode: "server", folder: root } : {}); say("되돌렸어요. 「업무보고 실행.bat」을 눌러 주세요."); return 0; }
    return link(v || pc.address || "");
  }
  if (pc.mode === "client") return link(pc.address);
  if (hasData(root) || !process.stdin.isTTY) return serve();
  return choose(pc);
}

main().then(code => { done(); process.exit(code); }, e => { console.error(`\n실행하지 못했어요: ${e.message}`); done(); process.exit(1); });
