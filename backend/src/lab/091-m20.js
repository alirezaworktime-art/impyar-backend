/* ---- m20 (owner, 2026-11-12) «تعامل لابراتوار و پزشک»: (1) the lab can also open a case — an issue it has with the doctor's work (data.from = 'lab', starts at «منتظر پاسخ پزشک», its own list of issue kinds LF_L.labIssues); (2) a third login, user «Nazer» (role lfnazer, «ناظر»): sees every case and the report, changes nothing. Until the manager sets its password, the observer's password is the first password of user «doctor» of this section (no new secret in the code). ---- */
LF_L.labIssues = ['قالب‌گیری نامناسب', 'اسکن ناقص یا بی‌کیفیت', 'ثبت بایت نادرست', 'دستور کار ناقص یا نامشخص', 'رنگ مشخص نشده', 'تراش / فینیش‌لاین نامشخص', 'تأخیر در ارسال کار', 'سایر'];
LF_NAME.lfnazer = 'ناظر'; if (!P7_KV.includes('lfnazer')) P7_KV.push('lfnazer');
{ const _l = p7Login; p7Login = async function (db, pw) { const r = await _l.apply(this, arguments); if (r && r.role) return r;
  try { const s = String(pw || ''); if (s.startsWith('lf|nazer|')) { const K = await p7Kv(db); if (!K.lfnazer) { const alt = 'lf|doctor|' + s.slice(9); if (await p7Check(alt, LF_DEF.lfdoc, await sha('ipk|' + alt))) return { role: 'lfnazer', user: null }; } } } catch (e) { }
  return r; }; }
{ const _p = lfPw; lfPw = async function (db, req) { if (req && req.who === 'nazer') { const pw = String(req.pw || ''); if (pw.length < 4 || pw.length > 100) return { ok: false, error: 'رمز حداقل ۴ حرف باشد.' };
    await kvSet(db, 'pw:lfnazer', await p7Hash('lf|nazer|' + pw)).run(); PW_CACHE.clear(); return { ok: true }; } return _p.apply(this, arguments); }; }
{ const _lf = lf; lf = async function (db, req, role) { const op = String((req && req.op) || 'list');
  if (role === 'lfnazer' && op !== 'list' && op !== 'img') return { ok: false, error: 'ناظر این بخش را فقط می‌بیند.' };
  if (op === 'new' && role === 'lflab') { await lfInit(db); const now = nowIso();
    const clinic = lfS(req.clinic, 60), patient = lfS(req.patient, 120), part = lfS(req.part, 60), issue = lfS(req.issue, 60), desc = lfS(req.desc, 4000);
    const teeth = [...new Set((Array.isArray(req.teeth) ? req.teeth : []).map(Number).filter(n => LF_TEETH.has(n)))].sort((a, b) => a - b);
    if (!LF_L.clinics.includes(clinic)) return { ok: false, error: 'کلینیک را انتخاب کنید.' };
    if (!patient) return { ok: false, error: 'نام بیمار را بنویسید.' };
    if (!LF_L.parts.includes(part)) return { ok: false, error: 'نوع کار را انتخاب کنید.' };
    if (!LF_L.labIssues.includes(issue)) return { ok: false, error: 'نوع ایراد را انتخاب کنید.' };
    if (!teeth.length) return { ok: false, error: 'دست‌کم یک دندان را انتخاب کنید.' };
    if (!desc) return { ok: false, error: 'توضیح ایراد را بنویسید.' };
    const im = lfImgs(req.images); if (im.error) return { ok: false, error: im.error };
    const id = uuid(), images = await lfStore(db, id, im.list, now), P = req.pt && typeof req.pt === 'object' ? req.pt : {};
    const d = { from: 'lab', clinic, patient, part, issue, teeth, pt: Object.fromEntries(teeth.map(t => [t, P[t] === 'p' || P[String(t)] === 'p' ? 'p' : 'a'])), desc, pri: req.pri === 'urgent' ? 'urgent' : 'normal', doctor: LF_NAME.lfdoc, images, labSince: '', closedAt: '', outcome: '', verdict: '', verdictAt: '', cause: '',
      shipped: null, received: null, seen: { lflab: now }, thread: [{ role: 'lflab', by: LF_NAME.lflab, act: 'ثبت ایراد از طرف لابراتوار و ارسال به پزشک', text: desc, images, at: now }] };
    for (let i = 0; i < 5; i++) { const n = await db.prepare('SELECT COALESCE(MAX(no), 0) + 1 AS n FROM lf_case').first();
      try { await db.prepare('INSERT INTO lf_case (id, no, st, at, upd, data) VALUES (?,?,?,?,?,?)').bind(id, n.n, 'doc', now, now, JSON.stringify(d)).run(); return { ok: true, id, no: n.n }; }
      catch (e) { if (!/UNIQUE/i.test(String(e && e.message)) || i === 4) throw e; } } }
  return _lf.apply(this, arguments); }; }

