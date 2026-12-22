// Renders Lever's published data (data/latest.json -> data/<version>/...) into the pages.
// Text always goes in through textContent; only http(s) links are ever made clickable.

const PAGE = document.body.dataset.page;
const STRKEY_C = /^C[A-Z2-7]{55}$/;

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

const safeUrl = (u) => (typeof u === "string" && /^https?:\/\//i.test(u) ? u : null);
const short = (id) => (id && id.length > 12 ? `${id.slice(0, 5)}…${id.slice(-4)}` : id || "");
const fmt = (n) => Number(n).toLocaleString("en-US");
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const status = (cls, text) => h("span", { class: `status ${cls}` }, text);
const pad2 = (n) => String(n).padStart(2, "0");

function dateOf(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

async function getJSON(path) {
  const r = await fetch(path, { cache: "no-store" });
  if (!r.ok) throw new Error(`${path} answered HTTP ${r.status}`);
  return r.json();
}

async function loadData() {
  const pointer = await getJSON("data/latest.json");
  if (typeof pointer.path !== "string" || !/^data\/\d{8}T\d{6}Z\/index\.json$/.test(pointer.path)) {
    throw new Error("data/latest.json does not point at a published version");
  }
  const base = pointer.path.replace(/index\.json$/, "");
  const index = await getJSON(pointer.path);
  const ok = (index.contracts || []).filter((c) => c.ok && STRKEY_C.test(c.id));
  const reports = new Map();
  await Promise.all(ok.map(async (c) => reports.set(c.id, await getJSON(`${base}reports/${c.id}.json`))));
  const files = index.watch_files || [];
  const runs = files.includes("runs.json") ? await getJSON(`${base}runs.json`).catch(() => null) : null;
  const alerts = files.includes("alerts.json") ? await getJSON(`${base}alerts.json`).catch(() => null) : null;
  return { base, index, reports, runs, alerts };
}

async function loadChecks(d) {
  const out = [];
  for (const c of d.index.checks || []) {
    if (!c.ok || !/^[a-z0-9-]+$/.test(c.name)) continue;
    out.push({ name: c.name, data: await getJSON(`${d.base}checks/${c.name}.json`) });
  }
  return out;
}

// ---------- shared reading of a report ----------

function nameOf(d, id) {
  const c = (d.index.contracts || []).find((x) => x.id === id);
  return c ? { protocol: c.protocol, name: c.name } : { protocol: "", name: short(id) };
}

const fullName = (n) => `${n.protocol} ${n.name}`.trim();

function primaryRole(r) {
  const roles = r.roles || [];
  return roles.find((x) => /admin$/i.test(x.path)) || roles[0] || null;
}

function keysText(n, of) {
  return `${n} of ${of} key${of === 1 ? "" : "s"}`;
}

// The keys that finally stand behind a holder: through an owner-controlled contract if needed.
function finalKeys(held) {
  if (!held) return null;
  if (held.kind === "keys") return { n: held.needed, of: held.of, held };
  if (held.kind === "contract") {
    const inner = (held.inner || [])[0];
    return inner ? finalKeys(inner.held_by) : null;
  }
  return null;
}

function controlText(role) {
  if (!role) return "No admin stored";
  const held = role.held_by || {};
  const who = `${role.path} · ${short(role.address)}`;
  switch (held.kind) {
    case "keys":
      return `${who} · ${keysText(held.needed, held.of)}`;
    case "locked":
      return `${who} · locked; nobody can sign`;
    case "missing_account":
      return `${who} · account does not exist`;
    case "contract": {
      const k = finalKeys(held);
      const kind = (held.contract_kind || "unknown").replace(/_/g, " ");
      return `${who} · ${kind === "unknown" ? "a contract of unknown kind" : `${kind} contract`}${k ? ` · its owner needs ${keysText(k.n, k.of)}` : ""}`;
    }
    case "unresolved":
      return `${who} · unresolved`;
    default:
      return who;
  }
}

function codeStatus(r) {
  const c = r.code || {};
  if (c.kind === "external_ref") return status("danger", "Set by its owner");
  if (c.kind === "wasm" && c.can_replace_own_code) return status("danger", "Replaceable");
  return status("neutral", "Fixed");
}

function pauseStatus(r) {
  const has = (r.admin_functions || []).some((f) => f.category === "pause");
  const roles = r.roles || [];
  if (!has) return status("neutral", "No");
  if (roles.length && roles.every((x) => (x.held_by || {}).kind === "locked")) return status("neutral", "Admin locked");
  return status("danger", "Yes");
}

function freezable(r) {
  const codes = (r.asset_powers || []).filter((a) => a.can_freeze_balance && a.balance).map((a) => a.asset.split(":")[0]);
  return [...new Set(codes)];
}

function freezeStatus(r) {
  const f = freezable(r);
  return f.length ? status("danger", f.join(", ")) : status("neutral", "None");
}

function simulated(r) {
  return (r.admin_functions || []).filter((f) => f.simulation && f.simulation.succeeded);
}

// The strongest single fact: a code upgrade one key can perform, confirmed by simulation.
function headlineFinding(d) {
  for (const c of d.index.contracts || []) {
    const r = d.reports.get(c.id);
    if (!r || !(r.code || {}).can_replace_own_code) continue;
    const up = simulated(r).find((f) => f.category === "replace_code");
    const role = primaryRole(r);
    const k = role && finalKeys(role.held_by);
    if (up && k && k.n === 1) return { id: c.id, r, role, k, ledger: up.simulation.ledger };
  }
  return null;
}

function idLine(id) {
  return h("div", { class: "idline" }, h("span", { class: "trunc", title: id }, short(id)), h("button", { class: "copy", type: "button", "data-copy": id, "aria-label": "Copy full contract ID" }, "COPY"));
}

// ---------- page chrome ----------

function chrome(d) {
  const links = [["register", "index.html", "Register"], ["contract", "contract.html", "Contract"], ["manifests", "manifests.html", "Manifests"], ["alerts", "alerts.html", "Alerts"]];
  const top = document.getElementById("top");
  top.replaceChildren(
    h("a", { class: "brand", href: "index.html" }, h("span", { class: "brandmark" }, "L"), "lever", h("span", { class: "eyebrow", style: "margin-left:5px" }, "/ STELLAR")),
    h("nav", { class: "nav", "aria-label": "Main" }, links.map(([p, href, label]) => h("a", { href, class: p === PAGE ? "active" : "", "aria-current": p === PAGE ? "page" : null }, label))),
    h("div", { class: "net" }, `STELLAR ${(d && d.index.network) || "MAINNET"}`.toUpperCase()),
  );
  const when = d && dateOf(d.index.generated);
  document.getElementById("foot").replaceChildren(
    h("span", {}, "LEVER / AUTHORITY REGISTER"),
    h("span", {}, when ? `DATA PUBLISHED · ${when.toUpperCase()}` : ""),
    h("span", {}, "READ THE CHAIN. NOT THE CLAIM."),
  );
}

// A first run has no earlier snapshot, so only upgrade events were checked.
function runHeadline(x) {
  if (x.new_alerts) return `${x.new_alerts} change${x.new_alerts === 1 ? "" : "s"} detected.`;
  if (x.first_run || x.compared === 0) return "First snapshot taken; no upgrade events in the previous day.";
  if (x.compared === undefined) return "No changes detected.";
  return "No code, role or switch changes since the previous run.";
}

function runDetail(x) {
  const cmp = typeof x.compared === "number" && x.compared > 0 ? ` · ${x.compared} compared with the previous snapshot` : "";
  return `${x.read} of ${x.contracts} contracts read${cmp} · ledger ${fmt(x.ledger)}`;
}

// ---------- register (home) ----------

function stats(d) {
  const rs = [...d.reports.values()];
  const replaceable = rs.filter((r) => (r.code || {}).can_replace_own_code).length;
  const single = rs.filter((r) => (r.roles || []).some((x) => (x.held_by || {}).kind === "keys" && x.held_by.needed === 1)).length;
  const locked = rs.filter((r) => (r.roles || []).length && r.roles.every((x) => (x.held_by || {}).kind === "locked")).length;
  const sims = rs.reduce((n, r) => n + simulated(r).length, 0);
  const s = (n, label, red) => h("div", { class: "stat" }, h("b", { class: red ? "red" : "" }, pad2(n)), h("span", {}, label));
  return h("section", { class: "stats", "aria-label": "Summary" },
    s(rs.length, "Contracts mapped"), s(replaceable, "Code can be replaced", true), s(single, "Contracts with a 1-key role"),
    s(locked, "Admins nobody can sign for", true), s(sims, "Admin calls confirmed by simulation"));
}

function lookupForm(d) {
  const out = h("p", { id: "lookup-result", class: "tiny muted", "aria-live": "polite", style: "margin:9px 0 0" });
  const input = h("input", { id: "contract-address", "aria-label": "Stellar contract address", placeholder: "Paste a Stellar contract address…", maxlength: "56", autocomplete: "off", spellcheck: "false", required: "" });
  const form = h("form", { class: "search" }, input, h("button", { class: "btn", type: "submit" }, "INSPECT ADDRESS ↗"));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const v = input.value.trim().toUpperCase();
    if (!STRKEY_C.test(v)) {
      out.textContent = "Enter a 56-character Stellar contract address starting with C.";
      return;
    }
    if (d.reports.has(v)) {
      location.href = `contract.html?id=${v}`;
      return;
    }
    out.replaceChildren("Lever has not published a report for this contract yet. Map it yourself with ", h("span", { class: "mono" }, `lever scan ${v}`), ".");
  });
  return [form, out];
}

function register(d) {
  const f = headlineFinding(d);
  const right = f
    ? h("aside", { class: "hero-right" },
        h("div", { class: "finding-kicker" }, `MAINNET FINDING · ${fullName(nameOf(d, f.id)).toUpperCase()}`),
        h("div", { class: "finding-number" }, `${f.k.n} `, h("span", { class: "red" }, "key.")),
        h("div", { class: "finding-copy" }, `One signature can replace the ${fullName(nameOf(d, f.id))}'s code. The upgrade call was simulated on mainnet and needed only ${f.role.path}.`),
        h("div", { class: "evidence-line" }, h("span", {}, f.role.path.toUpperCase()), h("span", {}, keysText(f.k.n, f.k.of).toUpperCase())),
        h("div", { class: "evidence-line", style: "margin-top:0" }, h("span", {}, "SIMULATED ON MAINNET"), h("span", {}, `LEDGER ${fmt(f.ledger)}`)),
        h("a", { class: "btn outline", href: `contract.html?id=${f.id}`, style: "display:inline-block;margin-top:18px" }, "SEE THE EVIDENCE"))
    : null;

  const rows = (d.index.contracts || []).map((c) => {
    const r = d.reports.get(c.id);
    const label = h("div", {}, h("div", { class: "protocol" }, r ? h("a", { class: "protocol-link", href: `contract.html?id=${c.id}` }, `${c.protocol} ${c.name} `, h("span", { "aria-hidden": "true" }, "↗")) : `${c.protocol} ${c.name}`), idLine(c.id));
    if (!r) {
      return h("div", { class: "rrow" }, label, h("div", { "data-label": "Code" }, status("uncertain", "Unresolved")), h("div", { class: "owner", "data-label": "Control" }, c.error ? `Not read: ${c.error}` : "Not read"), h("div", {}), h("div", {}));
    }
    const role = primaryRole(r);
    const others = (r.roles || []).length - (role ? 1 : 0);
    const control = controlText(role) + (others > 0 ? ` · +${others} more role${others === 1 ? "" : "s"}` : "");
    return h("div", { class: "rrow" }, label,
      h("div", { "data-label": "Code" }, codeStatus(r)),
      h("div", { class: "owner", "data-label": "Control" }, control),
      h("div", { "data-label": "Pause" }, pauseStatus(r)),
      h("div", { "data-label": "Issuer freeze" }, freezeStatus(r)));
  });

  const runs = Array.isArray(d.runs) ? d.runs : [];
  const watcher = h("section", { class: "bottomgrid" },
    h("div", {},
      h("div", { class: "eyebrow" }, "03 / Watcher log"),
      runs.length ? h("h2", {}, `${runs.length} run${runs.length === 1 ? "" : "s"} published.`, h("br"), h("span", { class: "serif" }, runs.some((x) => x.new_alerts > 0) ? "Changes found." : runs.some((x) => x.compared > 0) ? "Nothing changed." : "Baseline only.")) : h("h2", {}, "No watcher runs published yet."),
      runs.slice(0, 4).map((x, i) => h("div", { class: "event" },
        h("time", { datetime: x.time }, dateOf(x.time).toUpperCase(), h("br"), `RUN ${pad2(runs.length - i)}`),
        h("div", {}, h("strong", {}, runHeadline(x)), h("div", { class: "muted tiny" }, runDetail(x))),
        x.new_alerts ? status("danger", "Changed") : status("good", "No change")))),
    h("aside", { class: "coverage" },
      h("div", { class: "eyebrow" }, "Monitoring status"),
      h("h3", {}, "Snapshots, not surveillance."),
      h("p", {}, runs.length ? `The last watcher run was on ${dateOf(runs[0].time)}. Lever shows only the runs it has published and claims nothing between them.` : "No watcher run has been published with this data."),
      h("div", { class: "mono" }, runs.length ? `LAST RUN · ${dateOf(runs[0].time).toUpperCase()}` : "NO RUNS")));

  return [
    h("section", { class: "hero" },
      h("div", {},
        h("div", { class: "eyebrow" }, `01 / Stellar authority register · ${d.reports.size} contracts mapped`),
        h("h1", { class: "h1" }, "Who holds the", h("br"), h("span", { class: "serif" }, "switch?")),
        h("p", { class: "lead" }, "Lever reads the powers built into Stellar contracts: who can replace their code, pause them, hand over control, or freeze the funds they hold. Every answer comes from the chain, with the evidence attached."),
        lookupForm(d)),
      right),
    stats(d),
    h("section", {},
      h("div", { class: "sectiontop" },
        h("div", {}, h("div", { class: "eyebrow" }, "02 / Contract register"), h("h2", {}, "Authority, at a glance.")),
        h("p", {}, `Read from Stellar ${d.index.network}; published ${dateOf(d.index.generated)}. Select a contract to inspect its evidence.`)),
      h("div", { class: "register" }, h("div", { class: "thead", "aria-hidden": "true" }, h("span", {}, "Protocol / contract"), h("span", {}, "Code"), h("span", {}, "Who controls it"), h("span", {}, "Pause"), h("span", {}, "Issuer freeze")), rows)),
    watcher,
  ];
}

// ---------- contract ----------

function chain(d, r) {
  const role = primaryRole(r);
  const steps = [{ title: short(r.contract), sub: fullName(nameOf(d, r.contract)) || "Contract", cls: "root" }];
  const edges = [];
  if (!role) return { steps, edges, text: "No admin address is stored in this contract." };
  let held = role.held_by || {};
  let path = role.path;
  let addr = role.address;
  for (let depth = 0; depth < 4; depth++) {
    edges.push(path);
    if (held.kind === "contract") {
      steps.push({ title: short(addr), sub: `Contract (${(held.contract_kind || "unknown").replace(/_/g, " ")})` });
      const inner = (held.inner || [])[0];
      if (!inner) break;
      path = inner.path;
      addr = inner.address;
      held = inner.held_by || {};
      continue;
    }
    steps.push({ title: short(addr), sub: held.kind === "keys" || held.kind === "locked" ? "Stellar account" : (held.kind || "").replace(/_/g, " ") });
    if (held.kind === "keys") {
      edges.push("signers");
      steps.push({ title: keysText(held.needed, held.of), sub: `Medium threshold ${held.threshold}`, cls: "key" });
    } else if (held.kind === "locked") {
      edges.push("signers");
      steps.push({ title: "No usable signer", sub: "Locked", cls: "locked" });
    }
    break;
  }
  const k = finalKeys(role.held_by);
  const text = k
    ? `The contract stores ${role.path}; following it ends at ${keysText(k.n, k.of)}.`
    : (role.held_by || {}).kind === "locked"
      ? `The contract stores ${role.path}, an account nobody can sign for.`
      : `The contract stores ${role.path}.`;
  return { steps, edges, text };
}

// Functions whose simulation asked only for the primary role's signature.
function canCall(r) {
  const role = primaryRole(r);
  if (!role) return null;
  const tag = `(${role.path})`;
  const names = simulated(r).filter((f) => f.simulation.needs_auth_from.length && f.simulation.needs_auth_from.every((a) => a.endsWith(tag))).map((f) => f.name);
  if (!names.length) return null;
  return [h("div", { class: "sub" }, `${role.path} alone can call, confirmed by simulation`), h("ul", { class: "cancall" }, names.map((n) => h("li", {}, n)))];
}

function authorityPanel(d, r) {
  const { steps, edges, text } = chain(d, r);
  const path = h("div", { class: `path${steps.length > 3 ? " long" : ""}`, role: "img", "aria-label": text });
  steps.forEach((s, i) => {
    if (i > 0) path.append(h("div", { class: "pedge", "aria-hidden": "true" }, h("span", {}, edges[i - 1] || "")));
    path.append(h("div", { class: `pnode ${s.cls || ""}` }, h("b", {}, s.title), h("small", {}, s.sub)));
  });
  const k = finalKeys((primaryRole(r) || {}).held_by);
  return h("section", { class: "panel dark" },
    h("div", { class: "panelhead" }, h("div", {}, h("div", { class: "eyebrow" }, "Authority path / read from the chain"), h("h2", {}, k && k.n === 1 ? "One path, one key." : "Who stands behind it.")), k ? status(k.n === 1 ? "danger" : "uncertain", k.n === 1 ? "High control" : "Multisig") : null),
    path,
    canCall(r),
    h("div", { class: "summary" }, text));
}

function signerPanel(r) {
  const role = primaryRole(r);
  const held = (role || {}).held_by || {};
  const k = finalKeys(held);
  const panel = h("section", { class: "panel" });
  const head = (title, badge) => h("div", { class: "panelhead" }, h("div", {}, h("div", { class: "eyebrow" }, "Signer anatomy"), h("h2", {}, title)), badge);
  if (!role) {
    panel.append(head("No admin stored.", status("good", "No admin")), h("p", { class: "summary" }, "Lever found no address under a role-like name in this contract's storage."));
    return panel;
  }
  if (held.kind === "locked") {
    panel.append(head("Nobody can sign.", status("good", "Locked")), h("p", { class: "mono tiny", style: "overflow-wrap:anywhere" }, role.address),
      h("p", { class: "summary" }, "The account's own key has weight 0 and there are no other signers, so no transaction can be authorized for it."));
    return panel;
  }
  const keysHeld = held.kind === "contract" ? ((held.inner || [])[0] || {}).held_by || {} : held;
  const meter = h("div", { class: `keyrow${k && k.n > 1 ? " ok" : ""}`, "aria-hidden": "true" });
  for (let i = 0; i < Math.min((k || {}).of || 0, 12); i++) meter.append(h("i", { class: i < k.n ? "on" : "" }));
  panel.append(
    head(k ? (k.n === 1 ? "One key. No quorum." : `${k.n} keys of ${k.of}.`) : "Not resolved.", k ? status(k.n === 1 ? "danger" : "uncertain", keysText(k.n, k.of)) : status("uncertain", "Unresolved")),
    h("div", { class: "eyebrow" }, `${role.path}${held.kind === "contract" ? " (a contract)" : ""}`),
    h("p", { class: "mono", style: "font-size:12px;overflow-wrap:anywhere" }, role.address),
    meter,
    k ? h("div", { class: "facts" },
      h("span", {}, "Keys needed to authorize a contract call"), h("b", {}, keysText(k.n, k.of)),
      h("span", {}, "Medium threshold (what contract calls use)", keysHeld.threshold === 0 ? h("small", { class: "note" }, "0 means any one key with weight can sign") : null), h("b", {}, String(keysHeld.threshold ?? "")),
      keysHeld.rewire_needed != null ? [h("span", {}, "Keys needed to change its signers"), h("b", {}, String(keysHeld.rewire_needed))] : [],
      (keysHeld.other_signers || []).length ? [h("span", {}, "Other signer types"), h("b", {}, String(keysHeld.other_signers.length))] : []) : null,
    h("p", { class: "summary" }, held.kind === "contract"
      ? `The role is held by a contract that ${held.can_replace_own_code ? "can" : "cannot"} replace its own code; the keys shown are its owner's.`
      : "Source: Horizon account signers and thresholds. This is the account's signing setup, not a claim about who the people are."));
  return panel;
}

function functionsPanel(r) {
  const fns = r.admin_functions || [];
  const ok = fns.filter((f) => f.simulation && f.simulation.succeeded).length;
  const rows = fns.map((f) => {
    const s = f.simulation;
    let caller = "Not known";
    let evidence = [status("neutral", "Not simulated")];
    if (s && s.succeeded) {
      caller = s.needs_auth_from.length ? s.needs_auth_from.map((a) => a.replace(/^([GC][A-Z2-7]{55})/, (m) => short(m))).join(" and ") : "Anyone";
      evidence = [status("good", "Confirmed"), h("div", { class: "proof" }, `Simulation · L ${fmt(s.ledger)}`)];
    } else if (s) {
      evidence = [status("uncertain", "Simulation failed"), h("div", { class: "proof" }, (s.error || "").replace("HostError: ", ""))];
    }
    if (f.who && !/^not known/.test(f.who) && !(s && s.succeeded)) caller = f.who;
    return h("tr", {}, h("td", { class: "mono" }, f.signature), h("td", { "data-label": "What it does" }, cap(f.meaning)), h("td", { "data-label": "Who must sign", style: "overflow-wrap:anywhere" }, caller), h("td", { "data-label": "Evidence" }, evidence));
  });
  return h("section", { class: "panel", style: "margin:18px 0" },
    h("div", { class: "panelhead" }, h("div", {}, h("div", { class: "eyebrow" }, "Callable surface / mainnet simulation"), h("h2", {}, fns.length ? "What the admin can do." : "No admin functions found.")), fns.length ? status("good", `${ok} confirmed`) : null),
    fns.length ? h("div", { class: "tablewrap" }, h("table", { class: "table" }, h("thead", {}, h("tr", {}, h("th", {}, "Function"), h("th", {}, "What it does"), h("th", {}, "Who must sign"), h("th", {}, "Evidence"))), h("tbody", {}, rows))) : null,
    h("p", { class: "summary" }, "Functions are found by name and signature, then each call is simulated on mainnet to see whose signature it needs. Nothing is signed or sent. A failed simulation is not proof that a function is absent."));
}

function docsPanel(d, r, checks) {
  const hit = checks.find((c) => (c.data.manifest.contracts || []).some((x) => x.id === r.contract));
  const panel = h("section", { class: "panel" }, h("div", { class: "eyebrow" }, "Protocol description vs chain"));
  if (!hit) {
    panel.append(h("h2", { style: "font-size:25px;letter-spacing:-.06em;margin:6px 0 15px" }, "No manifest checked."), h("p", { class: "summary" }, "Lever has not checked a powers manifest for this contract."));
    return panel;
  }
  const mc = hit.data.manifest.contracts.find((x) => x.id === r.contract);
  const quoted = (mc.claims || []).filter((c) => c.source && c.source.quote);
  const unclaimed = (hit.data.check.unclaimed || []).filter((u) => u.includes(`(${r.contract}): `)).map((u) => afterLabel(u, r.contract));
  panel.append(
    h("h2", { style: "font-size:25px;letter-spacing:-.06em;margin:6px 0 15px" }, unclaimed.length ? "The docs stop short." : "The docs and the chain agree."),
    h("div", { class: "compare" },
      h("div", {}, h("h3", {}, "Public docs say"), quoted.length ? quoted.map((c) => h("p", {}, `“${c.source.quote}”`, safeUrl(c.source.url) ? h("span", { class: "claim-src" }, h("a", { href: c.source.url, rel: "noopener", target: "_blank" }, new URL(c.source.url).host)) : null)) : h("p", {}, "No quoted claim.")),
      h("div", {}, h("h3", {}, "Seen on chain, not in the docs"), unclaimed.length ? unclaimed.map((u) => h("p", {}, u)) : h("p", {}, "Nothing left out."))),
    h("p", { class: "summary" }, hit.data.manifest.author));
  return panel;
}

function evidencePanel(r) {
  return h("section", { class: "panel" },
    h("div", { class: "eyebrow" }, "Evidence ledger"),
    h("h2", { style: "font-size:25px;letter-spacing:-.06em;margin:6px 0 15px" }, "Follow the proof."),
    h("div", { class: "evidence" }, (r.evidence || []).map((e) => h("div", {}, h("b", {}, cap(e.claim)), h("span", { style: "overflow-wrap:anywhere" }, e.source)))),
    h("p", { class: "summary" }, `CAP-77: ${r.network_freeze.frozen_keys_on_network} keys frozen on the network; ${r.network_freeze.touching_this.length ? `this contract is touched: ${r.network_freeze.touching_this.join("; ")}` : "none touch this contract or its roles"}.`));
}

function assetsPanel(r) {
  const a = r.asset_powers || [];
  if (!a.length) return null;
  return h("section", { class: "panel", style: "margin:18px 0" },
    h("div", { class: "eyebrow" }, "Powers outside the protocol"),
    h("h2", { style: "font-size:25px;letter-spacing:-.06em;margin:6px 0 10px" }, "Who else can freeze its funds."),
    a.map((x) => h("div", { class: "asset-row" },
      h("div", {}, h("b", {}, x.asset.split(":")[0]), h("div", { class: "proof" }, x.balance ? `Holds ${fmt(Number(x.balance.amount) / 1e7)} · ${x.path}` : `No balance entry · ${x.path}`), x.note ? h("div", { class: "proof" }, x.note) : null),
      x.can_freeze_balance ? status("danger", "Issuer can freeze") : status("neutral", "Issuer cannot freeze"),
      x.can_claw_back_balance ? status("danger", "Can claw back") : status("neutral", "No clawback"))),
    h("p", { class: "summary" }, "Freezing needs the issuer's AUTH_REVOCABLE flag; clawback needs the clawback flag on this contract's own balance entry."));
}

async function contractPage(d) {
  const want = new URLSearchParams(location.search).get("id");
  const f = headlineFinding(d);
  const id = want && STRKEY_C.test(want) ? want : f ? f.id : (d.index.contracts || [])[0]?.id;
  const r = d.reports.get(id);
  if (!r) {
    return [h("section", { class: "err" }, h("div", { class: "eyebrow" }, "Contract inspection"), h("h1", {}, "No published report for this contract."), h("p", { class: "lead" }, "Lever maps any contract on demand from the command line:"), h("p", { class: "mono", style: "overflow-wrap:anywhere;margin:0 0 22px" }, `lever scan ${want || "<contract-id>"}`), h("a", { class: "btn outline", href: "index.html" }, "BACK TO THE REGISTER"))];
  }
  const checks = await loadChecks(d).catch(() => []);
  const n = nameOf(d, id);
  const replace = (r.code || {}).can_replace_own_code;
  const role = primaryRole(r);
  const k = role && finalKeys(role.held_by);
  const paused = Object.entries((r.switches || []).reduce((m, s) => ({ ...m, [s.path]: s.value }), {})).find(([p]) => /paused$/i.test(p));
  const statusNote = (r.notes || []).find((x) => /^Pool status/.test(x.text));
  document.title = `${fullName(n)} · Lever`;
  return [
    h("section", { class: "pagehead" },
      h("div", {}, h("div", { class: "crumb" }, h("a", { href: "index.html" }, "REGISTER"), ` / ${fullName(n).toUpperCase()}`), h("div", { class: "eyebrow" }, `Contract inspection · Stellar ${r.network}`),
        replace ? h("h1", { class: "h1" }, "The code can", h("br"), "be ", h("span", { class: "serif red" }, "replaced.")) : h("h1", { class: "h1" }, "The code is", h("br"), h("span", { class: "serif" }, "fixed.")),
        h("p", { class: "address" }, id)),
      h("div", {}, replace ? status("danger", "Replaceable · confirmed") : status("neutral", "Cannot replace its own code"),
        h("p", { class: "muted tiny", style: "max-width:270px;margin:12px 0 0" }, replace ? `The Wasm imports ${(r.code.replace_via || []).join(" and ")}.` : r.code.kind === "wasm" ? "The Wasm imports no host function that replaces its code." : ""))),
    h("section", { class: "verdicts" },
      h("div", { class: "verdict" }, h("div", { class: "vlabel" }, "01 / Who controls it"), h("div", { class: `vmain${k && k.n === 1 ? " red" : ""}` }, k ? `${k.n} of ${k.of}` : role ? ((role.held_by || {}).kind === "locked" ? "Locked" : "Unresolved") : "No admin"), h("p", {}, role ? controlText(role) : "No role-like address in storage.")),
      h("div", { class: "verdict" }, h("div", { class: "vlabel" }, "02 / Pause state"), h("div", { class: "vmain" }, paused ? (paused[1] === "true" ? "Paused" : "Not paused") : statusNote ? `Status ${(statusNote.text.match(/status (\d+)/i) || [])[1] ?? "noted"}` : "No switch read"), h("p", {}, paused ? h("span", { class: "mono" }, `${paused[0]} = ${paused[1]}`) : statusNote ? statusNote.text : "No pause flag in instance storage.")),
      h("div", { class: "verdict" }, h("div", { class: "vlabel" }, "03 / Network freeze"), h("div", { class: "vmain" }, r.network_freeze.touching_this.length ? "Frozen" : "Not frozen"), h("p", {}, r.network_freeze.touching_this.length ? r.network_freeze.touching_this.join("; ") : "No CAP-77 frozen key touches this contract or its roles."))),
    h("div", { class: "layout2" }, authorityPanel(d, r), signerPanel(r)),
    functionsPanel(r),
    assetsPanel(r),
    h("div", { class: "layout2" }, docsPanel(d, r, checks), evidencePanel(r)),
    (r.delays || []).length || (r.notes || []).length ? h("section", { class: "panel", style: "margin:18px 0" }, h("div", { class: "eyebrow" }, "Protocol facts"), [...(r.delays || []), ...(r.notes || [])].map((x) => h("div", { class: "event", style: "grid-template-columns:1fr" }, h("div", {}, h("strong", {}, x.text), safeUrl(x.source) ? h("div", { class: "claim-src" }, h("a", { href: x.source, rel: "noopener", target: "_blank" }, x.source)) : h("div", { class: "claim-src" }, x.source))))) : null,
    h("section", { class: "panel", style: "margin-bottom:55px" }, h("div", { class: "eyebrow" }, "Limits"), (r.limits || []).map((l) => h("p", { class: "summary" }, l))),
  ];
}

// ---------- manifests ----------

function verdictStatus(v) {
  return v === "matches" ? status("good", "Matches chain") : v === "differs" ? status("danger", "Differs") : status("uncertain", "Cannot check");
}

// Check results and unclaimed powers are labelled "<name> (<id>)"; strip that prefix for display.
function afterLabel(text, id) {
  const at = text.indexOf(`(${id}): `);
  return tidy(at < 0 ? text : text.slice(at + id.length + 4));
}

// the check output says "1 of 1 keys"; keep the singular right
const tidy = (t) => cap(String(t).replace(/\b1 of (\d+) keys\b/g, (m, n) => keysText(1, Number(n))));

function manifestSection(d, c, i) {
  const { manifest, check, declarations } = c.data;
  const rows = [];
  for (const mc of manifest.contracts || []) {
    const own = (check.results || []).filter((x) => x.contract === `${mc.name} (${mc.id})`);
    if (own.length === 1 && own[0].claim === "all claims") {
      rows.push(h("div", { class: "mrow" }, h("div", {}, h("b", {}, mc.name), ": all claims"), h("div", {}, tidy(own[0].observed)), verdictStatus(own[0].verdict)));
      continue;
    }
    own.forEach((res, j) => {
      const claim = (mc.claims || [])[j] || {};
      const src = claim.source && claim.source.quote ? h("span", { class: "claim-src" }, `Source: “${claim.source.quote}” `, safeUrl(claim.source.url) ? h("a", { href: claim.source.url, rel: "noopener", target: "_blank" }, new URL(claim.source.url).host) : null) : h("span", { class: "claim-src" }, "No source quoted");
      rows.push(h("div", { class: "mrow" }, h("div", {}, h("b", {}, mc.name), `: ${tidy(res.claim)}`, src), h("div", {}, tidy(res.observed)), verdictStatus(res.verdict)));
    });
  }
  const ids = (manifest.contracts || []).map((x) => x.id);
  const unclaimed = (check.unclaimed || []).map((u) => {
    const id = ids.find((x) => u.includes(`(${x}): `));
    const mc = (manifest.contracts || []).find((x) => x.id === id);
    return { who: mc ? mc.name : "", what: id ? afterLabel(u, id) : u };
  });
  const decl = Object.values(declarations || {}).flat();
  const drafted = /^Drafted by Lever/i.test(manifest.author);
  return h("section", { class: "panel", style: "margin:18px 0" },
    h("div", { class: "panelhead" }, h("div", {}, h("div", { class: "eyebrow" }, `${pad2(i + 1)} / Stellar ${manifest.network}`), h("h2", {}, manifest.protocol)), drafted ? status("uncertain", "Lever-drafted from docs") : status("neutral", "Written by the admin")),
    h("p", { class: "summary", style: "margin-top:0" }, manifest.author),
    rows.length ? h("div", { class: "mrows" }, h("div", { class: "mrow mhead", "aria-hidden": "true" }, h("span", {}, "Claim"), h("span", {}, "Seen on chain"), h("span", {}, "Verdict")), rows) : h("p", { class: "summary" }, "This manifest makes no claims, so every power seen on chain is listed below."),
    unclaimed.length ? h("div", { class: "unclaimed" }, h("div", { class: "eyebrow" }, "Seen on chain, not in the manifest"), h("ul", {}, unclaimed.map((u) => h("li", {}, h("span", {}, u.who ? h("b", {}, `${u.who}: `) : null, u.what), status("danger", "Not claimed"))))) : null,
    h("div", { style: "margin-top:16px" }, decl.length
      ? decl.map((x) => h("div", { class: "event", style: "grid-template-columns:1fr auto" }, h("div", {}, h("strong", {}, `Declared on chain by ${short(x.signer)}, which holds ${x.role}`), h("div", { class: "muted tiny" }, `Lever registry on ${c.data.registry.network} · ledger ${fmt(x.declared_ledger)}`)), x.matches_file ? status("good", "Hash matches") : status("danger", "Hash differs")))
      : h("p", { class: "summary" }, "No address holding a role in these contracts has declared this manifest on the Lever registry.")));
}

async function manifestsPage(d) {
  const checks = await loadChecks(d);
  return [
    h("section", { class: "pagehead" },
      h("div", {}, h("div", { class: "crumb" }, h("a", { href: "index.html" }, "REGISTER"), " / MANIFESTS"), h("div", { class: "eyebrow" }, "Claims against observed authority"), h("h1", { class: "h1" }, "Trust, then", h("br"), h("span", { class: "serif" }, "verify.")),
        h("p", { class: "lead" }, "A manifest is a protocol's own list of its powers. Lever checks each claim against the contract and lists the powers the manifest leaves out. A protocol can also sign its manifest on chain from an address that holds a role in the contract.")),
      h("div", {}, status("uncertain", "No mainnet protocol has signed one yet"))),
    checks.map((c, i) => manifestSection(d, c, i)),
  ];
}

// ---------- alerts ----------

function alertsPage(d) {
  const runs = Array.isArray(d.runs) ? d.runs : [];
  const alerts = Array.isArray(d.alerts) ? d.alerts : [];
  const last = runs[0];
  const stat = (n, label, red) => h("div", { class: "stat" }, h("b", { class: red ? "red" : "" }, n), h("span", {}, label));
  return [
    h("section", { class: "pagehead" },
      h("div", {}, h("div", { class: "crumb" }, h("a", { href: "index.html" }, "REGISTER"), " / ALERTS"), h("div", { class: "eyebrow" }, "Watcher activity"), h("h1", { class: "h1" }, "Change leaves", h("br"), "a ", h("span", { class: "serif" }, "trace.")),
        h("p", { class: "lead" }, "The watcher reads every contract's code, roles and pause switches, and listens for code-upgrade events. It records only what it saw on the runs listed here.")),
      h("div", {}, last ? status("neutral", `Last run · ${dateOf(last.time)}`) : status("uncertain", "No runs published"))),
    h("section", { class: "stats", style: "grid-template-columns:repeat(4,1fr)" }, stat(pad2(runs.length), "Runs published"), stat(last ? pad2(last.contracts) : "00", "Contracts in the last run"), stat(pad2(alerts.length), "Changes recorded", alerts.length > 0), stat(last ? fmt(last.ledger) : "–", "Ledger of the last run")),
    h("div", { class: "layout2", style: "margin-bottom:18px" },
      h("section", { class: "panel" },
        h("div", { class: "eyebrow" }, "Recorded changes"),
        alerts.length
          ? alerts.map((a) => h("div", { class: "event", style: "grid-template-columns:1fr auto" }, h("div", {}, h("strong", {}, `${short(a.contract)}: ${a.detail}`), h("div", { class: "muted tiny" }, `ledger ${fmt(a.ledger)}${a.tx ? ` · transaction ${short(a.tx)}` : ""}`)), status("danger", (a.kind || "").replace(/_/g, " "))))
          : h("div", { class: "empty", style: "padding:28px 0" }, h("h3", {}, "No changes recorded."), h("p", { class: "muted tiny" }, runs.some((x) => x.compared > 0) ? `Across ${runs.filter((x) => x.compared > 0).length} run${runs.filter((x) => x.compared > 0).length === 1 ? "" : "s"} compared with an earlier snapshot, no code, role or switch changed.` : runs.length ? "Only a first snapshot has been taken, so nothing has been compared yet." : "No watcher run has been published yet."))),
      h("section", { class: "panel" },
        h("div", { class: "eyebrow" }, "Example only · not observed"),
        h("h2", { style: "font-size:22px;letter-spacing:-.05em;margin:6px 0 14px" }, "An alert will look like this."),
        h("div", { class: "example" }, h("div", { class: "tag" }, "Example · code replaced"), h("p", { style: "margin:8px 0 0" }, "Contract C… : code changed from wasm <old hash> to wasm <new hash>, seen in an executable_update event"), h("p", { class: "muted tiny" }, "ledger and transaction hash appear here")),
        h("p", { class: "summary" }, "A format example. It does not describe anything that happened."))),
    h("section", { class: "panel", style: "margin-bottom:55px" },
      h("div", { class: "eyebrow" }, "Published runs"),
      runs.length ? runs.map((x, i) => h("div", { class: "event" }, h("time", { datetime: x.time }, dateOf(x.time).toUpperCase(), h("br"), `RUN ${pad2(runs.length - i)}`), h("div", {}, h("strong", {}, runHeadline(x)), h("div", { class: "muted tiny" }, runDetail(x))), x.new_alerts ? status("danger", "Changed") : status("good", "No change")))
        : h("p", { class: "summary" }, "No runs yet.")),
  ];
}

// ---------- boot ----------

document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-copy]");
  if (!b) return;
  e.preventDefault();
  try {
    await navigator.clipboard.writeText(b.dataset.copy);
    const old = b.textContent;
    b.textContent = "COPIED";
    setTimeout(() => (b.textContent = old), 1100);
  } catch {
    b.textContent = "SELECT ID";
  }
});

(async () => {
  const main = document.getElementById("main");
  chrome(null);
  try {
    const d = await loadData();
    chrome(d);
    const render = { register, contract: contractPage, manifests: manifestsPage, alerts: alertsPage }[PAGE];
    main.replaceChildren(...[await render(d)].flat(Infinity).filter(Boolean));
  } catch (err) {
    main.replaceChildren(h("section", { class: "err" }, h("div", { class: "eyebrow" }, "Unresolved"), h("h1", {}, "The published data could not be read."), h("p", { class: "lead" }, String(err.message || err))));
  } finally {
    main.removeAttribute("aria-busy");
  }
})();
