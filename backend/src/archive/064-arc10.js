/* ---- arc10: paper files — notes for the uncover doctor / prosthesis doctor / lab (kept in data.arc.msgs, lab notes go out with the lab order); pontic + uncover doctor is always «پزشک کلینیک» ---- */
const A10K = ['surg', 'unc', 'pros', 'lab']; /* msg2 */
let a10Msgs = v => (Array.isArray(v) ? v : []).slice(0, 20).map(m => m && typeof m === 'object' ? { t: tcut(String(m.t || '').trim(), 1000), to: [...new Set((Array.isArray(m.to) ? m.to : []).map(String).filter(k => A10K.includes(k)))] } : null).filter(m => m && m.t && m.to.length);
const a10LabMsg = p => { try { return a10Msgs(((parse(p.data, {}) || {}).arc || {}).msgs).filter(m => m.to.includes('lab')).map(m => m.t); } catch (e) { return []; } };
