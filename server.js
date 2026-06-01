require('dotenv').config();
const express = require('express');
const session = require('express-session');
const mysql   = require('mysql2/promise');
const path    = require('path');

const app = express();

// ── DB Pool ───────────────────────────────────────────────────────
// CORRECTION : ssl requis pour Render → MySQL externe (flexone.cloud)
// Sans ssl: {rejectUnauthorized: false}, la connexion échoue silencieusement
const pool = mysql.createPool({
  host:               process.env.DB_HOST,
  port:               parseInt(process.env.DB_PORT || '3306'),
  user:               process.env.DB_USER,
  password:           process.env.DB_PASSWORD,
  database:           process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit:    5,
  queueLimit:         20,
  enableKeepAlive:    true,
  keepAliveInitialDelay: 10000,
  // Autorise SSL sans vérification stricte du certificat
  // (nécessaire pour hôtes mutualisés comme flexone.cloud)
  ssl: { rejectUnauthorized: false }
});

// Tester la connexion DB au démarrage pour avoir un log clair
pool.getConnection()
  .then(conn => {
    console.log('✅ Connexion MySQL OK →', process.env.DB_HOST);
    conn.release();
  })
  .catch(err => {
    console.error('❌ ERREUR CONNEXION MySQL:', err.message);
    // Ne pas planter le serveur — Render redémarre sinon en boucle
  });

app.locals.db = pool;

// ── Middlewares ───────────────────────────────────────────────────
app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use(express.static(path.join(__dirname, 'public')));

app.use(session({
  secret:            process.env.SESSION_SECRET || 'dev_secret_change_me',
  resave:            false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure:   process.env.NODE_ENV === 'production',
    maxAge:   8 * 3600 * 1000   // 8h
  }
}));

// Sécurité basique
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});

// Auto-expire les devices côté DB toutes les heures
setInterval(async () => {
  try {
    const [result] = await pool.execute(
      "UPDATE devices SET status='EXPIRED' WHERE status='ACTIVE' AND expires_at < NOW()"
    );
    if (result.affectedRows > 0)
      console.log(`[cron] ${result.affectedRows} device(s) expirés`);
  } catch (err) {
    console.warn('[cron] auto-expire error:', err.message);
  }
}, 3600 * 1000);

// ── Routes ────────────────────────────────────────────────────────
app.use('/auth',     require('./routes/auth'));
app.use('/admin',    require('./routes/admin'));
app.use('/reseller', require('./routes/reseller'));
app.use('/api',      require('./routes/api'));

// SPA fallback
app.get('/', (req, res) => res.redirect('/login.html'));

// 404
app.use((req, res) => res.status(404).json({ error: 'Not found' }));

// Gestionnaire d'erreurs global (filet de sécurité)
app.use((err, req, res, next) => {
  console.error('[global error]', err.message, err.stack);
  res.status(500).json({ error: 'Erreur serveur inattendue' });
});

// ── Start ─────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`WiseIPTV Panel running on :${PORT}`));
