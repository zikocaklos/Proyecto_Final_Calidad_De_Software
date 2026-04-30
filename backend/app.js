// backend/app.js
const express = require('express');
const cors = require('cors');
const path = require('path');
const session = require('./config/session');
const connection = require('./config/db');


const authRoutes = require('./routes/authRoutes');
const turnosRoutes = require('./routes/turnosRoutes');
const adminRoutes = require('./routes/adminRoutes');
const equiposRoutes = require('./routes/equiposRoutes');

const { cargarConfiguracion } = require('./config/readConfig');

const app = express();

// -------------------- Seguridad CSP --------------------
app.use((req, res, next) => {
  res.setHeader('Content-Security-Policy', "default-src * data: blob: 'unsafe-inline' 'unsafe-eval'");
  next();
});
// --------------------------------------------------------

// Middleware para pasar Socket.IO si está configurado
app.use((req, res, next) => {
  req.io = req.app.get('io');
  next();
});

// Parsers y CORS
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cors({ origin: true, credentials: true }));

// Sesiones (si las usas para login)
app.use(session);

// -------------------- Archivos estáticos --------------------
app.use('/public', express.static(path.join(__dirname, 'public')));
app.use(
  '/assets',
  express.static(path.join(__dirname, 'public/assets'), {
    setHeaders: (res) => {
      res.setHeader('Cache-Control', 'no-store');
    },
  })
);

app.use('/css', express.static(path.join(__dirname, 'public/css')));
app.use('/js', express.static(path.join(__dirname, 'public/js')));
app.use('/images', express.static(path.join(__dirname, 'public/images')));
// ------------------------------------------------------------

// -------------------- Rutas principales del backend --------------------
app.use('/api', authRoutes);
app.use('/api', turnosRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api', equiposRoutes);
// ------------------------------------------------------------

// -------------------- Única vista servida (turnos.html) --------------------
app.get('/turnos', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'turnos.html'));
});
app.get('/index', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});
app.get('/api/ping', (req, res) => {
  res.json({ ok: true });
});
// ------------------------------------------------------------

// 🟢 Cargar configuración y registrar el equipo activo al iniciar el backend
(async () => {
  try {
    const config = cargarConfiguracion();

    if (!config || !config.mac_address || !config.rol || !config.modulo) {
      console.warn("⚠️ Archivo 'turnero_config.json' no válido o incompleto.");
      return;
    }

    if (config.rol === 'modulo' && !config.estudio) {
      console.warn("⚠️ Falta el campo 'estudio' para el rol 'modulo'. No se registrará.");
      return;
    }

    let query, params;

    if (config.rol === 'admin') {
    query = `
      INSERT INTO equipos_activos (mac_address, modulo, rol, activo)
      VALUES (?, 'admin', 'admin', 1)
      ON DUPLICATE KEY UPDATE 
        activo = 1,
        ultima_conexion = NOW(),
        rol = 'admin';
    `;
    params = [config.mac_address];
    } else
    if (config.rol === 'recepcionista') {
      query = `
        INSERT INTO equipos_activos (mac_address, modulo, rol, activo)
        VALUES (?, ?, 'recepcionista', 1)
        ON DUPLICATE KEY UPDATE activo = 1, ultima_conexion = NOW(), rol='recepcionista';
      `;
      params = [config.mac_address, config.modulo];
    } else {
      query = `
        INSERT INTO equipos_activos (mac_address, estudio, modulo, rol, activo)
        VALUES (?, ?, ?, ?, 1)
        ON DUPLICATE KEY UPDATE 
          activo = 1,
          ultima_conexion = NOW(),
          estudio = VALUES(estudio),
          rol = VALUES(rol);
      `;
      params = [config.mac_address, config.estudio, config.modulo, config.rol];
    }

    await connection.promise().query(query, params);
    console.log(
      `🟢 Equipo registrado: ${config.rol.toUpperCase()} (${config.estudio || 'N/A'} - ${config.modulo})`
    );
  } catch (error) {
    console.error('❌ Error cargando o registrando el equipo:', error);
  }
})();

module.exports = app;
