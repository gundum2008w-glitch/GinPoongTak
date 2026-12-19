// กินพุงแตก — Link resolver (Cloudflare Worker) v7
// แปลงลิงก์สั้นของ Google Maps (maps.app.goo.gl) → { url, name, address, lat, lng }
// GET https://<worker>.workers.dev/?u=https://maps.app.goo.gl/xxxx   (เพิ่ม &debug=1 เพื่อดูรายละเอียด)
const ALLOWED_ORIGIN = "https://gundum2008w-glitch.github.io";
const ALLOWED_HOSTS = /^(maps\.app\.goo\.gl|goo\.gl|g\.co)$/;
// สำคัญ: ถ้าส่ง User-Agent แบบเบราว์เซอร์ Google จะตอบเป็นหน้า HTML (200) แทน redirect
// ส่งแบบ client ธรรมดา → ได้ 302 ไปยัง google.com/maps/place/ชื่อร้าน/@lat,lng...!3d…!4d…
const HOP_HDRS = { "User-Agent": "curl/8.4.0", "Accept": "*/*" };
const HDRS = {
  "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-CA,en;q=0.9",
  "Cookie": "CONSENT=YES+; SOCS=CAI"
};

function coordsFrom(s) {
  const m = s.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/)
         || s.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/)
         || s.match(/[?&](?:q|ll|center|query)=(-?\d+\.\d+)(?:,|%2C)\s*(-?\d+\.\d+)/i)
         || s.match(/center=(-?\d+\.\d+)%2C(-?\d+\.\d+)/i);
  if (m) return { lat: +m[1], lng: +m[2] };
  const n = s.match(/\[null,null,(-?\d{1,2}\.\d{4,}),(-?\d{1,3}\.\d{4,})\]/);
  if (n) return { lat: +n[1], lng: +n[2] };
  const a = s.match(/APP_INITIALIZATION_STATE=\[\[\[[\d.]+,(-?\d+\.\d+),(-?\d+\.\d+)\]/);
  return a ? { lat: +a[2], lng: +a[1] } : null;
}
function nameFrom(url, html) {
  const u = safeDecode(url);
  let m = u.match(/\/place\/([^/@?]+)/);
  if (m) return m[1].replace(/\+/g, " ");
  try { const q = new URL(url).searchParams.get("q"); if (goodName(q)) return q; } catch {}
  if (html) {
    m = html.match(/<meta[^>]+(?:property|itemprop)="(?:og:title|name)"[^>]+content="([^"]+)"/i)
     || html.match(/<meta[^>]+content="([^"]+)"[^>]+(?:property|itemprop)="(?:og:title|name)"/i)
     || html.match(/<title>([^<]+)<\/title>/i);
    if (m && !/^Google Maps$/i.test(m[1].trim())) return m[1].replace(/\s*[·-]\s*Google Maps\s*$/i, "").split(" · ")[0];
  }
  return null;
}
// ตัดค่าที่เป็นรหัส/โทเคนของ Google ทิ้ง (เช่น EgSsRlD0GIWal9k...) และพิกัดล้วน
const goodName = q => !!q && !/^-?\d+\.\d+,/.test(q) && !/^[A-Za-z0-9_-]{16,}$/.test(q.trim()) && q.length < 120;
// ?q=ชื่อร้าน, ที่อยู่… → { name, address }
function qInfo(url) {
  try {
    const q = new URL(url).searchParams.get("q");
    if (!goodName(q)) return null;
    const parts = q.split(/,\s*/);
    return { name: parts[0].trim(), address: parts.slice(1).join(", ").trim() || null };
  } catch { return null; }
}
const isSorry = u => /\/sorry\//.test(u);
const safeDecode = s => { try { return decodeURIComponent(s); } catch { return s; } };
const unesc = s => s
  .replace(/\\x([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
  .replace(/\\u([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d))
  .replace(/&amp;/g, "&").replace(/\\\//g, "/");

export default {
  async fetch(req) {
    const params = new URL(req.url).searchParams, debug = params.get("debug") === "1";
    const cors = { "Access-Control-Allow-Origin": ALLOWED_ORIGIN, "Content-Type": "application/json; charset=utf-8" };
    const dbg = { hops: [] };
    const out = (o, status = 200) => new Response(JSON.stringify(debug ? { ...o, debug: dbg } : o), { status, headers: cors });
    try {
      let start;
      try { start = new URL(params.get("u") || ""); } catch { return out({ error: "bad url" }, 400); }
      if (!ALLOWED_HOSTS.test(start.hostname)) return out({ error: "host not allowed" }, 403);

      // 1) ตาม redirect ทีละขั้น
      let cur = start.toString();
      for (let i = 0; i < 8; i++) {
        const r = await fetch(cur, { redirect: "manual", headers: HOP_HDRS });
        const loc = r.headers.get("location");
        dbg.hops.push({ url: cur, status: r.status, location: loc });
        if (!loc || isSorry(loc)) break;          // อย่าไปหน้า google.com/sorry (หน้ากันบอท)
        cur = new URL(loc, cur).toString();
        if (coordsFrom(safeDecode(cur)) || qInfo(cur)) break;   // ได้พิกัด หรือได้ชื่อ+ที่อยู่แล้ว พอ
      }
      const qi = qInfo(cur);
      let c = coordsFrom(safeDecode(cur)), nm = qi ? qi.name : nameFrom(cur), addr = qi ? qi.address : null;

      // 2) ยังไม่ครบ → ให้ fetch ตาม redirect เอง แล้วอ่าน URL ปลายทาง + HTML
      if (!nm || (!c && !addr)) {
        const target = /goo\.gl/.test(new URL(cur).hostname) ? start.toString() : cur;
        const r = await fetch(target, { redirect: "follow", headers: HDRS });
        let html = unesc(await r.text());
        dbg.follow = { status: r.status, url: r.url, len: html.length, head: html.slice(0, 400) };
        if (r.url && !/goo\.gl/.test(new URL(r.url).hostname)) cur = r.url;
        // หน้าแบบ JS/meta redirect → หา URL google.com/maps ในหน้าแล้วเปิดต่อ
        if (debug) {
          dbg.version = 7;
          dbg.title = (html.match(/<title>([^<]*)<\/title>/i) || [])[1];
          dbg.snips = [];
          const re = /maps\/place|!3d|google\.[a-z.]+\/maps|location\.|http-equiv|window\.open|href="https/gi; let mm;
          while ((mm = re.exec(html)) && dbg.snips.length < 8) dbg.snips.push(html.slice(Math.max(0, mm.index - 60), mm.index + 160));
        }
        let inner = html.match(/https?:\/\/(?:www\.|maps\.)?google\.[a-z.]+\/maps[^"'\s<>\\]+/);
        if (!inner) { const rel = html.match(/\/maps\/place\/[^"'\s<>\\]+/); if (rel) inner = ["https://www.google.com" + rel[0]]; }
        if (inner) {
          dbg.inner = inner[0];
          if (!c) c = coordsFrom(safeDecode(inner[0]));
          if (!nm) nm = nameFrom(inner[0]);
          if ((!c || !nm) && !coordsFrom(safeDecode(inner[0]))) {
            const r2 = await fetch(inner[0], { headers: HDRS });
            const h2 = unesc(await r2.text());
            dbg.inner_fetch = { status: r2.status, len: h2.length };
            html += h2;
          }
          if (/\/maps/.test(inner[0]) && /goo\.gl/.test(cur)) cur = inner[0];
        }
        if (!c) c = coordsFrom(safeDecode(cur)) || coordsFrom(html.slice(0, 400000));
        if (!nm) nm = nameFrom(cur, html);
      }
      if (isSorry(cur)) cur = start.toString();
      const res = { url: cur };
      if (c) Object.assign(res, c);
      if (nm && goodName(nm) && !/^https?:/.test(nm)) res.name = nm.trim();
      if (addr) res.address = addr;
      return out(res);
    } catch (e) {
      return out({ error: String((e && e.message) || e) }, 500);
    }
  }
};
