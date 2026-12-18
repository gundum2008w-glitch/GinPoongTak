// กินพุงแตก — Link resolver (Cloudflare Worker) v2
// แปลงลิงก์สั้นของ Google Maps (maps.app.goo.gl) → { url, name, lat, lng }
// GET https://<worker>.workers.dev/?u=https://maps.app.goo.gl/xxxx
const ALLOWED_ORIGIN = "https://gundum2008w-glitch.github.io";
const ALLOWED_HOSTS = /^(maps\.app\.goo\.gl|goo\.gl|g\.co)$/;
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const HDRS = { "User-Agent": UA, "Accept-Language": "en-CA,en;q=0.9", "Cookie": "CONSENT=YES+; SOCS=CAI" };

function coordsFrom(s) {
  let m = s.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/)
       || s.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/)
       || s.match(/[?&](?:q|ll|center|query)=(-?\d+\.\d+)(?:,|%2C)\s*(-?\d+\.\d+)/i)
       || s.match(/center=(-?\d+\.\d+)%2C(-?\d+\.\d+)/i);
  return m ? { lat: +m[1], lng: +m[2] } : null;
}

export default {
  async fetch(req) {
    const cors = { "Access-Control-Allow-Origin": ALLOWED_ORIGIN, "Content-Type": "application/json" };
    const out = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: cors });
    try {
      let start;
      try { start = new URL(new URL(req.url).searchParams.get("u") || ""); } catch { return out({ error: "bad url" }, 400); }
      if (!ALLOWED_HOSTS.test(start.hostname)) return out({ error: "host not allowed" }, 403);

      // 1) ตามลิงก์ redirect
      let cur = start.toString();
      for (let i = 0; i < 8; i++) {
        const r = await fetch(cur, { redirect: "manual", headers: HDRS });
        const loc = r.headers.get("location");
        if (!loc) break;
        cur = new URL(loc, cur).toString();
        if (coordsFrom(cur)) break;
      }
      const res = { url: cur };
      let c = coordsFrom(decodeURIComponent(cur));
      let nm = (decodeURIComponent(cur).match(/\/place\/([^/@?]+)/) || [])[1];
      if (!nm) { const q = new URL(cur).searchParams.get("q"); if (q && !/^-?\d+\.\d+,/.test(q)) nm = q; }

      // 2) ยังไม่ได้พิกัด → อ่านจากหน้า HTML (og:image staticmap center / og:title)
      if (!c || !nm) {
        const html = await (await fetch(cur, { headers: HDRS })).text();
        if (!c) c = coordsFrom(html.slice(0, 200000));
        if (!nm) {
          const t = html.match(/<meta[^>]+property="og:title"[^>]+content="([^"]+)"/i) || html.match(/<title>([^<]+)<\/title>/i);
          if (t) nm = t[1].replace(/\s*[·-]\s*Google Maps\s*$/i, "").split(" · ")[0];
        }
      }
      if (c) Object.assign(res, c);
      if (nm) res.name = nm.replace(/\+/g, " ").trim();
      return out(res);
    } catch (e) {
      return out({ error: String(e && e.message || e) }, 500);
    }
  }
};
