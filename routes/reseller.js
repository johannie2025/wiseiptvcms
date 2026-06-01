const router = require('express').Router();

router.use((req, res, next) => {
  if (!req.session.user) return res.status(401).json({ error: 'Non connecté' });
  next();
});

const log = (db, action, by, target) =>
  db.execute('INSERT INTO logs(action,performed_by,target) VALUES(?,?,?)', [action, by, target]).catch(() => {});

const COST = { TRIAL: 0, '90D': 1, '180D': 2, '365D': 3 };
const DAYS = { TRIAL: null, '90D': 90, '180D': 180, '365D': 365 };

// ── Mon profil / crédits ───────────────────────────────────────────
router.get('/me', async (req, res) => {
  const [[u]] = await req.app.locals.db.execute(
    'SELECT credits FROM users WHERE id=?', [req.session.user.id]
  );
  req.session.user.credits = u.credits;
  res.json({ credits: u.credits });
});

// ── Mes devices ────────────────────────────────────────────────────
router.get('/devices', async (req, res) => {
  const db = req.app.locals.db;
  const uid = req.session.user.id;
  const [rows] = await db.execute(
    `SELECT id,device_key,label,login_iptv,license_type,status,expires_at,created_at
     FROM devices WHERE created_by=? ORDER BY created_at DESC`,
    [uid]
  );
  const ids = rows.map(r => r.id);
  let dnsMap = {};
  if (ids.length) {
    const [dnsRows] = await db.execute(
      `SELECT dd.device_id, s.id AS dns_id, s.name, s.url, s.epg_url, dd.priority
       FROM device_dns dd JOIN dns_servers s ON s.id=dd.dns_id
       WHERE dd.device_id IN (${ids.map(() => '?').join(',')})
       ORDER BY dd.device_id, dd.priority`, ids
    );
    for (const r of dnsRows) {
      if (!dnsMap[r.device_id]) dnsMap[r.device_id] = [];
      dnsMap[r.device_id].push({ dns_id: r.dns_id, name: r.name, url: r.url, epg_url: r.epg_url, priority: r.priority });
    }
  }
  rows.forEach(r => r.dns_servers = dnsMap[r.id] || []);
  res.json(rows);
});

// ── Créer / Activer un device ──────────────────────────────────────
router.post('/devices', async (req, res) => {
  const { device_key, label, login_iptv, password_iptv, license_type, dns_ids, trial_days } = req.body;
  if (!device_key || !login_iptv || !password_iptv || !license_type)
    return res.status(400).json({ error: 'Champs requis' });
  if (!COST.hasOwnProperty(license_type))
    return res.status(400).json({ error: 'Type de licence invalide' });
  if (!dns_ids || !dns_ids.length)
    return res.status(400).json({ error: 'Sélectionner au moins 1 DNS' });

  const db  = req.app.locals.db;
  const uid = req.session.user.id;
  const cost = COST[license_type];

  // Calcul expiration
  let expiresAt;
  if (license_type === 'TRIAL') {
    const days = Math.min(Math.max(parseInt(trial_days || 7), 1), 7);
    expiresAt = new Date(Date.now() + days * 86400000);
  } else {
    expiresAt = new Date(Date.now() + DAYS[license_type] * 86400000);
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    // Vérifier et déduire crédits
    if (cost > 0) {
      const [[u]] = await conn.execute('SELECT credits FROM users WHERE id=? FOR UPDATE', [uid]);
      if (u.credits < cost) {
        await conn.rollback(); conn.release();
        return res.status(402).json({ error: `Crédits insuffisants (besoin: ${cost}, dispo: ${u.credits})` });
      }
      await conn.execute('UPDATE users SET credits = credits - ? WHERE id=?', [cost, uid]);
      req.session.user.credits -= cost;
    }

    const [ins] = await conn.execute(
      'INSERT INTO devices(device_key,label,login_iptv,password_iptv,license_type,status,expires_at,created_by) VALUES(?,?,?,?,?,?,?,?)',
      [device_key.trim(), label||'', login_iptv, password_iptv, license_type, 'ACTIVE', expiresAt, uid]
    );
    const deviceId = ins.insertId;

    // Insérer les DNS sélectionnés avec priorité
    for (let i = 0; i < dns_ids.length; i++) {
      await conn.execute('INSERT INTO device_dns(device_id,dns_id,priority) VALUES(?,?,?)', [deviceId, dns_ids[i], i]);
    }

    await conn.execute("INSERT INTO logs(action,performed_by,target) VALUES('ACTIVATE_DEVICE',?,?)",
      [req.session.user.username, device_key]);
    await conn.commit(); conn.release();
    res.json({ id: deviceId, expires_at: expiresAt });
  } catch (e) {
    await conn.rollback(); conn.release();
    if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Device key déjà enregistré' });
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// ── Activer / Désactiver un device ────────────────────────────────
router.patch('/devices/:id/status', async (req, res) => {
  const { status } = req.body;
  if (!['ACTIVE','DISABLED'].includes(status)) return res.status(400).json({ error: 'Statut invalide' });
  const db = req.app.locals.db;
  await db.execute(
    'UPDATE devices SET status=? WHERE id=? AND created_by=?',
    [status, req.params.id, req.session.user.id]
  );
  await log(db, `DEVICE_${status}`, req.session.user.username, req.params.id);
  res.json({ ok: true });
});

// ── Prolonger un device (coûte des crédits) ───────────────────────
router.post('/devices/:id/extend', async (req, res) => {
  const { license_type } = req.body;
  if (!DAYS[license_type] || license_type === 'TRIAL')
    return res.status(400).json({ error: 'Type invalide pour prolongation' });
  const db = req.app.locals.db;
  const cost = COST[license_type];
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[u]] = await conn.execute('SELECT credits FROM users WHERE id=? FOR UPDATE', [req.session.user.id]);
    if (u.credits < cost) {
      await conn.rollback(); conn.release();
      return res.status(402).json({ error: `Crédits insuffisants (besoin: ${cost})` });
    }
    await conn.execute('UPDATE users SET credits = credits - ? WHERE id=?', [cost, req.session.user.id]);
    req.session.user.credits -= cost;
    // Prolonge depuis la date d'expiration actuelle ou maintenant si déjà expiré
    await conn.execute(
      `UPDATE devices SET status='ACTIVE',
        expires_at = DATE_ADD(GREATEST(expires_at, NOW()), INTERVAL ? DAY)
       WHERE id=? AND created_by=?`,
      [DAYS[license_type], req.params.id, req.session.user.id]
    );
    await conn.execute("INSERT INTO logs(action,performed_by,target) VALUES('EXTEND_DEVICE',?,?)",
      [req.session.user.username, req.params.id]);
    await conn.commit(); conn.release();
    res.json({ ok: true });
  } catch { await conn.rollback(); conn.release(); res.status(500).json({ error: 'Erreur' }); }
});

// ── Mettre à jour les DNS d'un device ─────────────────────────────
router.put('/devices/:id/dns', async (req, res) => {
  const { dns_ids } = req.body;
  if (!dns_ids || !dns_ids.length) return res.status(400).json({ error: 'dns_ids requis' });
  const db = req.app.locals.db;
  const [[dev]] = await db.execute(
    'SELECT id FROM devices WHERE id=? AND created_by=?', [req.params.id, req.session.user.id]
  );
  if (!dev) return res.status(404).json({ error: 'Device non trouvé' });
  const conn = await db.getConnection();
  await conn.beginTransaction();
  await conn.execute('DELETE FROM device_dns WHERE device_id=?', [req.params.id]);
  for (let i = 0; i < dns_ids.length; i++)
    await conn.execute('INSERT INTO device_dns(device_id,dns_id,priority) VALUES(?,?,?)', [req.params.id, dns_ids[i], i]);
  await conn.commit(); conn.release();
  res.json({ ok: true });
});

// ── Supprimer un device ───────────────────────────────────────────
router.delete('/devices/:id', async (req, res) => {
  const db = req.app.locals.db;
  await db.execute('DELETE FROM devices WHERE id=? AND created_by=?', [req.params.id, req.session.user.id]);
  await log(db, 'DELETE_DEVICE', req.session.user.username, req.params.id);
  res.json({ ok: true });
});

// ── Catalogue DNS disponibles ──────────────────────────────────────
router.get('/dns', async (req, res) => {
  const [rows] = await req.app.locals.db.execute(
    'SELECT id,name,url,epg_url FROM dns_servers WHERE is_active=1 ORDER BY name'
  );
  res.json(rows);
});

module.exports = router;
