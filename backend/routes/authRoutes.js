const express = require('express');
const router = express.Router();
const connection = require('../config/db');


// LOGIN

router.post('/login', async (req, res) => {
  const { usuario, password, mac_address } = req.body;

  if (!usuario || !password || !mac_address) {
    return res.status(400).json({
      success: false,
      message: 'Faltan datos (usuario, password o mac_address)',
    });
  }

  try {
    // Validar usuario
    const [users] = await connection.promise().query(
      'SELECT * FROM usuarios WHERE usuario = ? AND password = ?',
      [usuario, password]
    );

    if (users.length === 0) {
      return res.json({ success: false, message: 'Usuario o contraseña incorrectos' });
    }

    const user = users[0];

    // Forzar cambio de credenciales
    if (user.Firts_Log === null) {
      return res.json({
        success: true,
        primerLogin: true,
        id: user.id,
        message: 'Debe cambiar sus credenciales antes de continuar.',
      });
    }

    // Obtener equipo por MAC
    const [equipos] = await connection.promise().query(
      `SELECT rol, modulo, estudio, activo
       FROM equipos_activos
       WHERE mac_address = ?
       LIMIT 1`,
      [mac_address]
    );

    if (equipos.length === 0) {
      return res.json({
        success: false,
        message: '⚠️ Este equipo no está registrado.',
      });
    }

    const equipo = equipos[0];

    if (equipo.activo !== 1) {
      return res.json({
        success: false,
        message: '⚠️ Este equipo está inactivo.',
      });
    }

    // Redirección SOLO por el ROL DEL EQUIPO
    let redirectPage = '';

    switch (equipo.rol.toLowerCase()) {
      case 'admin':
        redirectPage = '/admin';
        break;

      case 'recepcionista':
        redirectPage = `/recepcionista${equipo.modulo.toUpperCase()}`;
        break;

      case 'ecografia':
        redirectPage = `/ecografia${equipo.modulo.toUpperCase()}`;
        break;

      case 'radiografia':
        redirectPage = '/radiografia';
        break;

      case 'mamografia':
        redirectPage = '/mamografia';
        break;

      case 'osteodensitometria':
        redirectPage = '/osteodensitometria';
        break;
      
      case 'serviciosmultiples':
        redirectPage = '/serviciosmultiples';
        break;

      default:
        return res.json({
          success: false,
          message: 'Rol de equipo no reconocido',
        });
    }

    // Crear sesión 
    req.session.user = {
      id: user.id,
      usuario: user.usuario,
      equipoRol: equipo.rol,
      equipoModulo: equipo.modulo,
      estudio: equipo.estudio,
      macAddress: mac_address,
    };

    req.session.loginTime = new Date().toISOString();

    // Respuesta al frontend (MISMO MODELO)
    res.json({
      success: true,
      id: user.id,
      usuario: user.usuario,

      rolEquipo: equipo.rol,
      moduloEquipo: equipo.modulo,
      estudio: equipo.estudio,

      redirectPage,
    });

  } catch (error) {
    console.error('❌ Error en login:', error);
    res.status(500).json({ success: false, message: 'Error interno del servidor' });
  }
});

// CAMBIO DE CREDENCIALES (obligatorio en primer inicio)

router.post('/cambiar-credenciales', async (req, res) => {
  console.log('📥 Datos recibidos en cambio de credenciales:', req.body);

  const { id, nuevoUsuario, nuevaPassword } = req.body;

  if (!id || !nuevoUsuario || !nuevaPassword) {
    return res.status(400).json({ success: false, message: 'Faltan datos' });
  }

  if (nuevoUsuario.length > 8) {
    return res.status(400).json({
      success: false,
      message: 'El nombre de usuario no puede tener más de 8 caracteres.',
    });
  }

  const passwordRegex = /^(?=.*[A-Z])(?=.*[\/%#@])[A-Za-z\d\/%#@]{6,10}$/;
  if (!passwordRegex.test(nuevaPassword)) {
    return res.status(400).json({
      success: false,
      message:
        'La contraseña debe tener entre 6 y 10 caracteres, incluir una mayúscula y un carácter especial (/ % # @).',
    });
  }

  try {
    const [existe] = await connection.promise().query(
      'SELECT id FROM usuarios WHERE usuario = ?',
      [nuevoUsuario]
    );
    if (existe.length > 0) {
      return res.status(400).json({ success: false, message: 'El nombre de usuario ya está en uso.' });
    }

    // ✅ Marca la fecha de cambio de credenciales en Firts_Log
    await connection.promise().query(
      'UPDATE usuarios SET usuario = ?, password = ?, Firts_Log = NOW() WHERE id = ?',
      [nuevoUsuario, nuevaPassword, id]
    );

    res.json({
      success: true,
      message: 'Credenciales actualizadas correctamente. Por favor, vuelve a iniciar sesión.',
    });
  } catch (error) {
    console.error('Error al cambiar credenciales:', error);
    res.status(500).json({ success: false, message: 'Error en el servidor.' });
  }
});

// LOGOUT

router.post('/logout', async (req, res) => {
  if (!req.session || !req.session.user) {
    return res.json({ success: false, message: 'No hay sesión activa.' });
  }

  const { usuario, macAddress } = req.session.user;
  const logoutDate = new Date();

  try {
    // 1️⃣ Log de sesión
    await connection.promise().query(
      `INSERT INTO logs_sesiones (usuario, hora_ingreso, hora_salida)
       VALUES (?, ?, ?)`,
      [usuario, req.session.loginTime, logoutDate]
    );

    // 2️⃣ Marcar SOLO este equipo como inactivo
    await connection.promise().query(
      `UPDATE equipos_activos
       SET activo = 0, ultima_conexion = NOW()
       WHERE mac_address = ?`,
      [macAddress]
    );

    // 3️⃣ Destruir sesión
    req.session.destroy(err => {
      if (err) {
        return res.status(500).json({
          success: false,
          message: 'Error al cerrar sesión',
        });
      }

      res.json({
        success: true,
        message: 'Sesión cerrada correctamente',
      });
    });

  } catch (error) {
    console.error('❌ Error en logout:', error);
    res.status(500).json({ success: false, message: 'Error interno al cerrar sesión.' });
  }
});


module.exports = router;
