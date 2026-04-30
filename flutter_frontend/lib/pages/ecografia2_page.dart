import 'package:flutter/material.dart';
import 'package:dio/dio.dart';
import 'dart:async';
import 'package:flutter_frontend/config/app_config.dart';
import 'dart:io';
import 'dart:convert';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:socket_io_client/socket_io_client.dart' as IO;
import '../services/socket_service.dart';

class Ecografia2Page extends StatefulWidget {
  const Ecografia2Page({super.key});

  @override
  State<Ecografia2Page> createState() => _Ecografia2PageState();
}

class _Ecografia2PageState extends State<Ecografia2Page> {
  final Dio dio = Dio(BaseOptions(baseUrl: AppConfig.baseUrl));
  List<Map<String, dynamic>> turnos = [];
  bool loading = false;
  late IO.Socket socket;
  late final SocketService socketService;
  String miModulo = 'B';

  final Map<int, DateTime> _ultimoLlamadoPorTurno = {};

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

  cargarMiModulo().then((_) async {
    await _setDioUserHeader();
    _initSocket();   // ✅ MÉTODO NUEVO
    _cargarTurnos();
  });
}

  @override
  void dispose() {
    socket.disconnect();
    socket.dispose();
    super.dispose();
  }

  void _initSocket() {
  socketService = SocketService();

  socketService.initSocket(
    AppConfig.baseUrl,
    rol: 'ecografia',
    estudio: 'ecografia',
    modulo: miModulo,
  );

  socketService.connect();

  final socket = socketService.socket!;

  socket.onAny((event, data) {
    debugPrint('📡 EVENTO RAW [$event] → $data');
  });

  // 📥 TURNO ENVIADO DESDE RECEPCIÓN
  socket.on('turno-enviado-estudio', (data) {
    if (!mounted) return;
    if (data['modulo_estudio'] != miModulo) return;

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

  // 📢 TURNO CONFIRMADO
  socket.on('turno-confirmado', (data) {
    if (!mounted) return;
    if (data['modulo_estudio'] != miModulo) return;

    final index = turnos.indexWhere((t) => t['id'] == data['id']);
    if (index == -1) return;

    setState(() {
      turnos[index] = {
        ...turnos[index],
        ...Map<String, dynamic>.from(data),
      };
    });
  });

  socket.on('estado_actual', (data) {
    if (!mounted) return;
    if (data == null) return;

    if (data['modulo'] != miModulo) return;

    setState(() {
      turnos
        ..clear()
        ..addAll(List<Map<String, dynamic>>.from(data['turnos'] ?? []));
    });

    debugPrint('🔄 Estado sincronizado tras reconexión');
  });

  // ✅ TURNO CERRADO
  socket.on('turno-cerrado', (_) => _cargarTurnos());

  // ❌ TURNO ELIMINADO
  socket.on('turno-eliminado', (_) => _cargarTurnos());
}



  Future<void> cargarMiModulo() async {
    final file = File(
      'C:/Program Files/Imagenologia/flutter_frontend/config.json',
    );

    final data = jsonDecode(await file.readAsString());
    miModulo = data['modulo'].toString().toUpperCase(); // A/B/C
  }

 
Future<void> _cargarTurnos() async {
  if (miModulo.isEmpty) return;

  try {
    final res = await dio.get(
      '/turnos-pendientes/ecografia/$miModulo',
    );

    final nuevaLista = List<Map<String, dynamic>>.from(res.data);

    if (!mounted) return;

    if (jsonEncode(nuevaLista) != jsonEncode(turnos)) {
      setState(() => turnos = nuevaLista);
    }
  } catch (e) {
    debugPrint('❌ Error al cargar turnos ecografía: $e');
  }
}


Future<void> _actualizarTurno(String accion, int id) async {
  final ahora = DateTime.now();

  if (miModulo.isEmpty) return;

  // ⏳ Bloqueo de 10 segundos entre llamados
  if (accion == 'llamar') {
    if (_ultimoLlamadoPorTurno[id] != null &&
        ahora.difference(_ultimoLlamadoPorTurno[id]!).inSeconds < 10) {
      final restante =
          10 - ahora.difference(_ultimoLlamadoPorTurno[id]!).inSeconds;

      if (!mounted) return;

      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text('🚫 Espere $restante s antes de volver a llamar este turno'),
          backgroundColor: Colors.redAccent,
        ),
      );
      return;
    }
    _ultimoLlamadoPorTurno[id] = ahora;
  }

  try {
    // 📢 LLAMAR TURNO (DOCTOR)
    if (accion == 'llamar') {
      final res = await dio.put(
        '/llamar-turno/Ecografia/$id',
        data: {
          'modulo_estudio': miModulo,
        },
      );

      if (!mounted) return;

      if (res.statusCode == 200) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('📢 Turno llamado correctamente'),
            backgroundColor: Colors.green,
          ),
        );
      }
    }

    // ✅ CERRAR TURNO
    else if (accion == 'cerrar') {
      await dio.put(
        '/turnos/cerrar/$id',
        data: {
          'modulo_estudio': miModulo,
        },
      );

      if (!mounted) return;

      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('✅ Turno cerrado correctamente')),
      );
    }

    // ❌ ELIMINAR TURNO
    else if (accion == 'eliminar') {
      await dio.delete('/turnos/eliminar/$id');

      if (!mounted) return;

      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('❌ Turno eliminado correctamente')),
      );
    }
  } catch (e) {
    if (!mounted) return;

    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text('⚠️ Error al ejecutar acción: $e'),
        backgroundColor: Colors.orange,
      ),
    );
  }
}


  Future<void> _logout() async {
    try {
      final res = await dio.post('/logout');
      final data = res.data;

      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content:
              Text(data['message'] ?? 'Sesión cerrada correctamente'),
        ),
      );
    } catch (e) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text('❌ Error al cerrar sesión: $e'),
          backgroundColor: Colors.redAccent,
        ),
      );
    } finally {
      Navigator.pushReplacementNamed(context, '/');
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.blue.shade50,
      appBar: AppBar(
        backgroundColor: Colors.blue.shade700,
        foregroundColor: Colors.white,
        title: const Text(
          'Turnos Pendientes - Ecografía #B',
          style: TextStyle(fontWeight: FontWeight.bold),
        ),
        actions: [
          IconButton(
            icon: const Icon(Icons.refresh, color: Colors.white),
            tooltip: 'Actualizar turnos',
            onPressed: _cargarTurnos,
          ),
          TextButton.icon(
            onPressed: _logout,
            icon: const Icon(Icons.logout, color: Colors.white),
            label:
                const Text('Logout', style: TextStyle(color: Colors.white)),
          ),
        ],
      ),
      body: loading
          ? const Center(child: CircularProgressIndicator())
          : SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: DataTable(
                headingRowColor:
                    WidgetStateProperty.all(Colors.blue.shade700),
                dataRowMinHeight: 48,
                columnSpacing: 30,
                border: TableBorder.all(color: Colors.grey.shade300),
                columns: const [
                  DataColumn(
                      label: Text('ID',
                          style: TextStyle(
                              color: Colors.white,
                              fontWeight: FontWeight.bold))),
                  DataColumn(
                      label: Text('Nombre',
                          style: TextStyle(
                              color: Colors.white,
                              fontWeight: FontWeight.bold))),
                  DataColumn(
                      label: Text('Cédula',
                          style: TextStyle(
                              color: Colors.white,
                              fontWeight: FontWeight.bold))),
                  DataColumn(
                      label: Text('Fecha y Hora',
                          style: TextStyle(
                              color: Colors.white,
                              fontWeight: FontWeight.bold))),
                  DataColumn(
                      label: Text('Acciones',
                          style: TextStyle(
                              color: Colors.white,
                              fontWeight: FontWeight.bold))),
                ],
                rows: turnos.map((t) {
                  return DataRow(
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
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          IconButton(
                            icon: const Icon(Icons.campaign,
                                color: Colors.green),
                            tooltip: 'Llamar paciente',
                            onPressed: () =>
                                _actualizarTurno('llamar', t['id']),
                          ),
                          IconButton(
                            icon: const Icon(Icons.check_circle,
                                color: Colors.blue),
                            tooltip: 'Cerrar turno',
                            onPressed: () =>
                                _actualizarTurno('cerrar', t['id']),
                          ),
                          IconButton(
                            icon: const Icon(Icons.delete,
                                color: Colors.red),
                            tooltip: 'Eliminar turno',
                            onPressed: () =>
                                _actualizarTurno('eliminar', t['id']),
                          ),
                        ],
                      )),
                    ],
                  );
                }).toList(),
              ),
            ),
    );
  }
}
