// https://leverwatch.pages.dev: the same site for networks that cannot reach GitHub Pages.
// Every request is answered from the published site, so this address is never a separate copy.
const ORIGIN = "https://leverwatch.github.io/lever-web";

export default {
  async fetch(request) {
    if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405, headers: { allow: "GET, HEAD" } });
    const url = new URL(request.url);
    // links that carry the original path work here too
    const path = url.pathname.replace(/^\/lever-web(?=\/|$)/, "") || "/";
    // a data version never changes once published; everything else is checked every minute
    const fixed = /^\/data\/\d{8}T\d{6}Z\//.test(path);
    let page;
    try {
      page = await fetch(ORIGIN + path + url.search, { method: request.method, redirect: "follow", cf: { cacheEverything: true, cacheTtlByStatus: { "200-299": fixed ? 86400 : 60, "400-599": 0 } } });
    } catch {
      return new Response("The published site could not be reached. Try again in a minute.", { status: 502, headers: { "content-type": "text/plain; charset=utf-8" } });
    }
    const headers = new Headers();
    for (const h of ["content-type", "last-modified", "etag"]) if (page.headers.has(h)) headers.set(h, page.headers.get(h));
    headers.set("cache-control", page.ok ? `public, max-age=${fixed ? 86400 : 60}` : "no-store");
    headers.set("access-control-allow-origin", "*"); // wallets may import assets/guard.js
    headers.set("x-content-type-options", "nosniff");
    headers.set("referrer-policy", "no-referrer");
    headers.set("link", `<${ORIGIN}${path}>; rel="canonical"`);
    return new Response(page.body, { status: page.status, headers });
  },
};
