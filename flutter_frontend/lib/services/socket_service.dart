import 'package:socket_io_client/socket_io_client.dart' as IO;

class SocketService {
  static final SocketService _instance = SocketService._internal();
  factory SocketService() => _instance;
  SocketService._internal();

  IO.Socket? socket;

  // Guardamos contexto para reconectar bien
  String? _rol;
  String? _modulo;
  String? _estudio;

  void initSocket(
    String serverUrl, {
    String? rol,
    String? modulo,
    String? estudio,
  }) {
    if (socket != null) {
      print('⚠️ Socket ya inicializado');
      return;
    }

    _rol = rol;
    _modulo = modulo;
    _estudio = estudio;

    print('🌐 Inicializando socket: $serverUrl');

    socket = IO.io(
      serverUrl,
      IO.OptionBuilder()
          .setTransports(['websocket'])
          .enableReconnection()
          .setReconnectionAttempts(9999)
          .setReconnectionDelay(1000)
          .build(),
    );

    // =========================
    // CONEXIÓN
    // =========================
    socket!.onConnect((_) {
      print('🟢 Socket conectado (${socket!.id})');
      _doJoin();
    });

    // =========================
    // RECONEXIÓN
    // =========================
    socket!.onReconnect((attempt) {
      print('🔁 Socket reconectado (intento $attempt)');
      _doJoin();
    });

    socket!.onReconnectAttempt((attempt) {
      print('⏳ Intentando reconectar... ($attempt)');
    });

    socket!.onReconnectError((err) {
      print('❌ Error reconectando: $err');
    });

    // =========================
    // DESCONEXIÓN
    // =========================
    socket!.onDisconnect((reason) {
      print('🔴 Socket desconectado: $reason');
    });

    socket!.onConnectError((err) {
      print('❌ Error de conexión socket: $err');
    });
  }

  // =========================
  // JOIN CENTRALIZADO
  // =========================
  void _doJoin() {
    if (socket == null || !socket!.connected) return;

    print('📥 Realizando JOINs...');

    // Global
    socket!.emit('join', {'tipo': 'recepcion-global'});

    // Recepcionista
    if (_rol == 'recepcionista' && _modulo != null) {
      socket!.emit('join', {
        'tipo': 'recepcion',
        'modulo': _modulo,
      });
      print('📥 Join a recepcion-$_modulo');
    }

    // Estudios
    if (_rol != null &&
        _rol != 'recepcionista' &&
        _rol != 'admin' &&
        _estudio != null &&
        _modulo != null) {
      socket!.emit('join', {
        'tipo': 'estudio',
        'estudio': _estudio!.toLowerCase(),
        'modulo': _modulo,
      });
      print('📥 Join a estudio-${_estudio!.toLowerCase()}-$_modulo');
    }
  }

  // =========================
  // CONECTAR MANUAL (opcional)
  // =========================
  void connect() {
    if (socket == null) {
      print('⚠️ Socket no inicializado');
      return;
    }

    if (!socket!.connected) {
      print('🔌 Conectando socket...');
      socket!.connect();
    }
  }

  // =========================
  // JOIN MANUAL RECEPCIÓN
  // =========================
  void joinRecepcion(String modulo) {
    if (socket == null || !socket!.connected) {
      print('⚠️ Socket no conectado');
      return;
    }

    _modulo = modulo;

    socket!.emit('join', {
      'tipo': 'recepcion',
      'modulo': modulo,
    });

    print('📥 Join manual a recepcion-$modulo');
  }

  // =========================
  // LIMPIAR SOCKET (logout)
  // =========================
  void dispose() {
    socket?.disconnect();
    socket?.dispose();
    socket = null;

    _rol = null;
    _modulo = null;
    _estudio = null;

    print('🧹 Socket liberado');
  }
}
