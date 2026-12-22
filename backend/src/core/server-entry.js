export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (request.method === 'GET' || request.method === 'HEAD') {
      const path = new URL(request.url).pathname.replace(/\/+$/, '') || '/';
      const f = typeof ASSETS !== 'undefined' && Object.prototype.hasOwnProperty.call(ASSETS, path) && ASSETS[path];
      if (f) {
        /* perf2: ETag */ if (!f.e) { let h = 0x811c9dc5; for (let i = 0; i < f.d.length; i++) { h ^= f.d.charCodeAt(i); h = Math.imul(h, 0x01000193); } f.e = '"' + (h >>> 0).toString(36) + f.d.length.toString(36) + '"'; }
        if ((request.headers.get('If-None-Match') || '').split(/\s*,\s*/).map(x => x.replace(/^W\//, '')).includes(f.e)) return new Response(null, { status: 304, headers: { ETag: f.e, 'Cache-Control': f.t.startsWith('image') ? 'public, max-age=86400' : 'no-cache' } });
        const zf = f.z ? f : (path === '/index.html' && ASSETS['/'].z && ASSETS['/'].d === f.d ? ASSETS['/'] : null), br = !!zf && /(^|[\s,])br\b/.test(request.headers.get('Accept-Encoding') || ''); /* dm7 */
        const body = br ? (zf.zu || (zf.zu = Uint8Array.from(atob(zf.z), c => c.charCodeAt(0)))) : f.b ? (f.u || (f.u = Uint8Array.from(atob(f.d), c => c.charCodeAt(0)))) : f.d;
        return new Response(request.method === 'HEAD' ? null : body, { headers: { ...(zf ? { Vary: 'Accept-Encoding' } : {}), ...(br ? { 'Content-Encoding': 'br' } : {}), ETag: f.e, 'Content-Type': f.t, 'Cache-Control': f.t.startsWith('image') ? 'public, max-age=86400' : f.t.startsWith('font') ? 'public, max-age=2592000' : 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Content-Security-Policy': `frame-ancestors 'none'`, 'Strict-Transport-Security': 'max-age=31536000', 'Permissions-Policy': 'geolocation=(), microphone=(self), payment=(), usb=(), camera=(self)' } });
      }
      if (path === '/health') return json({ ok: true, service: 'implant-plan', t: Date.now() });
      return new Response('Not found', { status: 404 });
    }
    if (request.method !== 'POST') return json({ ok: true, service: 'implant-plan', t: Date.now() });
    let req;
    try { const txt = await request.text(); if (txt.length > 2e6 && !(IMPORT_KEY && txt.includes('"action":"import"'))) return json({ ok: false, error: 'درخواست بیش از حد بزرگ است.' }); req = JSON.parse(txt); if (req && typeof req === 'object') for (const k of Object.keys(req)) if (k.charCodeAt(0) === 95) delete req[k]; /* sec1: fields starting with _ are server-internal (_role, _user, _fx4ok, _m42dEdit, _auto, ...); never accepted from the browser */ } catch (e) { return json({ ok: false, error: 'درخواست نامعتبر' }); }
    try { req._ip = request.headers.get('CF-Connecting-IP') || ''; const b5 = await readStateBeforeAction(req, env).catch(() => null); const out = await updatePaperFileAfterAction(await tidyAfterAction(await handle(req, env), req, env, b5), req, env); /* arc6 */ resetPlanListCacheOnWrite(req); try { await auditLog(env.DB, req, out); } catch (e) { console.error('audit', e && e.message); } try { const ev = await logPatientEvent(env.DB, req, out); if (ev && out && typeof out === 'object') out.ev = ev; } catch (e) { console.error('events', e && e.message); } if (out && typeof out === 'object') delete out._undo; return json(out); }
    catch (err) { const eid = Math.random().toString(36).slice(2, 8); console.error('server error', eid, req && req.action, err && err.stack || err); return json({ ok: false, error: 'خطای سرور؛ چند لحظه بعد دوباره امتحان کنید. (کد ' + eid + ')' }); }
  }
};
