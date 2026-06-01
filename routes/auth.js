const router = require('express').Router();
const bcrypt = require('bcryptjs');

router.post('/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password)
    return res.status(400).json({ error: 'Champs requis' });

  try {
    const db = req.app.locals.db;

    // 1. Récupérer l'utilisateur
    const [[user]] = await db.execute(
      'SELECT id, username, password_hash, role, credits FROM users WHERE username = ? LIMIT 1',
      [username.trim()]
    );

    if (!user) {
      // Ne pas révéler si le user existe ou pas (sécurité)
      return res.status(401).json({ error: 'Identifiants invalides' });
    }

    // 2. Vérifier le mot de passe
    const passwordOk = await bcrypt.compare(password, user.password_hash);
    if (!passwordOk) {
      return res.status(401).json({ error: 'Identifiants invalides' });
    }

    // 3. Créer la session
    req.session.user = {
      id:       user.id,
      username: user.username,
      role:     user.role,
      credits:  user.credits
    };

    // 4. Logger la connexion — dans un try séparé pour ne pas bloquer le login
    try {
      await db.execute(
        "INSERT INTO logs (action, performed_by, target) VALUES ('LOGIN', ?, 'self')",
        [user.username]
      );
    } catch (logErr) {
      // La table logs n'existe peut-être pas encore — pas bloquant
      console.warn('[auth] Impossible d\'écrire dans logs:', logErr.message);
    }

    res.json({ role: user.role });

  } catch (err) {
    // LOG de l'erreur réelle dans la console Render pour déboguer
    console.error('[auth /login] ERREUR:', err.message, err.stack);
    res.status(500).json({ error: 'Erreur serveur', detail: err.message });
  }
});

router.post('/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

router.get('/me', (req, res) => {
  if (!req.session.user)
    return res.status(401).json({ error: 'Non connecté' });
  res.json(req.session.user);
});

module.exports = router;
