// backend/middleware/firewallModulo.js
const connection = require('../config/db');

module.exports = async function firewallModulo(req, res, next) {
  try {
    const mac = req.body.mac_address || req.query.mac_address;
    if (!estudio) {
      return res.status(403).json({ message: 'Falta estudio' });
    }
    const modulo = (req.body.modulo_estudio || req.query.modulo_estudio || '').toString().toUpperCase();

    if (!mac || !modulo) {
      return res.status(403).json({ success: false, message: '⚠️ Falta MAC o módulo para validar acceso' });
    }

    // 1️⃣ Verificar si el equipo está activo en equipos_activos
    const [rows] = await connection.promise().query(
      `SELECT * FROM equipos_activos 
       WHERE mac_address = ? AND activo = 1 AND rol = 'modulo' AND modulo = ?`,
      [mac, modulo]
    );

    if (rows.length === 0) {
      console.warn(`[FIREWALL] Intento de acceso bloqueado: ${mac} (${modulo})`);
      return res.status(403).json({
        success: false,
        message: `🚫 Acceso denegado. El equipo ${mac} no está autorizado para el módulo ${modulo}.`,
      });
    }

    // 2️⃣ (Opcional) Validar que el turno también pertenezca al mismo módulo
    if (req.params.id) {
      const [turno] = await connection.promise().query(
        `SELECT id FROM turnos WHERE id = ? AND estudio = 'Ecografía' AND modulo_estudio = ?`,
        [req.params.id, modulo]
      );

      if (turno.length === 0) {
        console.warn(`[FIREWALL] Bloqueado: turno no pertenece al módulo ${modulo}`);
        return res.status(403).json({
          success: false,
          message: `🚫 El turno no pertenece al módulo ${modulo}.`,
        });
      }
    }

    next();
  } catch (err) {
    console.error('❌ Error en firewallModulo:', err);
    res.status(500).json({ success: false, message: 'Error interno en firewall de módulos.' });
  }
};
