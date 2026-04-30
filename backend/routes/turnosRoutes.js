const express = require('express');
const path = require('path');
const { isAuthenticated } = require('./authRoutes');
const router = express.Router();
const connection = require('../config/db');

async function verificarModuloActivo(modulo, estudio) {
  const [rows] = await connection.promise().query(
    `SELECT * FROM equipos_activos 
     WHERE modulo = ? AND rol = ? AND activo = 1 
     LIMIT 1`,
    [modulo, estudio]
  );
  return rows.length > 0;
}

function obtenerUsuario(req) {
  try {
    if (req.session && req.session.user && req.session.user.id) {
      return req.session.user.id;
    }

    const headerUserId = req.headers && (req.headers['x-user-id'] || req.headers['X-User-Id']);
    if (headerUserId) {
      const parsed = parseInt(headerUserId.toString(), 10);
      if (!isNaN(parsed)) {
        return parsed;
      }
    }

    return null;
  } catch (error) {
    console.error('❌ Error obteniendo usuario:', error);
    return null;
  }
}

async function registrarCambioEstado(turno_id, estado_anterior, estado_nuevo, usuario_id = null) {
  try {
    await connection.promise().query(
      `INSERT INTO turnos_historial 
      (turno_id, estado_anterior, estado_nuevo, usuario_id)
      VALUES (?, ?, ?, ?)`,
      [turno_id, estado_anterior, estado_nuevo, usuario_id]
    );
  } catch (error) {
    console.error('❌ Error registrando historial:', error);
  }
}

router.post('/solicitar-turno', (req, res) => {
  const { nombre, cedula, estudio, financiamiento, preferencial } = req.body;

  if (!nombre || !cedula || !estudio) {
    return res.status(400).json({ error: 'Faltan datos en la solicitud' });
  }

  // 🔥 Normalización REAL (clave)
  const esPreferencial =
    preferencial === true ||
    String(preferencial).toUpperCase().trim() === 'SI';

  // 🔥 ESTE es el valor que SIEMPRE debes usar
  const preferencialFinal = esPreferencial ? 'SI' : 'NO';

  console.log('Preferencial recibido:', preferencial);
  console.log('Normalizado:', preferencialFinal);

  // 🔹 1. Si es preferencial → módulo A
  if (esPreferencial) {
    return verificarPreferencial(req, res, {
      nombre,
      cedula,
      estudio,
      financiamiento,
      preferencial: preferencialFinal, // ✅ ya corregido
    });
  }

  // 🔹 2. Turno normal → rotación
  return procesarRotacionNormal(req, res, {
    nombre,
    cedula,
    estudio,
    financiamiento,
    preferencial: preferencialFinal, // ✅ ya corregido
  });
});

function verificarPreferencial(req, res, datos) {
  const checkModuloAQuery = `
    SELECT modulo 
    FROM equipos_activos 
    WHERE rol='recepcionista' AND activo=1 AND modulo='A'
    LIMIT 1;
  `;

  connection.query(checkModuloAQuery, (err, moduloAResult) => {
    if (err) {
      console.error('Error verificando módulo A:', err);
      return res.status(500).json({ error: 'Error al verificar módulo preferencial' });
    }

    // ✅ SI existe módulo A
    if (moduloAResult.length > 0) {
      const checkCargaQuery = `
        SELECT COUNT(*) AS total 
        FROM turnos 
        WHERE preferencial='SI' 
        AND recepcionista_modulo='A' 
        AND estado IN ('pendiente','enviado','llamado');
      `;

      return connection.query(checkCargaQuery, (err, cargaResult) => {
        if (err) {
          console.error('Error verificando carga del módulo A:', err);
          return res.status(500).json({ error: 'Error al verificar carga del módulo A' });
        }

        const total = cargaResult[0]?.total || 0;

        if (total < 10) {
          return procesarModuloEstudio(req, res, datos, 'A', true);
        }

        return procesarRotacionNormal(req, res, datos);
      });
    }

    return procesarRotacionNormal(req, res, datos);
  });
}


function procesarRotacionNormal(req, res, datos) {
  const getActiveReceptionistsQuery = `
    SELECT id, modulo 
    FROM equipos_activos 
    WHERE rol='recepcionista' AND activo=1
    ORDER BY id ASC;
  `;

  connection.query(getActiveReceptionistsQuery, (err, recepcionistas) => {
    if (err) {
      console.error('Error al obtener recepcionistas activos:', err);
      return res.status(500).json({ error: 'Error al verificar recepcionistas activos' });
    }

    if (recepcionistas.length === 0) {
      return res.status(400).json({ error: 'No hay recepcionistas activos disponibles' });
    }

    const getLastReceptionistQuery = `
      SELECT recepcionista_modulo 
      FROM turnos 
      ORDER BY id DESC 
      LIMIT 1;
    `;

    connection.query(getLastReceptionistQuery, (err, last) => {
      if (err) {
        console.error('Error al obtener último recepcionista:', err);
        return res.status(500).json({ error: 'Error al obtener recepcionista anterior' });
      }

      let nuevoModuloRecepcion = recepcionistas[0].modulo;

      if (last[0]) {
        const ultimoModulo = last[0].recepcionista_modulo;
        const index = recepcionistas.findIndex(r => r.modulo === ultimoModulo);

        if (index !== -1) {
          nuevoModuloRecepcion = recepcionistas[(index + 1) % recepcionistas.length].modulo;
        }
      }

 
      return procesarModuloEstudio(req, res, datos, nuevoModuloRecepcion, false);
    });
  });
}


function procesarModuloEstudio(req, res, datos, moduloRecepcion, esPreferencial) {
  const { estudio } = datos;
  console.log('🔥 Datos recibidos en procesarModuloEstudio:', datos);

  const rolEstudio = estudio.toLowerCase(); // 🔥 normalización

  const getModulosActivosQuery = `
    SELECT modulo 
    FROM equipos_activos 
    WHERE rol = ? AND activo = 1 
    ORDER BY modulo ASC
  `;

  connection.query(getModulosActivosQuery, [rolEstudio], (err, modulosResult) => {
    if (err) {
      console.error('Error al obtener módulos activos:', err);
      return res.status(500).json({ error: 'Error al verificar módulos activos' });
    }

    // 🔴 Si no hay módulos activos → fallback seguro
    if (modulosResult.length === 0) {
      return insertarTurno(req, res, datos, 'A', moduloRecepcion, esPreferencial);
    }

    // 🔵 Regla especial ECÓGRAFOS (A, B, C solamente)
    let modulosActivos = modulosResult.map(m => m.modulo);

    if (rolEstudio === 'ecografia' || rolEstudio === 'ecografía') {
      modulosActivos = modulosActivos.filter(m => ['A', 'B', 'C'].includes(m));
    }

    if (modulosActivos.length === 0) {
      return res.status(400).json({
        error: 'No hay ecógrafos activos disponibles'
      });
    }

    const getLastModuloQuery = `
      SELECT modulo_estudio 
      FROM turnos 
      WHERE estudio = ? 
      ORDER BY id DESC 
      LIMIT 1
    `;

    connection.query(getLastModuloQuery, [estudio], (err, lastModulo) => {
      if (err) {
        console.error('Error al obtener último módulo de estudio:', err);
        return res.status(500).json({ error: 'Error al obtener último módulo' });
      }

      let nuevoModuloEstudio = modulosActivos[0];

      if (
        lastModulo[0] &&
        modulosActivos.includes(lastModulo[0].modulo_estudio)
      ) {
        const index = modulosActivos.indexOf(lastModulo[0].modulo_estudio);
        nuevoModuloEstudio =
          modulosActivos[(index + 1) % modulosActivos.length];
      }

      return insertarTurno(
        req,
        res,
        datos,
        nuevoModuloEstudio,
        moduloRecepcion,
        esPreferencial
      );
    });
  });
}

function normalizarModulo(valor) {
  if (!valor) return 'A';
  const v = valor.toString().toUpperCase();
  if (v.includes("1")) return "A";
  if (v.includes("2")) return "B";
  if (v.includes("3")) return "C";
  return v; // si ya es 'A','B','C'
}

function insertarTurno(req, res, datos, moduloEstudio, moduloRecepcion) {
  const { nombre, cedula, estudio, financiamiento, preferencial } = datos;

  // 🔥 USAR EL VALOR REAL, NO BOOLEANO
  const preferenciaFinal = preferencial;

  const moduloFinalEstudio = normalizarModulo(moduloEstudio);
  const moduloFinalRecepcion = normalizarModulo(moduloRecepcion);

  const insertQuery = `
    INSERT INTO turnos 
    (nombre_cliente, cedula_cliente, estudio, estado, tipo_financiamiento, preferencial, modulo_estudio, recepcionista_modulo)
    VALUES (?, ?, ?, 'pendiente', ?, ?, ?, ?)
  `;

  connection.query(
    insertQuery,
    [
      nombre,
      cedula,
      estudio,
      financiamiento,
      preferenciaFinal, // ✅ CORREGIDO
      moduloFinalEstudio,
      moduloFinalRecepcion
    ],
    async (err, result) => { //SOLO ESTO (async)
      if (res.headersSent) return;

      if (err) {
        console.error('❌ Error al insertar turno:', err);
        return res.status(500).json({ error: 'Error al solicitar el turno' });
      }

      const turnoData = {
        id: result.insertId,
        nombre,
        cedula,
        estudio,
        estado: 'pendiente',
        preferencial: preferenciaFinal,
        modulo_estudio: moduloFinalEstudio,
        recepcionista_modulo: moduloFinalRecepcion
      };

      // HISTORIAL (NUEVO)
      try {
        const usuario_id = obtenerUsuario(req);

        await registrarCambioEstado(
          result.insertId,
          null,        // estado anterior
          'pendiente', // estado nuevo
          usuario_id   // 🔥 AHORA PUEDE VENIR DE SESIÓN O HEADER
        );
      } catch (e) {
        console.error('❌ Error guardando historial inicial:', e);
      }

      // SOCKET → TODOS los recepcionistas
      req.io
        .to('recepcion-global')
        .emit('turno-nuevo', turnoData);

      return res.status(200).json({
        message: preferenciaFinal === 'SI'
          ? `Turno preferencial asignado al módulo ${moduloFinalRecepcion}`
          : `Turno solicitado correctamente`,
        turno: turnoData
      });
    }
  );
}

router.put('/actualizar-datos-turno/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const { 
      nombre, 
      cedula, 
      estudio, 
      financiamiento, 
      preferencial, 
      modulo_estudio, 
      recepcionista_mac,
      recepcionista_id
    } = req.body;

    // 🧩 Validación
    if (
      !nombre || 
      !cedula || 
      !estudio || 
      !financiamiento || 
      preferencial === undefined || 
      !modulo_estudio || 
      !recepcionista_mac
    ) {
      return res.status(400).json({ error: 'Todos los campos son obligatorios' });
    }

    // 🧠 Verificar recepcionista activo por MAC
    const [recepCheck] = await connection.promise().query(
      `SELECT id, modulo 
       FROM equipos_activos 
       WHERE mac_address = ? 
         AND rol = 'recepcionista' 
         AND activo = 1`,
      [recepcionista_mac]
    );

    if (recepCheck.length === 0) {
      return res.status(400).json({
        error: 'El recepcionista indicado no está activo o no existe'
      });
    }

    const recepcionistaEquipoId = recepcionista_id || recepCheck[0].id;

    //Actualizar turno
    const updateQuery = `
      UPDATE turnos SET 
        nombre_cliente = ?, 
        cedula_cliente = ?, 
        estudio = ?, 
        tipo_financiamiento = ?, 
        preferencial = ?, 
        modulo_estudio = ?, 
        recepcionista_id = ?
      WHERE id = ?
    `;

    const [result] = await connection.promise().query(updateQuery, [
      nombre,
      cedula,
      estudio,
      financiamiento,
      preferencial,
      modulo_estudio,
      recepcionistaEquipoId,
      id
    ]);

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'El turno no fue encontrado' });
    }

    //Payload para frontend
    const turnoActualizado = {
      id: Number(id),
      nombre_cliente: nombre,
      cedula_cliente: cedula,
      estudio,
      tipo_financiamiento: financiamiento,
      preferencial,
      modulo_estudio,
      recepcionista_id: recepcionistaEquipoId
    };

    // SOCKET → todos los recepcionistas
    req.io
      .to('recepcion-global')
      .emit('turno-actualizado', turnoActualizado);

    res.json({
      success: true,
      message: `Turno #${id} actualizado correctamente`
    });

  } catch (err) {
    console.error('❌ Error al actualizar turno:', err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

router.delete('/eliminar-turno/:id', async (req, res) => {
  const { id } = req.params;
  console.log('📥 HEADERS USER:', req.headers['x-user-id']);

  try {

    const userId = req.headers['x-user-id'] || null;

    console.log('👤 USER ID:', userId);

    const [turno] = await connection.promise().query(
      'SELECT estado FROM turnos WHERE id = ?',
      [id]
    );

    if (turno.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Turno no encontrado'
      });
    }

    const estadoAnterior = turno[0].estado;

    await connection.promise().query(
      'DELETE FROM turnos WHERE id = ?',
      [id]
    );

    await registrarCambioEstado(
      id,
      estadoAnterior,
      'eliminado',
      userId // 🔥 AHORA SÍ LLEGA
    );

    req.io.emit('turno-eliminado', { id: Number(id) });

    res.json({
      success: true,
      message: 'Turno eliminado correctamente'
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({
      success: false,
      message: 'Error interno del servidor'
    });
  }
});
router.put('/actualizar-estado-turno/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { estado, recepcionista_id, modulo_estudio, estudio } = req.body;

    if (!estado || !recepcionista_id || !modulo_estudio || !estudio) {
      return res.status(400).json({ error: 'Faltan datos requeridos' });
    }

    // 🧠 Obtener estado actual (NUEVO)
    const [turnoActual] = await connection.promise().query(
      `SELECT estado FROM turnos WHERE id = ?`,
      [id]
    );

    if (turnoActual.length === 0) {
      return res.status(404).json({ error: 'Turno no encontrado' });
    }

    const estadoAnterior = turnoActual[0].estado;

    // Verificar recepcionista activo
    const [recepCheck] = await connection.promise().query(
      `SELECT id, modulo 
       FROM equipos_activos 
       WHERE id = ? AND rol = 'recepcionista' AND activo = 1`,
      [recepcionista_id]
    );

    if (recepCheck.length === 0) {
      return res.status(400).json({ error: 'El recepcionista no está activo o no existe' });
    }

    // 🧠 Verificar módulo estudio activo
    const [modCheck] = await connection.promise().query(
      `SELECT modulo 
       FROM equipos_activos 
       WHERE modulo = ? AND rol = ? AND activo = 1`,
      [modulo_estudio, estudio.toLowerCase()]
    );

    if (modCheck.length === 0) {
      return res.status(400).json({
        error: `El módulo ${modulo_estudio} para ${estudio} no está activo`
      });
    }

    // 🔄 Actualizar turno
    const [result] = await connection.promise().query(
      `UPDATE turnos 
       SET estado = ?, recepcionista_id = ?, modulo_estudio = ?
       WHERE id = ?`,
      [estado, recepcionista_id, modulo_estudio, id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Turno no encontrado' });
    }

    // 🧾 HISTORIAL (NUEVO)
    try {
      if (estadoAnterior !== estado) {
        const usuario_id = obtenerUsuario(req) || recepcionista_id || null;
        await registrarCambioEstado(
          id,
          estadoAnterior,
          estado,
          usuario_id
        );
      }
    } catch (e) {
      console.error('❌ Error guardando historial estado:', e);
    }

    const payload = {
      id: Number(id),
      estado,
      modulo_estudio,
      estudio
    };

    // SOCKETS SEGÚN ESTADO
    if (estado === 'pendiente') {
      req.io.to('recepcion-global').emit('turno-actualizado', payload);
    }

    if (estado === 'enviado') {
      req.io.to('recepcion-global').emit('turno-removido', { id: Number(id) });

      if (estudio.toLowerCase() === 'ecografia') {
        req.io.to(`estudio-ecografia-${modulo_estudio}`).emit('turno-enviado', payload);
      } else {
        req.io.to(`estudio-${estudio.toLowerCase()}`).emit('turno-enviado', payload);
      }
    }

    if (estado === 'recepcion') {
      req.io.to('tv-recepcion').emit('turno-llamado', payload);
    }

    if (typeof registrarHistorial === 'function') {
      await registrarHistorial(req, `Actualizó estado del turno #${id} → ${estado}`);
    }

    console.log(`🟢 Turno #${id} → estado: ${estado}`);

    res.json({ success: true, message: 'Turno actualizado correctamente' });

  } catch (err) {
    console.error('❌ Error al actualizar turno:', err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

router.put('/enviar-turno/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { modulo_estudio, estudio } = req.body;

    if (!modulo_estudio || !estudio) {
      return res.status(400).json({
        error: 'Los campos estudio y modulo_estudio son obligatorios'
      });
    }

    // 🧠 Verificar turno
    const [turnoCheck] = await connection.promise().query(
      `SELECT id, estado FROM turnos WHERE id = ?`,
      [id]
    );

    if (turnoCheck.length === 0) {
      return res.status(404).json({ error: 'El turno no existe' });
    }

    // 🆕 Guardar estado anterior
    const estadoAnterior = turnoCheck[0].estado;

    // 🧠 Verificar módulo activo
    const [modCheck] = await connection.promise().query(
      `SELECT id, modulo 
       FROM equipos_activos 
       WHERE modulo = ? AND rol = ? AND activo = 1`,
      [modulo_estudio, estudio.toLowerCase()]
    );

    if (modCheck.length === 0) {
      return res.status(400).json({
        error: `El módulo ${modulo_estudio} para ${estudio} no está activo`
      });
    }

    // 🔄 Actualizar turno
    const [result] = await connection.promise().query(
      `UPDATE turnos 
       SET estado = 'enviado', modulo_estudio = ?
       WHERE id = ?`,
      [modulo_estudio, id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'No se pudo actualizar el turno' });
    }

    // 🧾 HISTORIAL (NUEVO)
    try {
      if (estadoAnterior !== 'enviado') {
        const usuario_id = obtenerUsuario(req);
        await registrarCambioEstado(
          id,
          estadoAnterior,
          'enviado',
          usuario_id
        );
      }
    } catch (e) {
      console.error('❌ Error guardando historial envío:', e);
    }

    const payload = {
      id: Number(id),
      estado: 'enviado',
      modulo_estudio,
      estudio
    };

    // 📡 SOCKETS CORRECTOS
    // 1️⃣ Quitar de recepción
    req.io
      .to('recepcion-global')
      .emit('turno-removido', { id: Number(id) });

    // 2️⃣ Enviar al estudio correcto
    if (estudio.toLowerCase() === 'ecografia') {
      req.io
        .to(`estudio-ecografia-${modulo_estudio}`)
        .emit('turno-enviado', payload);
    } else {
      req.io
        .to(`estudio-${estudio.toLowerCase()}`)
        .emit('turno-enviado', payload);
    }

    // 🧾 Historial (log existente tuyo)
    if (typeof registrarHistorial === 'function') {
      await registrarHistorial(
        req,
        `Envió turno #${id} a ${estudio} módulo ${modulo_estudio}`
      );
    }

    console.log(`🟢 Turno #${id} → enviado a ${estudio} (${modulo_estudio})`);

    res.json({
      success: true,
      message: `Turno enviado correctamente al módulo ${modulo_estudio}`
    });

  } catch (err) {
    console.error('❌ Error al enviar turno:', err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

router.get('/ultimos-cuatro/:estudio/:modulo_estudio', async (req, res) => {
  try {
    const { estudio, modulo_estudio } = req.params;

    if (!modulo_estudio || !estudio) {
      return res.status(400).json({ error: 'Los parámetros estudio y modulo_estudio son obligatorios' });
    }

    // 🧠 Verificar que el módulo esté activo con el rol correcto
    const [modCheck] = await connection.promise().query(
      `SELECT id, estudio, modulo, activo 
       FROM equipos_activos 
       WHERE modulo = ? AND rol = ? AND activo = 1`,
      [modulo_estudio, estudio.toLowerCase()]
    );

    if (modCheck.length === 0) {
      return res.status(400).json({
        error: `El módulo ${modulo_estudio} para ${estudio} no está activo o no existe`
      });
    }

    // 🧩 Obtener los últimos 4 turnos confirmados de ese estudio y módulo
    const [results] = await connection.promise().query(
      `SELECT id, nombre_cliente, estudio, tipo_financiamiento, preferencial, estado, modulo_estudio, fecha_hora
       FROM turnos
       WHERE estudio = ? AND modulo_estudio = ? AND estado = 'confirmado'
       ORDER BY fecha_hora DESC
       LIMIT 4`,
      [estudio, modulo_estudio]
    );

    // 📜 Registrar historial (si aplica)
    if (typeof registrarHistorial === 'function') {
      await registrarHistorial(req, `Consultó los últimos 4 turnos del estudio ${estudio} (módulo ${modulo_estudio})`);
    }

    console.log(`📋 Últimos 4 turnos de ${estudio} - módulo ${modulo_estudio}`);
    res.json(results);

  } catch (err) {
    console.error('❌ Error al obtener los últimos cuatro turnos:', err);
    res.status(500).json({ error: 'Error interno al obtener los turnos' });
  }
});


router.delete('/eliminar-turnos-viejos/:estudio/:modulo_estudio', async (req, res) => {
  try {
    const { estudio, modulo_estudio } = req.params;

    if (!estudio || !modulo_estudio) {
      return res.status(400).json({ error: 'Los parámetros estudio y modulo_estudio son obligatorios' });
    }

    // 🧠 Verificar que el módulo esté activo según el rol correcto
    const [modCheck] = await connection.promise().query(
      `SELECT id, estudio, modulo, activo 
       FROM equipos_activos 
       WHERE modulo = ? AND rol = ? AND activo = 1`,
      [modulo_estudio, estudio.toLowerCase()]
    );

    if (modCheck.length === 0) {
      return res.status(400).json({
        error: `El módulo ${modulo_estudio} para ${estudio} no está activo o no existe.`,
      });
    }

    // 🧩 Eliminar turnos más antiguos dejando los 4 más recientes
    const deleteQuery = `
      DELETE FROM turnos
      WHERE id NOT IN (
        SELECT id FROM (
          SELECT id
          FROM turnos
          WHERE estudio = ? AND modulo_estudio = ? AND estado = 'enviado'
          ORDER BY fecha_hora DESC
          LIMIT 4
        ) AS subquery
      )
      AND estudio = ? AND modulo_estudio = ? AND estado = 'enviado'
    `;

    const [result] = await connection.promise().query(deleteQuery, [
      estudio,
      modulo_estudio,
      estudio,
      modulo_estudio,
    ]);

    // 📜 Registrar en historial (opcional)
    if (typeof registrarHistorial === 'function') {
      await registrarHistorial(req, `Eliminó turnos antiguos del estudio ${estudio} (módulo ${modulo_estudio})`);
    }

    console.log(`🧹 Turnos antiguos eliminados para ${estudio} - módulo ${modulo_estudio}. Filas afectadas: ${result.affectedRows}`);

    res.json({
      success: true,
      message: `Turnos antiguos eliminados correctamente (${result.affectedRows} registros eliminados).`
    });

  } catch (err) {
    console.error('❌ Error al eliminar turnos viejos:', err);
    res.status(500).json({ error: 'Error interno al eliminar turnos viejos' });
  }
});


router.get('/ultimos-turnos', (req, res) => {
  const query = `
    SELECT * FROM turnos 
    WHERE estado IN ('pendiente', 'en_estudio')
    ORDER BY fecha_hora DESC
    LIMIT 4`;

  connection.query(query, (err, results) => {
    if (err) {
      console.error('Error al obtener los turnos:', err);
      return res.status(500).json({ error: 'Error al obtener los turnos' });
    }
    res.json(results);
  });
});

router.put('/llamar-turno-estudio/:estudio/:id', async (req, res) => {
  try {
    const { id, estudio } = req.params;
    const { modulo_estudio } = req.body;

    if (!modulo_estudio || !estudio) {
      return res.status(400).json({
        error: 'Los campos estudio y modulo_estudio son obligatorios'
      });
    }

    // 🧠 Verificar turno
    const [turnoCheck] = await connection.promise().query(
      `SELECT id, estado FROM turnos WHERE id = ?`,
      [id]
    );

    if (turnoCheck.length === 0) {
      return res.status(404).json({ error: 'El turno no existe' });
    }

    // 🆕 Estado anterior
    const estadoAnterior = turnoCheck[0].estado;

    // 🧩 Verificar módulo activo del estudio
    const [modCheck] = await connection.promise().query(
      `SELECT id, modulo 
       FROM equipos_activos 
       WHERE modulo = ? AND rol = ? AND activo = 1`,
      [modulo_estudio, estudio.toLowerCase()]
    );

    if (modCheck.length === 0) {
      return res.status(400).json({
        error: `El módulo ${modulo_estudio} del estudio ${estudio} no está activo`
      });
    }

    // 🔄 Actualizar estado → LLAMADO
    const [result] = await connection.promise().query(
      `UPDATE turnos 
       SET estado = 'llamado'
       WHERE id = ?`,
      [id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'No se pudo actualizar el turno' });
    }

    // 🧾 HISTORIAL (NUEVO)
    try {
      if (estadoAnterior !== 'llamado') {
        const usuario_id = obtenerUsuario(req);
        await registrarCambioEstado(
          id,
          estadoAnterior,
          'llamado',
          usuario_id
        );
      }
    } catch (e) {
      console.error('❌ Error guardando historial llamado:', e);
    }

    const payload = {
      id: Number(id),
      estudio,
      modulo_estudio,
      estado: 'llamado'
    };

    // 📡 1️⃣ Enviar a TV de recepción
    req.io
      .to('tv-recepcion')
      .emit('turno-llamado', payload);

    // 📡 2️⃣ Mantener en pantalla del doctor (solo refresco)
    if (estudio.toLowerCase() === 'ecografia') {
      req.io
        .to(`estudio-ecografia-${modulo_estudio}`)
        .emit('turno-actualizado', payload);
    } else {
      req.io
        .to(`estudio-${estudio.toLowerCase()}`)
        .emit('turno-actualizado', payload);
    }

    // 🧾 Historial (tu log actual)
    if (typeof registrarHistorial === 'function') {
      await registrarHistorial(
        req,
        `El estudio ${estudio} módulo ${modulo_estudio} llamó el turno #${id}`
      );
    }

    console.log(`📢 Turno #${id} llamado por ${estudio} (${modulo_estudio})`);

    res.json({
      success: true,
      message: `Turno #${id} llamado correctamente`
    });

  } catch (err) {
    console.error('❌ Error al llamar turno desde estudio:', err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

router.put('/llamar-turno/:estudio/:id', async (req, res) => {
  try {
    const { id, estudio } = req.params;
    const { modulo_estudio } = req.body;

    console.log('🔥 ENTRÓ A LLAMAR TURNO', { id, estudio, modulo_estudio });

    if (!modulo_estudio || !estudio) {
      return res.status(400).json({
        error: 'estudio y modulo_estudio son obligatorios'
      });
    }

    // 🧠 Verificar turno
    const [turnoRows] = await connection.promise().query(
      `SELECT id, nombre_cliente, estado
       FROM turnos
       WHERE id = ?`,
      [id]
    );

    if (turnoRows.length === 0) {
      return res.status(404).json({ error: 'El turno no existe' });
    }

    // 🆕 Estado anterior
    const estadoAnterior = turnoRows[0].estado;

    // 🧩 Verificar que el módulo del estudio esté activo
    const [modCheck] = await connection.promise().query(
      `SELECT id
       FROM equipos_activos
       WHERE modulo = ?
         AND rol = ?
         AND activo = 1`,
      [modulo_estudio, estudio.toLowerCase()]
    );

    if (modCheck.length === 0) {
      return res.status(400).json({
        error: `El módulo ${modulo_estudio} del estudio ${estudio} no está activo`
      });
    }

    // 🔄 Cambiar estado 
    const [result] = await connection.promise().query(
      `UPDATE turnos
      SET estado = 
        CASE 
          WHEN estado = 'enviado' THEN 'en_estudio'
          ELSE estado
        END
      WHERE id = ? AND estado IN ('enviado','en_estudio')`,
      [id]
    );

    if (result.affectedRows === 0) {
      return res.status(400).json({ error: 'No se pudo confirmar el turno' });
    }

    // 🧾 Obtener turno actualizado
    const [updated] = await connection.promise().query(
      `SELECT id, nombre_cliente, estudio, estado, modulo_estudio, fecha_hora
      FROM turnos
      WHERE id = ?`,
      [id]
    );

    const turnoData = updated[0];

    // 🧾 HISTORIAL (NUEVO)
    try {
      if (estadoAnterior !== turnoData.estado) {
        const usuario_id = obtenerUsuario(req);
        await registrarCambioEstado(
          id,
          estadoAnterior,
          turnoData.estado,
          usuario_id
        );
      }
    } catch (e) {
      console.error('❌ Error guardando historial confirmar:', e);
    }

    // SOCKETS
    if (req.io) {
      // 🔹 Estudio correspondiente
      req.io
        .to(`estudio-${estudio.toLowerCase()}-${modulo_estudio}`)
        .emit('turno-confirmado', turnoData);

      // 🔹 TV
      req.io
        .to('tv-recepcion')
        .emit('turno-confirmado', turnoData);
    }

    console.log(
      `✅ Turno #${id} confirmado por ${estudio} módulo ${modulo_estudio}`
    );

    res.json({
      success: true,
      message: 'Turno confirmado correctamente',
      turno: turnoData
    });

  } catch (error) {
    console.error('❌ Error al confirmar turno desde estudio:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});



router.get('/turnos-pendientes', async (req, res) => {
  try {
    const [rows] = await connection.promise().query(`
      SELECT *
      FROM turnos
      WHERE estado = 'pendiente'
      ORDER BY fecha_hora DESC
    `);

    res.json(rows);

  } catch (error) {
    console.error('❌ Error al obtener turnos pendientes:', error);
    res.status(500).json({
      error: 'Error interno del servidor'
    });
  }
});

// Ruta para obtener solo los turnos llamados (para "turnos.html")
router.get('/turnos-llamados', async (req, res) => {
  try {
    const [turnos] = await connection.promise().query(`
      SELECT *
      FROM turnos
      WHERE estado IN ('recepcion', 'Llamado', 'en_estudio')
      ORDER BY actualizado_en ASC
    `);

    res.json(turnos);
  } catch (error) {
    console.error('Error al obtener turnos llamados:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});


router.put('/turnos/enviar-al-estudio/:id', async (req, res) => {
  try {
    const { id } = req.params;

    // 🧠 Obtener información del turno
    const [turnoRows] = await connection.promise().query(
      'SELECT id, estudio, tipo_financiamiento, estado FROM turnos WHERE id = ?',
      [id]
    );

    if (turnoRows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Turno no encontrado',
      });
    }

    const turno = turnoRows[0];
    const estadoAnterior = turno.estado; // 🆕

    // 🔥 CASO AGENDAMIENTO
    if (turno.tipo_financiamiento === 'AGENDAMIENTO') {

      await connection.promise().query(
        `UPDATE turnos 
        SET estado = 'completado'
        WHERE id = ?`,
        [id]
      );

      // 🧾 HISTORIAL (NUEVO)
      try {
        if (estadoAnterior !== 'completado') {
          const usuario_id = obtenerUsuario(req);
          await registrarCambioEstado(
            id,
            estadoAnterior,
            'completado',
            usuario_id
          );
        }
      } catch (e) {
        console.error('❌ Error historial agendamiento:', e);
      }

      req.io.to('recepcion-global').emit('turno-enviado-estudio', {
        id: Number(id),
        estado: 'completado',
      });

      if (typeof registrarHistorial === 'function') {
        await registrarHistorial(
          req,
          `Turno #${id} completado automáticamente por AGENDAMIENTO`
        );
      }

      console.log(`✅ Turno #${id} completado automáticamente (AGENDAMIENTO)`);

      return res.json({
        success: true,
        message: 'Turno completado automáticamente por agendamiento',
        estado: 'completado',
      });
    }

    let nuevoModulo = null;

    // 🔍 Módulos activos para el estudio
    const [modulosActivos] = await connection.promise().query(
      `SELECT modulo 
       FROM equipos_activos 
       WHERE rol = ? AND activo = 1
       ORDER BY modulo ASC`,
      [turno.estudio.toLowerCase()]
    );

    if (modulosActivos.length === 0) {
      return res.status(400).json({
        success: false,
        message: `No hay módulos activos para ${turno.estudio}`,
      });
    }

    // 🔄 Rotación de módulos
    if (modulosActivos.length === 1) {
      nuevoModulo = modulosActivos[0].modulo;
    } else {
      const [ultimoTurno] = await connection.promise().query(
        `SELECT modulo_estudio 
         FROM turnos 
         WHERE estudio = ? AND modulo_estudio IS NOT NULL
         ORDER BY id DESC 
         LIMIT 1`,
        [turno.estudio]
      );

      if (
        ultimoTurno.length > 0 &&
        modulosActivos.some(m => m.modulo === ultimoTurno[0].modulo_estudio)
      ) {
        const index = modulosActivos.findIndex(
          m => m.modulo === ultimoTurno[0].modulo_estudio
        );
        nuevoModulo = modulosActivos[(index + 1) % modulosActivos.length].modulo;
      } else {
        nuevoModulo = modulosActivos[0].modulo;
      }
    }

    const [turnoActual] = await connection.promise().query(
      'SELECT modulo_estudio FROM turnos WHERE id = ?',
      [id]
    );

    const moduloActual = turnoActual[0]?.modulo_estudio;

    // 🔧 Actualizar turno
    await connection.promise().query(
      `UPDATE turnos 
       SET estado = 'enviado', modulo_estudio = ?
       WHERE id = ?`,
      [nuevoModulo, id]
    );

    // 🧾 HISTORIAL (NUEVO)
    try {
      if (estadoAnterior !== 'enviado') {
        const usuario_id = obtenerUsuario(req);
        await registrarCambioEstado(
          id,
          estadoAnterior,
          'enviado',
          usuario_id
        );
      }
    } catch (e) {
      console.error('❌ Error historial envío estudio:', e);
    }

    // 📡 Emitir socket SOLO al estudio correcto
    req.io.to('recepcion-global').emit('turno-enviado-estudio', {
      id: Number(id),
      estado: 'enviado',
      modulo_estudio: nuevoModulo,
    });

    req.io
      .to(`estudio-${turno.estudio.toLowerCase()}`)
      .emit('turno-enviado-estudio', {
        id: Number(id),
        estado: 'enviado',
        modulo_estudio: nuevoModulo,
      });

    // 🧾 Historial (tu log)
    if (typeof registrarHistorial === 'function') {
      await registrarHistorial(
        req,
        `Turno #${id} enviado a ${turno.estudio} (módulo ${nuevoModulo})`
      );
    }

    // Historial de estado con ID de usuario fiable
    const usuario_id_enviar = obtenerUsuario(req);
    await registrarCambioEstado(
      id,
      estadoAnterior,
      'enviado',
      usuario_id_enviar
    );

    console.log(`📤 Turno #${id} → ${turno.estudio} → módulo ${nuevoModulo}`);

    res.json({
      success: true,
      message: `Turno enviado correctamente al módulo ${nuevoModulo}`,
      modulo_asignado: nuevoModulo,
    });

  } catch (error) {
    console.error('❌ Error al enviar turno al estudio:', error);
    res.status(500).json({
      success: false,
      message: 'Error interno del servidor',
    });
  }
});


router.put('/turnos/llamar/:id', async (req, res) => {
  const { id } = req.params;
  const { mac_address, modulo_estudio } = req.body;
  console.log('📥 HEADERS:', req.headers);
  console.log('📥 SESSION:', req.session);
  console.log('📥 SESSION USER:', req.session?.user);
  const usuarioId = obtenerUsuario(req);
  console.log('👤 USER RESUELTO:', usuarioId);

  try {
    // 🧩 Validación
    if (!mac_address || !modulo_estudio) {
      return res.status(400).json({
        success: false,
        message: 'Faltan datos obligatorios (mac_address o modulo_estudio)',
      });
    }

    // 🧠 Recepcionista activo por MAC
    const [equipos] = await connection.promise().query(
      `SELECT id, modulo 
       FROM equipos_activos
       WHERE mac_address = ?
         AND rol = 'recepcionista'
         AND activo = 1`,
      [mac_address]
    );

    if (equipos.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'No se encontró un recepcionista activo con esa MAC',
      });
    }

    const recepcionista = equipos[0];

    // 🧠 Verificar turno
    const [turnos] = await connection.promise().query(
      `SELECT id FROM turnos WHERE id = ?`,
      [id]
    );

    if (turnos.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Turno no encontrado',
      });
    }

    // 🔹 OBTENER ESTADO ANTERIOR (NUEVO)
    const [turnoAntes] = await connection.promise().query(
      `SELECT estado FROM turnos WHERE id = ?`,
      [id]
    );

    const estadoAnterior = turnoAntes[0]?.estado;

   // 🔄 Actualizar turno
await connection.promise().query(
  `UPDATE turnos
   SET estado = 'Llamado',
       recepcionista_modulo = ?,
       modulo_estudio = ?
   WHERE id = ?`,
  [
    recepcionista.modulo,
    modulo_estudio.toUpperCase(),
    id,
  ]
);

// 🔹 REGISTRAR CAMBIO DE ESTADO (NUEVO)
if (estadoAnterior !== 'Llamado') {
  const usuario_id = obtenerUsuario(req);
  await registrarCambioEstado(
    id,
    estadoAnterior,
    'Llamado',
    usuario_id
  );
}

// 📡 SOCKETS
if (req.io) {

  req.io
    .to(`recepcion-${recepcionista.modulo}`)
    .emit('turno-llamado', {
      id,
      recepcionista_modulo: recepcionista.modulo,
    });

  req.io.emit('turno-ocultar', {
    id,
    except: recepcionista.modulo,
  });

  req.io
    .to('tv-recepcion')
    .emit('turno-llamado', {
      id: Number(id),
      estado: 'Llamado',
      modulo: recepcionista.modulo,
    });

    }

    console.log(
      `📢 Turno #${id} llamado por recepción módulo ${recepcionista.modulo}`
    );

    res.json({
      success: true,
      message: `Turno #${id} llamado correctamente`,
    });

  } catch (error) {
    console.error('❌ Error al llamar turno:', error);
    res.status(500).json({
      success: false,
      message: 'Error interno del servidor',
    });
  }
});


//Eliminar
router.delete('/turnos/eliminar/:id', async (req, res) => {
  const { id } = req.params;

  try {
    // 🧠 Obtener info del turno
    const [rows] = await connection.promise().query(
      `SELECT id, estudio, modulo_estudio, recepcionista_modulo, estado
       FROM turnos WHERE id = ?`,
      [id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Turno no encontrado' });
    }

    const turno = rows[0];
    const estadoAnterior = turno.estado;

    // 🔹 CAMBIO: en vez de DELETE → UPDATE
    await connection.promise().query(
      `UPDATE turnos SET estado = 'desactivado' WHERE id = ?`,
      [id]
    );

    // 🔹 Registrar historial
    const usuario_id_eliminar = obtenerUsuario(req);
    await registrarCambioEstado(id, estadoAnterior, 'desactivado', usuario_id_eliminar);

    // 📡 SOCKETS (igual que antes)
    if (req.io) {

      req.io.emit('turno-eliminado', {
        id,
        origen: 'recepcion',
      });

      if (turno.modulo_estudio) {
        req.io
          .to(`estudio-${turno.estudio.toLowerCase()}-${turno.modulo_estudio}`)
          .emit('turno-eliminado', {
            id,
            origen: 'estudio',
          });
      }

      req.io
        .to('tv-recepcion')
        .emit('turno-eliminado', {
          id,
          origen: 'tv',
        });
    }

    console.log(`🗑️ Turno #${id} desactivado (soft delete)`);

    res.json({ success: true });

  } catch (error) {
    console.error('❌ Error al desactivar turno:', error);
    res.status(500).json({ success: false });
  }
});



router.put('/turnos/cerrar/:id', async (req, res) => {
  const { id } = req.params;

  try {
    // 🧠 Obtener info del turno
    const [rows] = await connection.promise().query(
      `SELECT id, estudio, modulo_estudio
       FROM turnos
       WHERE id = ?`,
      [id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Turno no encontrado' });
    }

    const turno = rows[0];

    // 🔹 OBTENER ESTADO ANTERIOR (NUEVO)
    const [turnoAntes] = await connection.promise().query(
      `SELECT estado FROM turnos WHERE id = ?`,
      [id]
    );

    const estadoAnterior = turnoAntes[0]?.estado;

    // ✅ Actualizar estado
    await connection.promise().query(
      `UPDATE turnos
       SET estado = 'completado'
       WHERE id = ?`,
      [id]
    );

    // 🔹 REGISTRAR CAMBIO DE ESTADO (NUEVO)
    if (estadoAnterior !== 'completado') {
      const usuario_id_cerrar = obtenerUsuario(req);
      await registrarCambioEstado(id, estadoAnterior, 'completado', usuario_id_cerrar);
    }

    // 📡 SOCKETS
    if (req.io) {

      // 🔹 Recepción (todos)
      req.io.emit('turno-cerrado', {
        id,
        origen: 'recepcion',
      });

      // 🔹 Estudio correspondiente
      if (turno.modulo_estudio) {
        req.io
          .to(`estudio-${turno.estudio.toLowerCase()}-${turno.modulo_estudio}`)
          .emit('turno-cerrado', {
            id,
            origen: 'estudio',
          });
      }

      // 🔹 TV
      req.io
        .to('tv-recepcion')
        .emit('turno-cerrado', {
          id,
          origen: 'tv',
        });
    }

    console.log(`✅ Turno #${id} cerrado correctamente`);

    res.json({ success: true });

  } catch (error) {
    console.error('❌ Error al cerrar turno:', error);
    res.status(500).json({ success: false });
  }
});



let recepcionistaActual = 1; // Variable para asignación rotativa

router.get('/turnos-recepcion/:recepcionista', (req, res) => {
  const { recepcionista } = req.params;

  const query = `
    SELECT * FROM turnos
    WHERE recepcionista_id = ? AND estado IN ('pendiente', 'recepcion')`;

  connection.query(query, [recepcionista], (err, results) => {
    if (err) {
      console.error('Error al obtener los turnos del recepcionista:', err);
      return res.status(500).json({ error: 'Error al obtener los turnos del recepcionista' });
    }
    res.json(results);
  });
});

router.get('/turnos-pendientes/ecografia/:modulo', async (req, res) => {
  const { modulo } = req.params;

  try {
    const [rows] = await connection.promise().query(
      `SELECT *
       FROM turnos
       WHERE estudio = 'Ecografía'
         AND estado IN ('en_estudio', 'enviado')
         AND modulo_estudio = ?
       ORDER BY fecha_hora ASC`,
      [modulo.toUpperCase()]
    );

    res.json(rows);
  } catch (error) {
    console.error('❌ Error listando turnos ecografía:', error);
    res.status(500).json({ error: 'Error interno' });
  }
});


//Mamografía
router.get('/turnos-pendientes/mamografia/:modulo', async (req, res) => {
  const { modulo } = req.params;

  try {
    const [rows] = await connection.promise().query(
      `SELECT *
       FROM turnos
       WHERE estudio = 'Mamografía'
         AND estado IN ('en_estudio', 'enviado')
         AND modulo_estudio = ?
       ORDER BY fecha_hora ASC`,
      [modulo.toUpperCase()]
    );

    res.json(rows);
  } catch (error) {
    console.error('❌ Error Mamografía:', error);
    res.status(500).json({ error: 'Error al cargar turnos de Mamografía' });
  }
});

router.get('/turnos-pendientes/servicios/:modulo', async (req, res) => {
  const { modulo } = req.params;

  try {
    const [rows] = await connection.promise().query(
      `SELECT *
       FROM turnos
       WHERE estudio IN ('Mamografía', 'Osteodensitometría', 'Radiografía')
         AND estado IN ('en_estudio', 'enviado')
         AND modulo_estudio = ?
       ORDER BY fecha_hora ASC`,
      [modulo.toUpperCase()]
    );

    res.json(rows);
  } catch (error) {
    console.error('❌ Error Mamografía:', error);
    res.status(500).json({ error: 'Error al cargar turnos de Mamografía' });
  }
});


//Radiografía
router.get('/turnos-pendientes/radiografia/:modulo', async (req, res) => {
  const { modulo } = req.params;

  try {
    const [rows] = await connection.promise().query(
      `
      SELECT *
      FROM turnos
      WHERE estudio = 'Radiografía'
        AND modulo_estudio = ?
        AND estado IN ('en_estudio', 'enviado')
      ORDER BY fecha_hora DESC
      `,
      [modulo]
    );

    res.json(rows);
  } catch (error) {
    console.error('🔥 ERROR SQL:', error); // 👈 ESTO
    res.status(500).json({
      success: false,
      message: error.message // 👈 ESTO
    });
  }
});

//Osteodensitometría
router.get('/turnos-pendientes/osteodensitometria/:modulo', async (req, res) => {
  const { modulo } = req.params;

  try {
    const [rows] = await connection.promise().query(
      `SELECT *
       FROM turnos
       WHERE estudio = 'Osteodensitometría'
         AND estado IN ('en_estudio', 'enviado')
         AND modulo_estudio = ?
       ORDER BY fecha_hora ASC`,
      [modulo.toUpperCase()]
    );

    res.json(rows);
  } catch (error) {
    console.error('❌ Error Osteodensitometría:', error);
    res.status(500).json({ error: 'Error al cargar turnos de Osteodensitometría' });
  }
});

router.get('/recepcionistas-activos', async (req, res) => {
  try {
    const [rows] = await connection.promise().query(
      `SELECT modulo 
       FROM equipos_activos
       WHERE rol = 'recepcionista' AND activo = 1
       ORDER BY modulo`
    );

    // Convertimos A,B,C,D → 1,2,3,4
    const recepcionistas = rows.map(r => r.modulo.charCodeAt(0) - 64);

    res.json(recepcionistas);
  } catch (error) {
    console.error(error);
    res.status(500).json([]);
  }
});

router.get('/turnos-recepcion', async (req, res) => {
  try {
    const [turnos] = await connection.promise().query(`
      SELECT
        id,
        nombre_cliente,
        cedula_cliente,
        estudio,
        estado,
        tipo_financiamiento,
        preferencial,
        modulo_estudio,
        recepcionista_id,
        DATE_FORMAT(fecha_hora, '%Y-%m-%d %H:%i:%s') AS fecha_hora
      FROM turnos
      WHERE estado IN ('pendiente', 'llamado', 'recepcion')
      ORDER BY fecha_hora ASC, id ASC
    `);

    res.json(turnos);
  } catch (error) {
    console.error('❌ Error al obtener turnos de recepción:', error);
    res.status(500).json({
      success: false,
      message: 'Error al obtener los turnos de recepción',
    });
  }
});

router.get('/tv/turnos-activos', async (req, res) => {
  try {
    const [turnos] = await connection.promise().query(`
      SELECT 
        id,
        nombre_cliente,
        estado,
        estudio,
        recepcionista_modulo,
        modulo_estudio,
        fecha_hora
      FROM turnos
      WHERE estado IN ('Llamado', 'en_estudio')
      ORDER BY fecha_hora ASC
    `);

    res.json(turnos);
  } catch (error) {
    console.error('❌ Error obteniendo turnos TV:', error);
    res.status(500).json({ message: 'Error interno' });
  }
});

module.exports = router;