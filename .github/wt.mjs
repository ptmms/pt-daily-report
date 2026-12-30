import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, readFileSync, rmSync, appendFileSync } from "node:fs";
import { join } from "node:path";
const [,, OLD, NEW, DIR] = process.argv, HOME = join(process.env.LOCALAPPDATA, "pt-daily-report"), t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now()-t0)/1000).toFixed(0)}s]`, ...a), wait = ms => new Promise(r => setTimeout(r, ms));
const bat = (dir, name, input = "", limit = 330) => new Promise(ok => { const s = Date.now(); let out = "";
  const p = spawn("cmd", ["/d", "/s", "/c", `""${join(dir, name)}""`], { cwd: dir, windowsVerbatimArguments: true, env: { ...process.env, PT_REPORT_NO_BROWSER: "1" } });
  p.stdout.on("data", d => { out += d; }); p.stderr.on("data", d => { out += d; }); p.stdin.on("error", () => {}); p.stdin.end(input + "\r\n\r\n");
  const k = setTimeout(() => { log("LIMIT"); spawnSync("taskkill", ["/T", "/F", "/PID", String(p.pid)]); }, limit * 1000);
  p.on("exit", c => { clearTimeout(k); log(`== ${name} exit ${c} in ${((Date.now()-s)/1000).toFixed(0)}s\n${out.trim()}`); ok(out); }); });
const health = async () => { try { const r = await fetch("http://127.0.0.1:5173/api/health", { signal: AbortSignal.timeout(5000) }); return r.status + " " + (await r.text()).slice(0, 80); } catch (e) { return e.message; } };
const procs = () => { const r = spawnSync("powershell", ["-NoProfile", "-Command", "Get-CimInstance Win32_Process | ? { $_.Name -match 'node|workerd|esbuild' } | % { \"$($_.ProcessId) p$($_.ParentProcessId) $($_.Name) $($_.CommandLine)\" }"], { encoding: "utf8" }); return r.stdout.split(/\r?\n/).filter(l => l.includes("scripts\\") || /workerd|wrangler|vite|server\.mjs|dev\.mjs/.test(l)).map(l => l.slice(0, 170)).join("\n"); };
const kill = re => { for (const l of procs().split("\n")) if (re.test(l)) { const id = l.split(" ")[0]; spawnSync("taskkill", ["/F", "/PID", id]); log("killed", l.slice(0, 120)); } };
const runlog = () => { try { return readFileSync(join(HOME, "run.log"), "utf8").slice(-2500); } catch { return "(no log)"; } };
const over = () => cpSync(NEW, DIR, { recursive: true, force: true });
const only = process.env.ONLY?.split(",");
const S = {
  async first() { cpSync(OLD, DIR, { recursive: true }); await bat(DIR, "업무보고 실행.bat"); log(await health()); await bat(DIR, "업무보고 끄기.bat", "1"); log("after stop:\n" + procs()); },
  async live() { cpSync(OLD, DIR, { recursive: true }); await bat(DIR, "업무보고 실행.bat"); log(await health()); over(); for (let i = 0; i < 6; i++) { await wait(5000); log(await health()); } log(runlog(), "\n" + procs()); await bat(DIR, "업무보고 실행.bat"); log(await health()); await bat(DIR, "업무보고 끄기.bat", "1"); log("after stop:\n" + procs()); await bat(DIR, "업무보고 실행.bat"); log(await health(), runlog()); await bat(DIR, "업무보고 끄기.bat", "1"); },
  async overwrite() { over(); await bat(DIR, "업무보고 실행.bat"); log(await health(), runlog()); },
  async stopstart() { await bat(DIR, "업무보고 끄기.bat", "1"); log("after stop:\n" + procs()); await bat(DIR, "업무보고 실행.bat"); log(await health()); },
  async deadapi() { kill(/workerd|wrangler/); await wait(3000); log(await health(), "\n" + procs()); await bat(DIR, "업무보고 실행.bat"); log(await health(), runlog()); },
  async clean() { await bat(DIR, "업무보고 끄기.bat", "1"); log("after stop:\n" + procs()); },
  async orphan() { await bat(DIR, "업무보고 실행.bat"); kill(/server\.mjs|dev\.mjs/); await wait(3000); log(await health(), "\n" + procs()); await bat(DIR, "업무보고 실행.bat"); log(await health(), "\n" + procs()); kill(/./); await wait(2000); },
  async portbusy() { kill(/./); await wait(2000); await bat(DIR, "업무보고 실행.bat"); log(await health()); kill(/server\.mjs|dev\.mjs|vite/); await wait(2000); log("api left:", procs()); await bat(DIR, "업무보고 실행.bat"); log(await health()); kill(/./); await wait(2000); },
  async blackhole() { appendFileSync("C:\\Windows\\System32\\drivers\\etc\\hosts", "\r\n10.255.255.1 workers.cloudflare.com sparrow.cloudflare.com registry.npmjs.org\r\n"); spawnSync("ipconfig", ["/flushdns"]); rmSync(join(DIR, "node_modules", ".mf"), { recursive: true, force: true }); await bat(DIR, "업무보고 실행.bat"); log(await health(), runlog()); kill(/./); await wait(2000); },
};
for (const [k, f] of Object.entries(S)) if (!only || only.includes(k)) { log(`######## ${k}`); try { await f(); } catch (e) { log("ERR", e.stack); } }
kill(/./); process.exit(0);
