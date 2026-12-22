const taskIns = (db, o, kind, due, info, ph) => db.prepare('INSERT INTO tasks (id,plan,name,phone,kind,due,done,doneAt,note,by,created,info) VALUES (?,?,?,?,?,?,0,\'\',\'\',\'\',?,?)')
  .bind(uuid(), o.id, o.name || '', tcut(ph !== undefined ? ph : (parse(o.data, {}).h || {}).phone, 30), kind, due, nowIso(), tcut(info, 300));
const closeTasks = (db, plan, kinds, note) => db.prepare(`UPDATE tasks SET done=1, doneAt=?, note=? WHERE plan=? AND done=0 AND kind IN (${kinds.map(() => '?').join(',')})`).bind(nowIso(), tcut(note, 300), plan, ...kinds);
