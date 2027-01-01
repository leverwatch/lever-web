// Starts every page: loads the published data, draws the frame and hands over to the page's own file.
// Text always goes in through textContent; only http(s) links are ever made clickable.
// What each page says is decided in read.js; the page files only build the DOM.

import { dateOf } from "./read.js";
import { h } from "./dom.js";
import { walletPage, signerPage } from "./people.js";
import { forecastPage } from "./forecast-page.js";
import { earlyPage } from "./early-page.js";
import { loadData } from "./data.js";
import { alertsPage } from "./alerts-page.js";
import { register } from "./home-page.js";
import { contractPage } from "./contract-page.js";
import { manifestsPage } from "./manifests-page.js";
import { signPage } from "./sign-page.js";
import { directoryPage } from "./directory-page.js";

const PAGE = document.body.dataset.page;

// The phone menu. Its state sits on the header itself, which is kept when the header is drawn again.
function openMenu(open) {
  const top = document.getElementById("top");
  top.classList.toggle("open", open);
  const b = top.querySelector(".menu-btn");
  b.setAttribute("aria-expanded", String(open));
  b.setAttribute("aria-label", open ? "Close menu" : "Open menu");
}

function chrome(d) {
  const links = [["register", "index.html", "Register"], ["sign", "sign.html", "Check"], ["wallet", "wallet.html", "Wallet"], ["directory", "directory.html", "Directory"], ["manifests", "manifests.html", "Manifests"], ["alerts", "alerts.html", "Alerts"], ["early", "early.html", "Early calls"]];
  document.getElementById("top").replaceChildren(
    h("a", { class: "brand", href: "index.html" }, h("span", { class: "brandmark" }, "L"), "lever", h("span", { class: "eyebrow", style: "margin-left:5px" }, "/ STELLAR")),
    h("button", { class: "menu-btn", type: "button", "aria-controls": "menu" }, h("span", { class: "menu-bars", "aria-hidden": "true" })),
    h("nav", { class: "nav", id: "menu", "aria-label": "Main" }, links.map(([p, href, label]) => h("a", { href, class: p === PAGE ? "active" : "", "aria-current": p === PAGE ? "page" : null }, label))),
    h("div", { class: "net" }, `STELLAR ${(d && d.index.network) || "MAINNET"}`.toUpperCase()),
  );
  openMenu(document.getElementById("top").classList.contains("open"));
  const when = d && dateOf(d.index.generated);
  document.getElementById("foot").replaceChildren(
    h("span", {}, "LEVER / AUTHORITY REGISTER"),
    h("span", {}, when ? `DATA PUBLISHED · ${when.toUpperCase()}` : ""),
    h("span", {}, "READ THE CHAIN. NOT THE CLAIM."),
  );
}

document.addEventListener("click", (e) => {
  const open = document.getElementById("top").classList.contains("open");
  if (e.target.closest(".menu-btn")) openMenu(!open);
  else if (open && !e.target.closest("#menu")) openMenu(false);
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || !document.getElementById("top").classList.contains("open")) return;
  openMenu(false);
  document.querySelector(".menu-btn").focus();
});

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
    const render = { register, contract: contractPage, sign: signPage, directory: directoryPage, wallet: walletPage, signer: signerPage, manifests: manifestsPage, alerts: alertsPage, forecast: forecastPage, early: earlyPage }[PAGE];
    main.replaceChildren(...[await render(d)].flat(Infinity).filter(Boolean));
    // the page is drawn after load, so the browser could not jump to a linked section itself
    document.getElementById(location.hash.slice(1))?.scrollIntoView();
  } catch (err) {
    main.replaceChildren(h("section", { class: "err" }, h("div", { class: "eyebrow" }, "Unresolved"), h("h1", {}, "The published data could not be read."), h("p", { class: "lead" }, String(err.message || err))));
  } finally {
    main.removeAttribute("aria-busy");
  }
})();
