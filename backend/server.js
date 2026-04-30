const http = require('http');
const { Server } = require('socket.io');
const app = require('./app');

const server = http.createServer(app);

// ============================
// SOCKET.IO
// ============================
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
});

// Namespace /api
const apiNamespace = io.of('/api');
app.set('io', apiNamespace);

// ============================
// ESTADO GLOBAL (MEMORIA)
// ============================
const estadoActual = {
  turno: null,
  modulo: null,
  estudio: null,
};

// ============================
// CONEXIONES
// ============================
apiNamespace.on('connection', (socket) => {
  console.log('🔌 Cliente conectado a /api:', socket.id);

  socket.on('join', ({ tipo, estudio, modulo }) => {
    let room = null;

    if (tipo === 'tv') {
      room = 'tv-recepcion';
    }

    if (tipo === 'recepcion' && modulo) {
      room = `recepcion-${modulo}`;
    }

    if (tipo === 'recepcion-global') {
      room = 'recepcion-global';
    }

    if (tipo === 'estudio' && estudio && modulo) {
      const estudioLimpio = estudio
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      room = `estudio-${estudioLimpio}-${modulo}`;
    }

    if (!room) {
      socket.emit('join_error', { tipo, estudio, modulo });
      console.warn(`⚠️ Join inválido:`, { tipo, estudio, modulo });
      return;
    }

    socket.join(room);

    console.log(`📥 ${socket.id} unido a ${room}`);
    console.log('📦 Rooms actuales:', [...socket.rooms]);

    // 🔁 Confirmación al cliente
    socket.emit('join_ok', { room });

    // 🔄 Enviar estado actual al reconectar
    socket.emit('estado_actual', estadoActual);
  });

  // ----------------------------
  // PEDIR ESTADO (manual)
  // ----------------------------
  socket.on('pedir_estado', () => {
    socket.emit('estado_actual', estadoActual);
  });

  // ----------------------------
  // DESCONEXIÓN
  // ----------------------------
  socket.on('disconnect', (reason) => {
    console.log('❌ Cliente desconectado:', socket.id, reason);
  });
});

// ============================
// EJEMPLO: EMITIR NUEVO TURNO
// (llámalo desde tus routes)
// ============================
function emitirNuevoTurno({ turno, modulo, estudio }) {
  estadoActual.turno = turno;
  estadoActual.modulo = modulo;
  estadoActual.estudio = estudio;

  // TV
  apiNamespace.to('tv-recepcion').emit('nuevo_turno', estadoActual);

  // Recepción del módulo
  if (modulo) {
    apiNamespace.to(`recepcion-${modulo}`).emit('nuevo_turno', estadoActual);
  }

  console.log('📢 Nuevo turno emitido:', estadoActual);
}

// Exportar por si lo necesitas en rutas
module.exports = { server, emitirNuevoTurno };

// ============================
// SERVER HTTP
// ============================
server.listen(3000, () => {
  console.log('🚀 Servidor corriendo en http://192.168.80.80:3000');
});
