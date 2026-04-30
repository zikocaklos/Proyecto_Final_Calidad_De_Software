// ignore_for_file: avoid_print

import 'dart:convert';
import 'dart:io';
import 'package:dio/dio.dart';
import 'package:path/path.dart' as p;
import '../config/app_config.dart';
import 'package:shared_preferences/shared_preferences.dart';

class ApiService {
  late Dio _dio;
  late Map<String, dynamic> _config;

  ApiService() {
    _config = _loadConfig();

    final baseUrl = AppConfig.baseUrl;
    print('🌐 Servidor configurado: $baseUrl');

    _dio = Dio(BaseOptions(
      baseUrl: baseUrl,
      connectTimeout: const Duration(seconds: 10),
      receiveTimeout: const Duration(seconds: 10),
    ));

    // 📌 Agregar interceptor para enviar token automático
    _dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) async {

          // 🔐 Token
          String? token = await _getToken();
          if (token != null) {
            options.headers['Authorization'] = 'Bearer $token';
          }

          // 👤 User ID
          final prefs = await SharedPreferences.getInstance();
          final userId = prefs.getInt('userId');

          if (userId != null) {
            options.headers['x-user-id'] = userId.toString();
          }

          print('📤 HEADERS: ${options.headers}');

          return handler.next(options);
        },
      ),
    );

    // 🚀 Registrar el equipo automáticamente al iniciar
    _registrarEquipoAutomaticamente();
  }

  /// 🧠 Cargar configuración desde el archivo `config.json`
  Map<String, dynamic> _loadConfig() {
    try {
      final posiblesRutas = [
        r'C:\Program Files\Imagenologia\flutter_frontend\config.json',
        p.join(Directory.current.path, 'config.json'),
        p.join(Platform.environment['APPDATA'] ?? '', 'turnero', 'config.json'),
      ];

      for (var ruta in posiblesRutas) {
        final file = File(ruta);
        if (file.existsSync()) {
          print('✅ Configuración cargada desde: $ruta');
          final jsonStr = file.readAsStringSync();
          return jsonDecode(jsonStr);
        }
      }

      print('⚠️ No se encontró config.json. Se usará configuración por defecto.');
      return {
        'server_ip': AppConfig.serverIP,
        'server_port': AppConfig.serverPort,
      };
    } catch (e) {
      print('❌ Error leyendo config.json: $e');
      return {
        'server_ip': AppConfig.serverIP,
        'server_port': AppConfig.serverPort,
      };
    }
  }

  /// 🟢 Registrar automáticamente el equipo en el backend
  Future<void> _registrarEquipoAutomaticamente() async {
    try {
      final mac = _config['mac_address'] ?? '';
      final rol = _config['rol'] ?? '';
      final modulo = _config['modulo'] ?? '';
      final estudio = _config['estudio'] ?? null;

      if (mac.isEmpty || rol.isEmpty) {
        print('⚠️ No hay datos suficientes para registrar el equipo.');
        return;
      }

      final payload = {
        'mac_address': mac,
        'rol': rol,
        'modulo': modulo,
      };

      if (estudio != null) payload['estudio'] = estudio;

      print('🖥️ Registrando equipo en backend: $payload');

      final res = await _dio.post('/registrar-equipo', data: payload);
      if (res.statusCode == 200) {
        print('✅ Registro de equipo exitoso: ${res.data}');
      } else {
        print('⚠️ El servidor respondió con error: ${res.statusCode}');
      }
    } on DioException catch (e) {
      print('❌ Error al registrar equipo: ${e.message}');
    } catch (e) {
      print('❌ Error inesperado al registrar equipo: $e');
    }
  }

  /// 🔐 Login con soporte para MAC address
  Future<Map<String, dynamic>> login(
    String usuario,
    String password, {
    String? macAddress,
    String? rol,
    String? modulo,
  }) async {
    try {
      final mac = macAddress ?? _config['mac_address'] ?? '';
      final rolFinal = rol ?? _config['rol'] ?? '';
      final moduloFinal = modulo ?? _config['modulo'] ?? '';

      print('💻 Enviando login: ROL=$rolFinal | MODULO=$moduloFinal | MAC=$mac');

      final response = await _dio.post(
        '/login',
        data: {
          'usuario': usuario,
          'password': password,
          'mac_address': mac,
          'rol': rolFinal,
          'modulo': moduloFinal,
        },
      );

      print('📬 Respuesta backend: ${response.data}');

      // ==========================
      // 🔐 Guardar token localmente
      // ==========================
      if (response.data['token'] != null) {
        SharedPreferences prefs = await SharedPreferences.getInstance();
        await prefs.setString('token', response.data['token']);
        print('🔐 Token guardado');
      }

      return response.data;
    } on DioException catch (e) {
      final msg = e.response?.data ?? e.message ?? 'Error desconocido';
      print('❌ Error de conexión: $msg');
      return {'success': false, 'message': 'Error de conexión: $msg'};
    } catch (e) {
      print('❌ Error inesperado: $e');
      return {'success': false, 'message': 'Error inesperado: $e'};
    }
  }

  /// 🔑 Obtener token desde SharedPreferences
  Future<String?> _getToken() async {
    SharedPreferences prefs = await SharedPreferences.getInstance();
    return prefs.getString('token');
  }

  /// 🔹 Obtener equipos activos/inactivos (solo admin)
  Future<List<dynamic>> getEquipos() async {
    try {
      final response = await _dio.get('/admin/equipos');
      return response.statusCode == 200 ? response.data : [];
    } catch (e) {
      print('Error cargando equipos: $e');
      return [];
    }
  }
}
