const router = require('express').Router();
const bcrypt = require('bcryptjs');

// Middleware admin
router.use((req, res, next) => {
  if (!req.session.user || req.session.user.role !== 'ADMIN')
    return res.status(403).json({ error: 'Accès refusé' });
  next();
});

const log = (db, action, by, target) =>
  db.execute('INSERT INTO logs(action,performed_by,target) VALUES(?,?,?)', [action, by, target]).catch(() => {});

// ── Stats globales ─────────────────────────────────────────────────
router.get('/stats', async (req, res) => {
  const db = req.app.locals.db;
  const [[{ resellers }]] = await db.execute("SELECT COUNT(*) AS resellers FROM users WHERE role='RESELLER'");
  const [[{ total }]]     = await db.execute("SELECT COUNT(*) AS total FROM devices");
  const [[{ active }]]    = await db.execute("SELECT COUNT(*) AS active FROM devices WHERE status='ACTIVE'");
  const [[{ expired }]]   = await db.execute("SELECT COUNT(*) AS expired FROM devices WHERE status='EXPIRED'");
  res.json({ resellers, total, active, expired });
});

// ── Revendeurs ─────────────────────────────────────────────────────
router.get('/resellers', async (req, res) => {
  const db = req.app.locals.db;
  const [rows] = await db.execute(
    "SELECT id,username,email,credits,created_at FROM users WHERE role='RESELLER' ORDER BY created_at DESC"
  );
  res.json(rows);
});

router.post('/resellers', async (req, res) => {
  const { username, email, password, credits = 0 } = req.body;
  if (!username || !email || !password) return res.status(400).json({ error: 'Champs requis' });
  const db = req.app.locals.db;
  const hash = await bcrypt.hash(password, 10);
  try {
    const [r] = await db.execute(
      'INSERT INTO users(username,email,password_hash,role,credits,created_by) VALUES(?,?,?,?,?,?)',
      [username, email, hash, 'RESELLER', credits, req.session.user.id]
    );
    await log(db, 'CREATE_RESELLER', req.session.user.username, username);
    res.json({ id: r.insertId });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Username ou email déjà pris' });
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

router.put('/resellers/:id', async (req, res) => {
  const { username, email, password, credits } = req.body;
  const db = req.app.locals.db;
  const fields = [], vals = [];
  if (username) { fields.push('username=?'); vals.push(username); }
  if (email)    { fields.push('email=?');    vals.push(email); }
  if (credits !== undefined) { fields.push('credits=?'); vals.push(credits); }
  if (password) { fields.push('password_hash=?'); vals.push(await bcrypt.hash(password, 10)); }
  if (!fields.length) return res.status(400).json({ error: 'Rien à modifier' });
  vals.push(req.params.id);
  await db.execute(`UPDATE users SET ${fields.join(',')} WHERE id=? AND role='RESELLER'`, vals);
  await log(db, 'EDIT_RESELLER', req.session.user.username, req.params.id);
  res.json({ ok: true });
});

router.post('/resellers/:id/credits', async (req, res) => {
  const { delta } = req.body; // +N ou -N
  if (!delta || isNaN(delta)) return res.status(400).json({ error: 'delta requis' });
  const db = req.app.locals.db;
  await db.execute(
    'UPDATE users SET credits = GREATEST(0, credits + ?) WHERE id=? AND role=?',
    [parseInt(delta), req.params.id, 'RESELLER']
  );
  await log(db, `CREDITS_${delta > 0 ? 'ADD' : 'SUB'}`, req.session.user.username, req.params.id);
  res.json({ ok: true });
});

router.delete('/resellers/:id', async (req, res) => {
  const db = req.app.locals.db;
  await db.execute("DELETE FROM users WHERE id=? AND role='RESELLER'", [req.params.id]);
  await log(db, 'DELETE_RESELLER', req.session.user.username, req.params.id);
  res.json({ ok: true });
});

// ── Tous les devices ───────────────────────────────────────────────
router.get('/devices', async (req, res) => {
  const db = req.app.locals.db;
  const [rows] = await db.execute(`
    SELECT d.id, d.device_key, d.label, d.login_iptv, d.license_type,
           d.status, d.expires_at, d.created_at, u.username AS owner
    FROM devices d
    JOIN users u ON u.id = d.created_by
    ORDER BY d.created_at DESC LIMIT 500`
  );
  // Attacher les DNS de chaque device
  const ids = rows.map(r => r.id);
  let dnsMap = {};
  if (ids.length) {
    const [dnsRows] = await db.execute(`
      SELECT dd.device_id, s.name, s.url, s.epg_url, dd.priority
      FROM device_dns dd JOIN dns_servers s ON s.id=dd.dns_id
      WHERE dd.device_id IN (${ids.map(() => '?').join(',')})
      ORDER BY dd.device_id, dd.priority`, ids);
    for (const r of dnsRows) {
      if (!dnsMap[r.device_id]) dnsMap[r.device_id] = [];
      dnsMap[r.device_id].push({ name: r.name, url: r.url, epg_url: r.epg_url, priority: r.priority });
    }
  }
  rows.forEach(r => r.dns_servers = dnsMap[r.id] || []);
  res.json(rows);
});

// ── Catalogue DNS servers ──────────────────────────────────────────
router.get('/dns', async (req, res) => {
  const [rows] = await req.app.locals.db.execute(
    'SELECT id,name,url,epg_url,is_active FROM dns_servers ORDER BY name'
  );
  res.json(rows);
});

router.post('/dns', async (req, res) => {
  const { name, url, epg_url } = req.body;
  if (!name || !url) return res.status(400).json({ error: 'name et url requis' });
  const db = req.app.locals.db;
  const [r] = await db.execute(
    'INSERT INTO dns_servers(name,url,epg_url) VALUES(?,?,?)', [name, url, epg_url || null]
  );
  await log(db, 'CREATE_DNS', req.session.user.username, name);
  res.json({ id: r.insertId });
});

router.put('/dns/:id', async (req, res) => {
  const { name, url, epg_url, is_active } = req.body;
  const db = req.app.locals.db;
  await db.execute(
    'UPDATE dns_servers SET name=COALESCE(?,name), url=COALESCE(?,url), epg_url=COALESCE(?,epg_url), is_active=COALESCE(?,is_active) WHERE id=?',
    [name||null, url||null, epg_url||null, is_active!==undefined?is_active:null, req.params.id]
  );
  res.json({ ok: true });
});

router.delete('/dns/:id', async (req, res) => {
  await req.app.locals.db.execute('DELETE FROM dns_servers WHERE id=?', [req.params.id]);
  res.json({ ok: true });
});

// ── Logs ───────────────────────────────────────────────────────────
router.get('/logs', async (req, res) => {
  const [rows] = await req.app.locals.db.execute(
    'SELECT * FROM logs ORDER BY timestamp DESC LIMIT 200'
  );
  res.json(rows);
});

module.exports = router;
