const express = require("express");
const router = express.Router();
const connection = require("../config/db");
const ExcelJS = require("exceljs");
const fs = require("fs");
const path = require("path");

// ===================================================
// 🧠 FUNCIÓN AUXILIAR DE HISTORIAL
// ===================================================
async function registrarHistorial(req, accion, detalle = null) {
  try {
    const usuario = req.session?.user?.usuario || "admin";

    await connection.promise().query(
      `INSERT INTO historial_admin (usuario, accion, detalle, fecha)
       VALUES (?, ?, ?, NOW())`,
      [usuario, accion, detalle]
    );
  } catch (err) {
    console.error("Error al registrar historial:", err);
  }
}

function formatearSegundos(segundos) {
  if (segundos === null || segundos === undefined) return "";

  const total = Math.floor(Number(segundos));
  if (Number.isNaN(total) || total < 0) return "";

  const horas = Math.floor(total / 3600);
  const minutos = Math.floor((total % 3600) / 60);
  const segundosRestantes = total % 60;

  return `${horas.toString().padStart(2, '0')}:${minutos.toString().padStart(2, '0')}:${segundosRestantes.toString().padStart(2, '0')}`;
}

// ===================================================
// 🧩 GESTIÓN DE USUARIOS
// ===================================================

// 🔹 Listar todos los usuarios
router.get("/usuarios", async (req, res) => {
  try {
    const [rows] = await connection
      .promise()
      .query("SELECT id, usuario, cargo, creado_en FROM usuarios ORDER BY id ASC");
    res.json(rows);
  } catch (err) {
    console.error("Error al obtener usuarios:", err);
    res.status(500).json({ success: false, message: "Error al obtener usuarios" });
  }
});

router.post("/crear-usuario", async (req, res) => {
  try {
    const { usuario, password, cargo } = req.body;

    // Validar datos obligatorios
    if (!usuario || !password || !cargo) {
      return res.status(400).json({ success: false, message: "Faltan datos requeridos" });
    }

  
    await connection
      .promise()
      .query("INSERT INTO usuarios (usuario, password, cargo) VALUES (?, ?, ?)", [
        usuario,
        password,
        cargo,
      ]);

    // Registrar acción en historial
    await registrarHistorial(req, `Creó usuario "${usuario}" (${cargo})`);

    res.json({ success: true, message: "Usuario creado correctamente" });
  } catch (err) {
    console.error("Error al crear usuario:", err);
    res.status(500).json({ success: false, message: "Error al crear usuario" });
  }
});


// 🔹 Editar usuario 
router.put("/usuarios/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const { usuario, password, cargo } = req.body;

    // Validar datos obligatorios
    if (!usuario || !cargo) {
      return res.status(400).json({ success: false, message: "Faltan datos requeridos" });
    }

   
    await connection
      .promise()
      .query("UPDATE usuarios SET usuario=?, password=?, cargo=? WHERE id=?", [
        usuario,
        password,
        cargo,
        id,
      ]);

    // Registrar acción en historial
    await registrarHistorial(req, `Editó usuario "${usuario}" (${cargo})`);

    res.json({ success: true, message: "Usuario actualizado correctamente" });
  } catch (err) {
    console.error("Error al editar usuario:", err);
    res.status(500).json({ success: false, message: "Error al editar usuario" });
  }
});


// 🔹 Eliminar usuario
router.delete("/usuarios/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const [u] = await connection.promise().query("SELECT usuario FROM usuarios WHERE id=?", [id]);
    if (!u.length) return res.status(404).json({ success: false, message: "Usuario no encontrado" });

    await connection.promise().query("DELETE FROM usuarios WHERE id=?", [id]);
    await registrarHistorial(req, `Eliminó usuario "${u[0].usuario}"`);
    res.json({ success: true, message: "Usuario eliminado correctamente" });
  } catch (err) {
    console.error("Error al eliminar usuario:", err);
    res.status(500).json({ success: false, message: "Error al eliminar usuario" });
  }
});

// ===================================================
// 📊 DASHBOARD (con equipos_activos)
// ===================================================
router.get("/dashboard", async (req, res) => {
  try {
    // 🔹 Turnos activos
    const [[turnosActivos]] = await connection
      .promise()
      .query("SELECT COUNT(*) AS activos FROM turnos WHERE estado IN ('enviado','llamado')");

    // 🔹 Turnos creados hoy
    const [[turnosHoy]] = await connection
      .promise()
      .query("SELECT COUNT(*) AS hoy FROM turnos WHERE DATE(fecha_hora)=CURDATE()");

    // 🔹 Equipos activos
    const [[equiposActivos]] = await connection
      .promise()
      .query("SELECT COUNT(*) AS activos FROM equipos_activos WHERE activo = 1");

    // 🔹 Equipos inactivos
    const [[equiposInactivos]] = await connection
      .promise()
      .query("SELECT COUNT(*) AS inactivos FROM equipos_activos WHERE activo = 0");

    await registrarHistorial(req, "Consultó el panel del dashboard");

    res.json({
      turnos_activos: turnosActivos.activos,
      turnos_hoy: turnosHoy.hoy,
      equipos_activos: equiposActivos.activos,
      equipos_inactivos: equiposInactivos.inactivos,
    });
  } catch (err) {
    console.error("Error al obtener dashboard:", err);
    res.status(500).json({ success: false, message: "Error al obtener dashboard" });
  }
});

// ===================================================
// 💻 LISTAR EQUIPOS ACTIVOS/INACTIVOS (tabla visual)
// ===================================================
router.get("/equipos", async (req, res) => {
  try {
    const [rows] = await connection.promise().query(`
      SELECT 
        id,
        mac_address,
        modulo,
        rol,
        estudio,
        activo,
        ultima_conexion
      FROM equipos_activos
      ORDER BY activo DESC, rol ASC, modulo ASC
    `);

    await registrarHistorial(req, "Consultó la lista de equipos activos/inactivos");
    res.json(rows);
  } catch (err) {
    console.error("Error al obtener equipos:", err);
    res.status(500).json({ success: false, message: "Error al obtener equipos" });
  }
});

// ===================================================
// 📊 GENERAR REPORTE EXCEL
// ===================================================
router.get("/reportes/excel", async (req, res) => {
  try {
    const { fecha_inicio, fecha_fin } = req.query;

    if (!fecha_inicio || !fecha_fin) {
      return res.status(400).json({
        success: false,
        message: "Debe enviar fecha_inicio y fecha_fin",
      });
    }

    // ================================
    // CONSULTAS A LA BASE DE DATOS
    // ================================

    const [turnos] = await connection.promise().query(
      `SELECT 
        t.id,
        t.nombre_cliente,
        t.cedula_cliente,
        t.estudio,
        t.estado,
        t.tipo_financiamiento,
        t.preferencial,
        t.modulo_estudio,
        u.usuario AS recepcionista,
        t.fecha_hora
      FROM turnos t
      LEFT JOIN usuarios u ON t.recepcionista_id = u.id
      WHERE DATE(t.fecha_hora) BETWEEN ? AND ?
      ORDER BY t.fecha_hora ASC`,
      [fecha_inicio, fecha_fin]
    );

    const [usuarios] = await connection.promise().query(`
      SELECT
        u.id,
        u.usuario,
        u.cargo,
        u.creado_en,
        COUNT(DISTINCT th.turno_id) AS turnos_atendidos,
        AVG(th.tiempo_segundos) AS promedio_atencion_segundos
      FROM usuarios u
      LEFT JOIN (
        SELECT
          turno_id,
          usuario_id,
          TIMESTAMPDIFF(
            SECOND,
            LAG(fecha_cambio) OVER (PARTITION BY turno_id ORDER BY fecha_cambio),
            fecha_cambio
          ) AS tiempo_segundos
        FROM turnos_historial
        WHERE DATE(fecha_cambio) BETWEEN ? AND ?
      ) th ON u.id = th.usuario_id
      GROUP BY u.id, u.usuario, u.cargo, u.creado_en
      ORDER BY u.usuario ASC
    `, [fecha_inicio, fecha_fin]);

    const [equipos] = await connection.promise().query(`
      SELECT 
        id,
        mac_address,
        modulo,
        rol,
        estudio,
        activo,
        ultima_conexion
      FROM equipos_activos
      ORDER BY modulo ASC
    `);

    const [historial] = await connection.promise().query(
      `SELECT 
        th.id,
        th.turno_id,
        t.nombre_cliente,
        t.cedula_cliente,
        th.estado_anterior,
        th.estado_nuevo,
        TIMESTAMPDIFF(
          SECOND,
          LAG(th.fecha_cambio) OVER (PARTITION BY th.turno_id ORDER BY th.fecha_cambio),
          th.fecha_cambio
        ) AS tiempo_segundos,
        th.fecha_cambio,
        th.usuario_id,
        u.usuario AS usuario_cambio
      FROM turnos_historial th
      LEFT JOIN turnos t ON th.turno_id = t.id
      LEFT JOIN usuarios u ON th.usuario_id = u.id
      WHERE DATE(th.fecha_cambio) BETWEEN ? AND ?
      ORDER BY th.fecha_cambio DESC`,
      [fecha_inicio, fecha_fin]
    );

    // ================================
    // CREAR EXCEL
    // ================================

    const workbook = new ExcelJS.Workbook();

    const resumenSheet = workbook.addWorksheet("Resumen");
    const turnosSheet = workbook.addWorksheet("Turnos");
    const usuariosSheet = workbook.addWorksheet("Usuarios");
    const equiposSheet = workbook.addWorksheet("Equipos");
    const historialSheet = workbook.addWorksheet("Historial Turnos");

    // ================================
    // RESUMEN
    // ================================

    const totalTurnos = turnos.length;
    const completados = turnos.filter(t => t.estado === "completado").length;
    const pendientes = turnos.filter(t => t.estado === "pendiente").length;
    const preferenciales = turnos.filter(t => t.preferencial === "SI").length;

    resumenSheet.columns = [
      { header: "Métrica", key: "metrica", width: 30 },
      { header: "Valor", key: "valor", width: 20 },
    ];

    resumenSheet.addRow({ metrica: "Fecha inicio", valor: fecha_inicio });
    resumenSheet.addRow({ metrica: "Fecha fin", valor: fecha_fin });
    resumenSheet.addRow({ metrica: "Total turnos", valor: totalTurnos });
    resumenSheet.addRow({ metrica: "Turnos completados", valor: completados });
    resumenSheet.addRow({ metrica: "Turnos pendientes", valor: pendientes });
    resumenSheet.addRow({ metrica: "Turnos preferenciales", valor: preferenciales });

    // ================================
    // HOJA TURNOS
    // ================================

    turnosSheet.columns = [
      { header: "ID", key: "id", width: 10 },
      { header: "Cliente", key: "nombre_cliente", width: 30 },
      { header: "Cédula", key: "cedula_cliente", width: 20 },
      { header: "Estudio", key: "estudio", width: 25 },
      { header: "Estado", key: "estado", width: 20 },
      { header: "Financiamiento", key: "tipo_financiamiento", width: 20 },
      { header: "Preferencial", key: "preferencial", width: 15 },
      { header: "Módulo", key: "modulo_estudio", width: 10 },
      { header: "Recepcionista", key: "recepcionista", width: 20 },
      { header: "Fecha", key: "fecha_hora", width: 25 },
    ];

    turnos.forEach((t) => {
      turnosSheet.addRow(t);
    });

    // ================================
    // HOJA USUARIOS
    // ================================

    usuariosSheet.columns = [
      { header: "ID", key: "id", width: 10 },
      { header: "Usuario", key: "usuario", width: 25 },
      { header: "Cargo", key: "cargo", width: 20 },
      { header: "Creado en", key: "creado_en", width: 25 },
      { header: "Turnos Atendidos", key: "turnos_atendidos", width: 18 },
      { header: "Promedio Atención", key: "promedio_atencion", width: 22 },
    ];

    usuarios.forEach((u) => {
      usuariosSheet.addRow({
        ...u,
        promedio_atencion: formatearSegundos(u.promedio_atencion_segundos),
      });
    });

    // ================================
    // HOJA EQUIPOS
    // ================================

    equiposSheet.columns = [
      { header: "ID", key: "id", width: 10 },
      { header: "MAC Address", key: "mac_address", width: 25 },
      { header: "Módulo", key: "modulo", width: 15 },
      { header: "Rol", key: "rol", width: 20 },
      { header: "Estudio", key: "estudio", width: 20 },
      { header: "Activo", key: "activo", width: 10 },
      { header: "Última conexión", key: "ultima_conexion", width: 25 },
    ];

    equipos.forEach((e) => {
      equiposSheet.addRow(e);
    });

    // ================================
    // HOJA HISTORIAL TURNOS
    // ================================

    historialSheet.columns = [
      { header: "ID", key: "id", width: 10 },
      { header: "Turno ID", key: "turno_id", width: 15 },
      { header: "Cliente", key: "nombre_cliente", width: 30 },
      { header: "Cédula", key: "cedula_cliente", width: 20 },
      { header: "Estado Anterior", key: "estado_anterior", width: 20 },
      { header: "Estado Nuevo", key: "estado_nuevo", width: 20 },
      { header: "Tiempo", key: "tiempo", width: 18 },
      { header: "Fecha Cambio", key: "fecha_cambio", width: 25 },
      { header: "ID Usuario", key: "usuario_id", width: 12 },
      { header: "Usuario Cambio", key: "usuario_cambio", width: 20 },
    ];

    historial.forEach((h) => {
      historialSheet.addRow({
        ...h,
        tiempo: formatearSegundos(h.tiempo_segundos),
      });
    });

    // ================================
    // ENCABEZADOS BONITOS
    // ================================

    workbook.eachSheet((sheet) => {
      sheet.getRow(1).font = { bold: true };
    });

    // ================================
    // REGISTRAR HISTORIAL
    // ================================

    await registrarHistorial(
      req,
      `Generó reporte Excel`,
      `Desde ${fecha_inicio} hasta ${fecha_fin}`
    );

    console.log(`📊 Generando Excel con ${turnos.length} turnos, ${usuarios.length} usuarios, ${equipos.length} equipos, ${historial.length} registros de historial`);

    // ================================
    // ENVIAR ARCHIVO
    // ================================

    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );

    res.setHeader(
      "Content-Disposition",
      `attachment; filename=reporte_turnero_${fecha_inicio}_${fecha_fin}.xlsx`
    );

    await workbook.xlsx.write(res);
    res.end();

  } catch (err) {
    console.error("Error al generar reporte:", err);
    res.status(500).json({
      success: false,
      message: "Error al generar reporte Excel",
    });
  }
});

// ===================================================
// 🕓 HISTORIAL
// ===================================================
router.get("/historial", async (req, res) => {
  try {
    const [rows] = await connection.promise().query(`
      SELECT id, usuario, accion, detalle, fecha
      FROM historial_admin
      ORDER BY fecha DESC
      LIMIT 100
    `);

    res.json(rows);
  } catch (err) {
    console.error("Error al obtener historial:", err);
    res.status(500).json({ success: false, message: "Error al obtener historial" });
  }
});

module.exports = router;
