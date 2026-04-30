import 'package:flutter/material.dart';
import 'package:dio/dio.dart';
import 'dart:async';
import 'package:flutter_frontend/config/app_config.dart';
import 'dart:convert';
import 'dart:io';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:http/http.dart' as http;
import 'package:socket_io_client/socket_io_client.dart' as IO;
import '../services/socket_service.dart';
import '../utils/http_helper.dart';

class OsteodensitometriaPage extends StatefulWidget {
  const OsteodensitometriaPage({super.key});

  @override
  State<OsteodensitometriaPage> createState() =>
      _OsteodensitometriaPageState();
}

class _OsteodensitometriaPageState extends State<OsteodensitometriaPage> {
  final Dio dio = Dio(BaseOptions(baseUrl: AppConfig.baseUrl));

  List<Map<String, dynamic>> turnos = [];
  bool loading = false;
  late IO.Socket socket;
  late final SocketService socketService;
  final Map<String, DateTime> _ultimoLlamadoPorTurno = {};
  String modulo = 'A';

  Future<void> _setDioUserHeader() async {
    final prefs = await SharedPreferences.getInstance();
    final userId = prefs.getInt('userId');
    if (userId != null) {
      dio.options.headers['x-user-id'] = userId.toString();
    }
  }

  @override
  void initState() {
    super.initState();
    _leerModuloYcargar().then((_) async {
      await _setDioUserHeader();
      _initSocket();
    });
  }


 @override
  void dispose() {
    socket.off('turno-enviado-estudio');
    socket.off('turno-llamado');
    socket.off('turno-cerrado');
    socket.off('turno-eliminado');
    socket.disconnect();
    socket.dispose();
    super.dispose();
  }
  
  void _initSocket() {
  socketService = SocketService();

  socketService.initSocket(
    AppConfig.baseUrl,
    rol: 'osteodensitometria',
    estudio: 'osteodensitometria',
    modulo: modulo,
  );

  socketService.connect();

  final socket = socketService.socket!;

  socket.onAny((event, data) {
    debugPrint('📡 EVENTO RAW [$event] → $data');
  });

  // 📥 TURNO ENVIADO DESDE RECEPCIÓN
  socket.on('turno-enviado-estudio', (data) {
    if (!mounted) return;
    if (data['modulo_estudio'] != modulo) return;

    final index = turnos.indexWhere((t) => t['id'] == data['id']);

    setState(() {
      if (index == -1) {
        turnos.add(Map<String, dynamic>.from(data));
      } else {
        turnos[index] = {
          ...turnos[index],
          ...Map<String, dynamic>.from(data),
        };
      }
    });
  });

  // 📢 TURNO LLAMADO
  socket.on('turno-llamado', (data) {
    if (!mounted) return;
    if (data['modulo_estudio'] != modulo) return;

    final index = turnos.indexWhere((t) => t['id'] == data['id']);
    if (index == -1) return;

    setState(() {
      turnos[index] = {
        ...turnos[index],
        ...Map<String, dynamic>.from(data),
      };
    });
  });

  // ✅ TURNO CERRADO
  socket.on('turno-cerrado', (_) => _cargarTurnos());

  // ❌ TURNO ELIMINADO
  socket.on('turno-eliminado', (_) => _cargarTurnos());
}




  /// 🔹 Leer módulo desde config.json
  Future<void> _leerModuloYcargar() async {
  try {
    final file = File(
      'C:/Program Files/Imagenologia/flutter_frontend/config.json',
    );

    final data = jsonDecode(await file.readAsString());
    modulo = (data['modulo'] ?? 'A').toString().toUpperCase();
  } catch (_) {
    modulo = 'A';
  }

  await _cargarTurnos();
}

  /// 🔹 Cargar turnos pendientes
  Future<void> _cargarTurnos() async {
    if (!mounted) return;

    setState(() => loading = true);

    try {
      final res = await dio.get(
        '/turnos-pendientes/osteodensitometria/$modulo',
      );

      final nuevaLista =
          List<Map<String, dynamic>>.from(res.data);

      // 🔹 Solo actualiza si hay cambios reales
      if (jsonEncode(nuevaLista) != jsonEncode(turnos)) {
        setState(() => turnos = nuevaLista);
      }
    } catch (e) {
      debugPrint('❌ Error al cargar turnos Osteodensitometría: $e');
    } finally {
      if (mounted) {
        setState(() => loading = false);
      }
    }
  }

  /// 🔹 Acciones del turno
  Future<void> _actualizarTurno(String accion, int id) async {
  final ahora = DateTime.now();
  final clave = '$id-$modulo';

  /// ⏳ Bloqueo de 10s solo para LLAMAR
  if (accion == 'llamar') {
    if (_ultimoLlamadoPorTurno[clave] != null &&
        ahora.difference(_ultimoLlamadoPorTurno[clave]!).inSeconds < 10) {
      final restante =
          10 - ahora.difference(_ultimoLlamadoPorTurno[clave]!).inSeconds;

      if (!mounted) return;

      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content:
              Text('🚫 Espere $restante s antes de volver a llamar este turno'),
          backgroundColor: Colors.redAccent,
        ),
      );
      return;
    }
    _ultimoLlamadoPorTurno[clave] = ahora;
  }

  try {
    if (accion == 'llamar') {
      await dio.put(
        '/llamar-turno/osteodensitometria/$id',
        data: {'modulo_estudio': modulo},
      );


      if (!mounted) return;

      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('📢 Turno llamado'),
          backgroundColor: Colors.green,
        ),
      );
      return;
    }

    if (accion == 'cerrar') {
      await dio.put('/turnos/cerrar/$id');

      if (!mounted) return;

      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('✅ Turno cerrado correctamente')),
      );
      return;
    }

    if (accion == 'eliminar') {
      await dio.delete('/turnos/eliminar/$id');

      if (!mounted) return;

      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('❌ Turno eliminado correctamente')),
      );
    }
  } catch (e) {
    if (!mounted) return;

    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(
        content: Text('⚠️ Error al ejecutar la acción'),
        backgroundColor: Colors.orange,
      ),
    );

    debugPrint('❌ Error acción Osteodensitometría: $e');
  }
}

  /// 🔐 Logout
  Future<void> _logout() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final headers = await getHeaders();

      await http.post(
        Uri.parse('${AppConfig.baseUrl}/logout'),
        headers: headers,
      );

      await prefs.remove('cookie');
    } catch (_) {}
    finally {
      Navigator.pushReplacementNamed(context, '/');
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.teal.shade50,
      appBar: AppBar(
        backgroundColor: Colors.teal.shade700,
        foregroundColor: Colors.white,
        title: const Text(
          'Turnos Pendientes - Osteodensitometría',
          style: TextStyle(fontWeight: FontWeight.bold),
        ),
        actions: [
          IconButton(
            icon: const Icon(Icons.refresh),
            onPressed: _cargarTurnos,
          ),
          TextButton.icon(
            onPressed: _logout,
            icon: const Icon(Icons.logout, color: Colors.white),
            label: const Text('Logout',
                style: TextStyle(color: Colors.white)),
          ),
        ],
      ),
      body: loading
          ? const Center(child: CircularProgressIndicator())
          : SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: DataTable(
                headingRowColor:
                    WidgetStateProperty.all(Colors.teal.shade700),
                border: TableBorder.all(color: Colors.grey.shade300),
                columns: const [
                  DataColumn(label: Text('ID',
                      style: TextStyle(color: Colors.white,fontWeight: FontWeight.bold))),
                  DataColumn(label: Text('Nombre',
                      style: TextStyle(color: Colors.white,fontWeight: FontWeight.bold))),
                  DataColumn(label: Text('Cédula',
                      style: TextStyle(color: Colors.white,fontWeight: FontWeight.bold))),
                  DataColumn(label: Text('Fecha y Hora',
                      style: TextStyle(color: Colors.white,fontWeight: FontWeight.bold))),
                  DataColumn(label: Text('Acciones',
                      style: TextStyle(color: Colors.white,fontWeight: FontWeight.bold))),
                ],
                rows: turnos.map((t) => DataRow(
                  color: WidgetStateProperty.all(
                    t['estado'] == 'en_estudio'
                        ? Colors.green[100]
                        : Colors.grey[50],
                  ),
                  cells: [
                    DataCell(Text('${t['id']}')),
                    DataCell(Text(t['nombre_cliente'] ?? '-')),
                    DataCell(Text(t['cedula_cliente'] ?? '-')),
                    DataCell(Text(
                      DateTime.tryParse(t['fecha_hora'] ?? '') != null
                          ? DateTime.parse(t['fecha_hora'])
                              .toLocal()
                              .toString()
                              .substring(0, 19)
                          : '-',
                    )),
                    DataCell(Row(
                      children: [
                        IconButton(
                          icon: const Icon(Icons.campaign,
                              color: Colors.green),
                          onPressed: () =>
                              _actualizarTurno('llamar', t['id']),
                        ),
                        IconButton(
                          icon: const Icon(Icons.check_circle,
                              color: Colors.blue),
                          onPressed: () =>
                              _actualizarTurno('cerrar', t['id']),
                        ),
                        IconButton(
                          icon: const Icon(Icons.delete,
                              color: Colors.red),
                          onPressed: () =>
                              _actualizarTurno('eliminar', t['id']),
                        ),
                      ],
                    )),
                  ],
                )).toList(),
              ),
            ),
    );
  }
}
