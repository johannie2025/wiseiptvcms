const router = require('express').Router();

// POST /api/check-device  — utilisé par l'APK Android
router.post('/check-device', async (req, res) => {
  const { device_key } = req.body;
  if (!device_key || typeof device_key !== 'string' || device_key.length > 64)
    return res.status(400).json({ status: 'ERROR', message: 'device_key invalide' });

  try {
    const db = req.app.locals.db;
    const [[device]] = await db.execute(
      `SELECT id, login_iptv, password_iptv, status, expires_at
       FROM devices WHERE device_key=? LIMIT 1`,
      [device_key.trim()]
    );

    if (!device)
      return res.status(404).json({ status: 'NOT_FOUND', message: 'Device non enregistré' });

    // Auto-expire
    if (device.status === 'ACTIVE' && new Date(device.expires_at) < new Date()) {
      await db.execute("UPDATE devices SET status='EXPIRED' WHERE id=?", [device.id]);
      device.status = 'EXPIRED';
    }

    if (device.status !== 'ACTIVE')
      return res.status(403).json({ status: device.status, message: `Accès ${device.status.toLowerCase()}` });

    // Récupérer les DNS triés par priorité
    const [dnsRows] = await db.execute(
      `SELECT s.url, s.epg_url, dd.priority
       FROM device_dns dd JOIN dns_servers s ON s.id=dd.dns_id
       WHERE dd.device_id=? ORDER BY dd.priority ASC`,
      [device.id]
    );

    const dns_list = dnsRows.map(r => ({ url: r.url, epg_url: r.epg_url, priority: r.priority }));

    res.json({
      status:      'ACTIVE',
      login:       device.login_iptv,
      password:    device.password_iptv,
      expires_at:  device.expires_at,
      dns_servers: dns_list,       // [{url, epg_url, priority}]  — principal en [0]
      dns:         dns_list[0]?.url || ''  // compat rétro
    });
  } catch {
    res.status(500).json({ status: 'ERROR', message: 'Erreur serveur' });
  }
});

module.exports = router;
