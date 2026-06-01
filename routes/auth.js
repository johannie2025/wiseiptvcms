const router  = require('express').Router();
const bcrypt  = require('bcryptjs');

router.post('/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'Champs requis' });
  try {
    const db = req.app.locals.db;
    const [[user]] = await db.execute(
      'SELECT id,username,password_hash,role,credits FROM users WHERE username=? LIMIT 1',
      [username]
    );
    if (!user || !(await bcrypt.compare(password, user.password_hash)))
      return res.status(401).json({ error: 'Identifiants invalides' });
    req.session.user = { id: user.id, username: user.username, role: user.role, credits: user.credits };
    await db.execute("INSERT INTO logs(action,performed_by,target) VALUES('LOGIN',?,'self')", [username]);
    res.json({ role: user.role });
  } catch { res.status(500).json({ error: 'Erreur serveur' }); }
});

router.post('/logout', (req, res) => req.session.destroy(() => res.json({ ok: true })));
router.get('/me', (req, res) => {
  if (!req.session.user) return res.status(401).json({ error: 'Non connecté' });
  res.json(req.session.user);
});

module.exports = router;
