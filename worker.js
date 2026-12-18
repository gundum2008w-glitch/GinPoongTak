// กินพุงแตก — Link resolver (Cloudflare Worker)
// แปลงลิงก์สั้นของ Google Maps (maps.app.goo.gl) เป็นลิงก์เต็มที่มีชื่อร้าน + พิกัด
// ใช้: GET https://<worker>.workers.dev/?u=https://maps.app.goo.gl/xxxx  →  {"url":"https://www.google.com/maps/place/..."}
const ALLOWED_ORIGIN = "https://gundum2008w-glitch.github.io";
const ALLOWED_HOSTS = /^(maps\.app\.goo\.gl|goo\.gl|g\.co)$/;

export default {
  async fetch(req) {
    const cors = { "Access-Control-Allow-Origin": ALLOWED_ORIGIN, "Content-Type": "application/json" };
    let start;
    try { start = new URL(new URL(req.url).searchParams.get("u") || ""); }
    catch { return new Response('{"error":"bad url"}', { status: 400, headers: cors }); }
    if (!ALLOWED_HOSTS.test(start.hostname)) return new Response('{"error":"host not allowed"}', { status: 403, headers: cors });

    let cur = start.toString();
    for (let i = 0; i < 6; i++) {
      const r = await fetch(cur, { redirect: "manual", headers: { "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)" } });
      const loc = r.headers.get("location");
      if (!loc) break;
      cur = new URL(loc, cur).toString();
      if (/!3d-?\d|@-?\d+\.\d+,-?\d+\.\d+/.test(cur)) break; // ได้พิกัดแล้ว
    }
    return new Response(JSON.stringify({ url: cur }), { headers: cors });
  }
};
