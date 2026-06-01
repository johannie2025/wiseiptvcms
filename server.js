require('dotenv').config();
const express = require('express');
const session = require('express-session');
const mysql   = require('mysql2/promise');
const path    = require('path');

const app = express();

// ── DB Pool ───────────────────────────────────────────────────────
const pool = mysql.createPool({
  host:               process.env.DB_HOST,
  port:               parseInt(process.env.DB_PORT || '3306'),
  user:               process.env.DB_USER,
  password:           process.env.DB_PASSWORD,
  database:           process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit:    5,        // Render Free = RAM limitée
  queueLimit:         20,
  enableKeepAlive:    true,
  keepAliveInitialDelay: 10000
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

// Sécurité basique (pas de helmet pour minimiser les dépendances)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});

// Auto-expire les devices côté DB toutes les heures
setInterval(async () => {
  try {
    await pool.execute(
      "UPDATE devices SET status='EXPIRED' WHERE status='ACTIVE' AND expires_at < NOW()"
    );
  } catch {}
}, 3600 * 1000);

// ── Routes ────────────────────────────────────────────────────────
app.use('/auth',     require('./routes/auth'));
app.use('/admin',    require('./routes/admin'));
app.use('/reseller', require('./routes/reseller'));
app.use('/api',      require('./routes/api'));

// SPA fallback
app.get('/', (req, res) => res.redirect('/login.html'));
app.use((req, res) => res.status(404).json({ error: 'Not found' }));

// ── Start ─────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`WiseIPTV Panel running on :${PORT}`));
