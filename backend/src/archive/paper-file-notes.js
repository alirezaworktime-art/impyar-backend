/* ---- arc10: paper files — notes for the uncover doctor / prosthesis doctor / lab (kept in data.arc.msgs, lab notes go out with the lab order); pontic + uncover doctor is always «پزشک کلینیک» ---- */
const A10K = ['surg', 'unc', 'pros', 'lab']; /* msg2 */
/* nt2: notes also keep day + writer (by) typed by hand; recipients from NT2_K */
let cleanPaperFileMessages = v => (Array.isArray(v) ? v : []).slice(0, 20).map(m => m && typeof m === 'object' ? { t: tcut(String(m.t || '').trim(), 1000), to: [...new Set((Array.isArray(m.to) ? m.to : []).map(String).filter(k => NT2_K.includes(k)))], day: isDay(m.day) ? m.day : '', by: tcut(String(m.by || '').trim(), 60) } : null).filter(m => m && m.t && m.to.length);
const getPaperFileLabMessages = p => { try { return cleanPaperFileMessages(((parse(p.data, {}) || {}).arc || {}).msgs).filter(m => m.to.includes('lab')).map(m => m.t); } catch (e) { return []; } };
