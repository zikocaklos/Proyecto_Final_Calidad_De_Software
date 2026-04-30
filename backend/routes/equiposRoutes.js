// backend/routes/equiposRoutes.js
const express = require('express');
const router = express.Router();
const connection = require('../config/db');

// 🟢 Ruta para registrar o actualizar un equipo
router.post('/registrar-equipo', async (req, res) => {
  try {
    const { mac_address, modulo, rol, estudio } = req.body;

    // ✅ Validación de campos requeridos
    if (!mac_address || !modulo || !rol) {
      return res.status(400).json({ error: 'Faltan datos para registrar el equipo' });
    }

    // 🔍 Validar coherencia del rol
    if (rol === 'modulo' && !estudio) {
      return res.status(400).json({ error: 'Debe especificar el estudio cuando el rol es "modulo"' });
    }

    // 📦 Inserta o actualiza según la dirección MAC
    const query = `
      INSERT INTO equipos_activos (mac_address, modulo, rol, estudio, activo, ultima_conexion)
      VALUES (?, ?, ?, ?, 1, NOW())
      ON DUPLICATE KEY UPDATE 
        modulo = VALUES(modulo),
        rol = VALUES(rol),
        estudio = VALUES(estudio),
        activo = 1,
        ultima_conexion = NOW();
    `;

    await connection.promise().query(query, [mac_address, modulo, rol, estudio || null]);

    console.log(`🟢 Equipo registrado/actualizado: ${mac_address} (${rol}${estudio ? ' - ' + estudio : ''} - módulo ${modulo})`);

    res.json({ success: true, message: 'Equipo registrado/actualizado correctamente' });
  } catch (err) {
    console.error('❌ Error al registrar equipo:', err);
    res.status(500).json({ error: 'Error interno al registrar el equipo' });
  }
});

module.exports = router;

// 🔵 Obtener recepcionistas activos
router.get('/recepcionistas-activos', async (req, res) => {
  try {
    const query = `
      SELECT modulo
      FROM equipos_activos
      WHERE rol = 'recepcionista'
        AND activo = 1
    `;

    const [rows] = await connection.promise().query(query);

    // Convertimos A,B,C,D → 1,2,3,4
    const mapa = { A: 1, B: 2, C: 3, D: 4 };

    const recepcionistas = rows
      .map(r => mapa[r.modulo])
      .filter(Boolean);

    res.json(recepcionistas);
  } catch (err) {
    console.error('❌ Error obteniendo recepcionistas activos:', err);
    res.status(500).json({ error: 'Error al obtener recepcionistas activos' });
  }
});

