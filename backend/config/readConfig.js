const fs = require('fs');
const path = require('path');
const connection = require('../config/db');

const configPath = 'C:\\Program Files\\Imagenologia\\flutter_frontend\\config.json';

function cargarConfiguracion() {
  try {
    if (!fs.existsSync(configPath)) {
      console.warn(`⚠️ No se encontró config.json en: ${configPath}`);
      return null;
    }

    const stats = fs.statSync(configPath);
    console.log(
      `📅 Configuración actualizada: ${stats.mtime.toLocaleString()}`
    );

    const data = fs.readFileSync(configPath, 'utf8');
    const config = JSON.parse(data);

    // Validación fuerte
    if (!config.mac_address || !config.rol || !config.modulo) {
      console.warn('⚠️ Archivo config.json no válido o incompleto.');
      return null;
    }

    // Normalización defensiva
    config.rol = config.rol.toLowerCase().trim();
    config.modulo = config.modulo.toUpperCase().trim();

    console.log('📖 Configuración cargada correctamente:', config);

    return config;
  } catch (error) {
    console.error('❌ Error leyendo configuración:', error);
    return null;
  }
}

async function registrarEquipo(config) {
  if (!config) return false;

  const { mac_address, rol, modulo } = config;

  try {
    const query = `
      INSERT INTO equipos_activos (mac_address, modulo, rol, activo)
      VALUES (?, ?, ?, TRUE)
      ON DUPLICATE KEY UPDATE
        activo = TRUE,
        modulo = VALUES(modulo),
        rol = VALUES(rol),
        ultima_conexion = NOW()
    `;

    await connection.promise().query(query, [
      mac_address,
      modulo,
      rol
    ]);

    console.log(`✅ Equipo activo: ${mac_address} | ${rol} | módulo ${modulo}`);
    return true;
  } catch (error) {
    console.error('❌ Error registrando equipo:', error);
    return false;
  }
}

async function equipoActivo(mac_address) {
  try {
    const [rows] = await connection.promise().query(
      'SELECT activo FROM equipos_activos WHERE mac_address = ?',
      [mac_address]
    );

    return rows.length > 0 && rows[0].activo === 1;
  } catch (error) {
    console.error('❌ Error verificando equipo activo:', error);
    return false;
  }
}

module.exports = {
  cargarConfiguracion,
  registrarEquipo,
  equipoActivo
};
