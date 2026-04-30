const connection = require('../config/db');
const ExcelJS = require('exceljs');

/* =====================================================
   📊 REPORTE 1: TIEMPOS ENTRE ESTADOS (DETALLADO)
===================================================== */
exports.tiemposTurnos = async (req, res) => {
  const { inicio, fin } = req.query;

  try {
    const [rows] = await connection.promise().query(`
      SELECT
        ht.turno_id,
        u.usuario,
        u.cargo,
        ht.estado_anterior,
        ht.estado AS estado_nuevo,
        TIMESTAMPDIFF(
          SECOND,
          ht.fecha_anterior,
          ht.fecha
        ) AS tiempo_segundos,
        ht.fecha
      FROM (
        SELECT
          turno_id,
          usuario_id,
          estado,
          fecha,
          LAG(estado) OVER (PARTITION BY turno_id ORDER BY fecha) AS estado_anterior,
          LAG(fecha) OVER (PARTITION BY turno_id ORDER BY fecha) AS fecha_anterior
        FROM historial_turnos
        WHERE DATE(fecha) BETWEEN ? AND ?
      ) ht
      JOIN usuarios u ON u.id = ht.usuario_id
      WHERE ht.fecha_anterior IS NOT NULL
      ORDER BY ht.turno_id, ht.fecha
    `, [inicio, fin]);

    res.json(rows);
  } catch (error) {
    console.error('Error tiemposTurnos:', error);
    res.status(500).json({ success: false });
  }
};

/* =====================================================
   👤 REPORTE 2: PRODUCTIVIDAD POR USUARIO
===================================================== */
exports.productividadUsuarios = async (req, res) => {
  const { inicio, fin } = req.query;

  try {
    const [rows] = await connection.promise().query(`
      SELECT
        u.usuario,
        u.cargo,
        COUNT(DISTINCT ht.turno_id) AS turnos_participados,
        SUM(ht.accion = 'enviar') AS enviados,
        SUM(ht.accion = 'completar') AS completados,
        SUM(ht.accion = 'eliminar') AS eliminados,
        SEC_TO_TIME(AVG(ht.tiempo_segundos)) AS tiempo_promedio
      FROM (
        SELECT
          turno_id,
          usuario_id,
          accion,
          TIMESTAMPDIFF(
            SECOND,
            LAG(fecha) OVER (PARTITION BY turno_id ORDER BY fecha),
            fecha
          ) AS tiempo_segundos
        FROM historial_turnos
        WHERE DATE(fecha) BETWEEN ? AND ?
      ) ht
      JOIN usuarios u ON u.id = ht.usuario_id
      GROUP BY u.id
      ORDER BY turnos_participados DESC
    `, [inicio, fin]);

    res.json(rows);
  } catch (error) {
    console.error('Error productividadUsuarios:', error);
    res.status(500).json({ success: false });
  }
};

/* =====================================================
   🏥 REPORTE 3: USO DE ESTUDIOS
===================================================== */
exports.usoEstudios = async (req, res) => {
  const { inicio, fin } = req.query;

  try {
    const [rows] = await connection.promise().query(`
      SELECT
        t.estudio,
        t.modulo_estudio,
        COUNT(DISTINCT t.id) AS total_turnos,
        SEC_TO_TIME(AVG(
          TIMESTAMPDIFF(
            SECOND,
            h1.fecha,
            h2.fecha
          )
        )) AS tiempo_promedio
      FROM turnos t
      JOIN historial_turnos h1 
        ON h1.turno_id = t.id AND h1.accion = 'iniciar_estudio'
      JOIN historial_turnos h2 
        ON h2.turno_id = t.id AND h2.accion = 'completar'
      WHERE DATE(t.fecha_hora) BETWEEN ? AND ?
      GROUP BY t.estudio, t.modulo_estudio
    `, [inicio, fin]);

    res.json(rows);
  } catch (error) {
    console.error('Error usoEstudios:', error);
    res.status(500).json({ success: false });
  }
};

/* =====================================================
   🔌 REPORTE 4: CONEXIÓN DE USUARIOS
===================================================== */
exports.conexionUsuarios = async (req, res) => {
  const { inicio, fin } = req.query;

  try {
    const [rows] = await connection.promise().query(`
      SELECT
        u.usuario,
        u.cargo,
        COUNT(ls.id) AS sesiones,
        SEC_TO_TIME(SUM(ls.duracion_segundos)) AS tiempo_total,
        MIN(ls.hora_ingreso) AS primera_conexion
      FROM logs_sesiones ls
      JOIN usuarios u ON u.id = ls.usuario_id
      WHERE DATE(ls.hora_ingreso) BETWEEN ? AND ?
      GROUP BY u.id
    `, [inicio, fin]);

    res.json(rows);
  } catch (error) {
    console.error('Error conexionUsuarios:', error);
    res.status(500).json({ success: false });
  }
};

/* =====================================================
   📦 EXCEL: HISTORIAL DE TURNOS POR USUARIO
===================================================== */
exports.turnosUsuarioExcel = async (req, res) => {
  const { usuario_id, inicio, fin } = req.query;

  try {
    const [rows] = await connection.promise().query(`
      SELECT
        ht.turno_id,
        ht.estado_anterior,
        ht.estado AS estado_nuevo,
        ht.accion,
        TIMESTAMPDIFF(
          SECOND,
          ht.fecha_anterior,
          ht.fecha
        ) AS tiempo_segundos,
        ht.fecha
      FROM (
        SELECT
          turno_id,
          usuario_id,
          estado,
          accion,
          fecha,
          LAG(fecha) OVER (PARTITION BY turno_id ORDER BY fecha) AS fecha_anterior,
          LAG(estado) OVER (PARTITION BY turno_id ORDER BY fecha) AS estado_anterior
        FROM historial_turnos
        WHERE usuario_id = ?
          AND DATE(fecha) BETWEEN ? AND ?
      ) ht
      WHERE ht.fecha_anterior IS NOT NULL
      ORDER BY ht.turno_id, ht.fecha
    `, [usuario_id, inicio, fin]);

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Historial Turnos');

    sheet.columns = [
      { header: 'Turno', key: 'turno_id', width: 10 },
      { header: 'Estado Anterior', key: 'estado_anterior', width: 20 },
      { header: 'Estado Nuevo', key: 'estado_nuevo', width: 20 },
      { header: 'Acción', key: 'accion', width: 18 },
      { header: 'Tiempo (seg)', key: 'tiempo_segundos', width: 15 },
      { header: 'Fecha', key: 'fecha', width: 22 },
    ];

    rows.forEach(row => sheet.addRow(row));
    sheet.getRow(1).font = { bold: true };

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      
      'attachment; filename=turnos_usuario.xlsx'
    );

    await workbook.xlsx.write(res);
    res.end();

  } catch (error) {
    console.error('Error turnosUsuarioExcel:', error);
    res.status(500).json({ success: false });
  }
};
