// Opens every page of a running site in Chrome, at desktop and phone width, and fails on a page
// that shows an error, throws in the console, asks the site for a file it does not have or scrolls
// sideways. Then it checks a real swap on the Check page, end to end against mainnet. Usage: node scripts/live-check.mjs <site URL> [shots folder]
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const site = (process.argv[2] || "").replace(/\/?$/, "/");
const shots = process.argv[3];
if (!/^https?:\/\//.test(site)) throw new Error("usage: node scripts/live-check.mjs <site URL> [shots folder]");
if (shots) mkdirSync(shots, { recursive: true });

const AGG = "CARVQXFP4JF5ELLXUMQ6DALR346YVGBMQOHB4ENA7SSVXAYABXLBDDC4";
const pages = [
  ["home", "", "What it has done so far"],
  ["check", "sign.html", "Check before"],
  ["wallet", "wallet.html", "Check your"],
  ["directory", "directory.html", "The whole"],
  ["signer", "signer.html", "with a part in the most contracts"],
  ["contract", `contract.html?id=${AGG}`, "What the admin can do"],
  ["manifests", "manifests.html", "Trust, then"],
  ["alerts", "alerts.html", "Track record"],
  ["forecast", "forecast.html", "Recorded before"],
  ["early", "early.html", "before they happen"],
];
const CHROME = process.env.CHROME || {
  win32: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  darwin: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
}[process.platform] || "google-chrome";
// a new profile each time: the Wallet page remembers earlier visits
const profile = mkdtempSync(join(tmpdir(), "lever-live-check-"));
const chrome = spawn(CHROME, ["--headless=new", "--disable-gpu", "--no-sandbox", "--remote-debugging-port=9335", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws;
for (let i = 0; i < 60 && !ws; i++) {
  await sleep(250);
  try {
    const page = (await (await fetch("http://127.0.0.1:9335/json")).json()).find((t) => t.type === "page");
    if (page) ws = new WebSocket(page.webSocketDebuggerUrl);
  } catch { /* chrome is still starting */ }
}
if (!ws) throw new Error("Chrome did not start");
await new Promise((r) => ws.addEventListener("open", r));
let id = 0;
let errors = [];
const waiting = new Map();
ws.addEventListener("message", (m) => {
  const d = JSON.parse(m.data);
  if (waiting.has(d.id)) { waiting.get(d.id)(d.result || {}); waiting.delete(d.id); }
  if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
  if (d.method === "Network.responseReceived" && d.params.response.status >= 400 && d.params.response.url.startsWith(site)) errors.push(`HTTP ${d.params.response.status} for ${d.params.response.url}`);
});
const send = (method, params = {}) => new Promise((r) => { const n = ++id; waiting.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const evaluate = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result?.value;
const until = async (expression, seconds) => {
  for (let i = 0; i < seconds * 4; i++) { if (await evaluate(expression)) return true; await sleep(250); }
  return false;
};
const shot = async (name) => { if (shots) writeFileSync(join(shots, `${name}.png`), Buffer.from((await send("Page.captureScreenshot", { captureBeyondViewport: false })).data, "base64")); };

await send("Runtime.enable");
await send("Page.enable");
await send("Network.enable");
const problems = [];
for (const [width, kind] of [[1440, "desktop"], [360, "phone"]]) {
  await send("Emulation.setDeviceMetricsOverride", { width, height: 1000, deviceScaleFactor: 1, mobile: width < 500 });
  for (const [name, path, text] of pages) {
    errors = [];
    await send("Page.navigate", { url: site + path });
    const ready = await until(`!document.querySelector("main")?.hasAttribute("aria-busy") && document.body.innerText.replace(/\\s+/g," ").toLowerCase().includes(${JSON.stringify(text.toLowerCase())})`, 25);
    const broken = await evaluate(`Boolean(document.querySelector("main .err")) || document.body.innerText.includes("[object HTML")`);
    // fonts can still be settling, so only a page that stays too wide fails
    await until(`document.documentElement.scrollWidth <= ${width}`, 3);
    const wide = await evaluate("document.documentElement.scrollWidth");
    if (!ready) problems.push(`${kind} ${name}: "${text}" did not appear`);
    if (broken) problems.push(`${kind} ${name}: shows an error`);
    if (wide > width) problems.push(`${kind} ${name}: scrolls sideways (${wide}px)`);
    if (errors.length) problems.push(`${kind} ${name}: ${errors[0].split("\n")[0]}`);
    await shot(`${kind}-${name}`);
    console.log(`${kind} ${name}: ${ready && !broken && wide <= width && !errors.length ? "ok" : "PROBLEM"}`);
  }
}
// the phone menu: closed at first, open after a tap, with every page in it, and closed by Escape
await send("Page.navigate", { url: site });
await until(`Boolean(document.querySelector(".menu-btn")) && !document.querySelector("main")?.hasAttribute("aria-busy")`, 20);
const links = () => evaluate(`[...document.querySelectorAll("#menu a")].filter((a) => a.offsetWidth).length`);
const menu = [await links()];
await evaluate(`document.querySelector(".menu-btn").click()`);
menu.push(await links());
await shot("phone-menu");
await evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`);
menu.push(await links());
console.log(`phone menu: ${menu.join(", ")} links`);
if (menu.join() !== "0,7,0") problems.push(`the phone menu showed ${menu.join(", ")} links, not 0, 7, 0`);
await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1400, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: `${site}sign.html` });
await until(`document.querySelectorAll(".sign-examples button").length > 0`, 20);
await evaluate(`document.querySelector(".sign-examples button").click()`);
const done = await until(`/This transaction can run \\d+ contracts/.test(document.querySelector("#sign-out")?.innerText || "")`, 60);
const said = await evaluate(`(document.querySelector("#sign-out h2") || document.querySelector("#sign-out"))?.innerText || ""`);
console.log(`real swap: ${said}`);
if (!done) problems.push("the real swap was not checked");
if (done && !await evaluate(`/Can pause or restrict it, confirmed by simulation on/.test(document.querySelector("#sign-out").innerText)`)) problems.push("the real swap does not say who can pause the contract it calls");
if (!await until(`/At most 10 XLM can leave your account/.test(document.querySelector(".worst")?.innerText || "")`, 40)) problems.push("the worst case of the real swap was not shown");
await shot("desktop-real-swap");
// a sample wallet, read live and compared with the published reading
await send("Page.navigate", { url: `${site}wallet.html` });
await until(`document.querySelectorAll(".sign-examples button").length > 1`, 20);
await evaluate(`document.querySelector(".sign-examples button").click()`);
if (!await until(`/since 26 Dec 2026/.test(document.querySelector(".changes")?.innerText || "")`, 60)) problems.push("the sample wallet was not checked");
console.log(`sample wallet: ${await evaluate(`(document.querySelector("#wallet-out h2") || document.querySelector("#wallet-out"))?.innerText || ""`)}`);
await shot("desktop-wallet");
// the home page's first example, in one click
await send("Page.navigate", { url: site });
await until(`document.querySelectorAll(".sign-examples.try button").length === 3`, 20);
for (const [n, wants] of [[0, /at once/], [1, /normally after 3 days|New code is scheduled/], [2, /cannot be replaced/]]) {
  await evaluate(`document.querySelector("#lookup-result").replaceChildren(), document.querySelectorAll(".sign-examples.try button")[${n}].click()`);
  await until(`Boolean(document.querySelector(".quick-says, #lookup-result .quick"))`, 30);
  const answer = await evaluate(`(document.querySelector(".quick-says") || document.querySelector("#lookup-result .quick"))?.innerText || ""`);
  console.log(`home example ${n + 1}: ${answer}`);
  if (!wants.test(answer)) problems.push(`home example ${n + 1} did not say ${wants}: ${answer || "no answer"}`);
  await shot(`desktop-example-${n + 1}`);
}
ws.close();
const closed = new Promise((r) => chrome.once("exit", r));
chrome.kill();
await Promise.race([closed, sleep(5000)]);
try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* a leftover temporary folder is harmless */ }
if (problems.length) { console.error(problems.map((p) => `FAIL ${p}`).join("\n")); process.exit(1); }
console.log("PASS every page works");
process.exit(0);
