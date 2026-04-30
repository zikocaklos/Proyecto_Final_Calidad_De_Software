import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'dart:convert';
import 'package:flutter/services.dart';
import 'dart:io';
import 'package:flutter_frontend/config/app_config.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../services/socket_service.dart';
import '../utils/http_helper.dart';



class Recepcionista2Page extends StatefulWidget {
  const Recepcionista2Page({super.key});

  @override
  State<Recepcionista2Page> createState() => _Recepcionista2PageState();
}

class _Recepcionista2PageState extends State<Recepcionista2Page> {
  List<dynamic> turnos = [];
  List<int> recepcionistasActivos = [];
  bool cargando = false;
  

  // Ahora controla por turno + módulo (evita bloqueo global)
  Map<String, DateTime> _ultimoLlamadoPorTurno = {};

  //colorear filas según estado
  Map<int, Color> _colorTurnos = {};
  final Color verdeSuave = Colors.green.shade100;
  final Color amarilloSuave = Colors.yellow.shade100;

  // 🔹 SOCKET
  String? miModulo;

  late final SocketService socketService;

@override
void initState() {
  super.initState();

  cargarMiModulo().then((_) {
    socketService = SocketService();
    socketService.connect();

    socketService.socket!.on('turno-nuevo', (_) {
      cargarTurnos();
    });

    socketService.socket!.on('turno-llamado', (data) {
      final index = turnos.indexWhere((t) => t['id'] == data['id']);
      if (index == -1) return;

      setState(() {
        turnos[index]['estado'] = 'llamado';
        turnos[index]['recepcionista_modulo'] =
            data['recepcionista_modulo'] ?? turnos[index]['recepcionista_modulo'];
      });
    });

    // 🟡 TURNO ACTUALIZADO → reemplazar datos
    socketService.socket!.on('turno-actualizado', (data) {
      final index = turnos.indexWhere((t) => t['id'] == data['id']);
      if (index == -1) return;

      setState(() {
        turnos[index] = Map<String, dynamic>.from(turnos[index])
          ..addAll(Map<String, dynamic>.from(data));
      });
      cargarTurnos();
    });

    socketService.socket!.on('turno-enviado-estudio', (data) {
          debugPrint("📡 Evento recibido (recepción): $data");

          final int id = int.parse(data['id'].toString());

          setState(() {
            turnos.removeWhere((t) => t['id'] == id);
          });
        });

    socketService.socket!.on('estado_actual', (data) {
      if (!mounted) return;

      debugPrint('🔄 Estado recibido en recepción');

      // La recepción SIEMPRE se resincroniza por REST
      cargarTurnos();
      cargarRecepcionistasActivos();
    });
      
    socketService.socket!.on('turno-ocultar', (data) {
      print('🟡 LLEGA turno-ocultar → $data');

      final int id = int.parse(data['id'].toString());

      final String? except =
          data['except']?.toString().toUpperCase();

      final String? miMod =
          miModulo?.toString().toUpperCase();

      print('🧪 id=$id except=$except miModulo=$miMod');

      if (except == null || miMod == null) return;

      if (except == miMod) {
        print('🟢 Soy el que llamó → NO oculto');
        return;
      }

      setState(() {
        turnos.removeWhere((t) => t['id'] == id);
      });

      print('🔴 Turno $id OCULTADO');
    });





    socketService.socket!.on('turno-eliminado', (_) => cargarTurnos());

    cargarTurnos();
    cargarRecepcionistasActivos();
  });
}

  Future<void> cargarRecepcionistasActivos() async {
  try {
    final headers = await _buildHeaders();
    final response = await http.get(
      Uri.parse('${AppConfig.baseUrl}/recepcionistas-activos'),
      headers: headers,
    );

    if (response.statusCode == 200) {
      setState(() {
        recepcionistasActivos =
            List<int>.from(jsonDecode(response.body));
      });
    }
  } catch (e) {
    debugPrint("❌ Error cargando recepcionistas activos: $e");
  }
}

  Future<void> cargarTurnos() async {
    try {
      setState(() => cargando = true);

      final headers = await _buildHeaders();
      final response = await http.get(
        Uri.parse('${AppConfig.baseUrl}/turnos-recepcion'),
        headers: headers,
      );

      if (response.statusCode == 200) {
        setState(() {
          turnos = jsonDecode(response.body);
        });
      }
    } catch (e) {
      debugPrint("❌ Error al cargar turnos: $e");
    } finally {
      setState(() => cargando = false);
    }
  }


  Future<void> guardarCambios(Map<String, dynamic> t) async {
  try {
    final configFile = File(
      'C:/Program Files/Imagenologia/flutter_frontend/config.json',
    );
    final configData = jsonDecode(await configFile.readAsString());
    final recepcionistaMac = configData['mac_address'];

    final headers = await _buildHeaders();
    final response = await http.put(
      Uri.parse('${AppConfig.baseUrl}/actualizar-datos-turno/${t["id"]}'),
      headers: headers,
      body: jsonEncode({
        "nombre": t["nombre_cliente"],
        "cedula": t["cedula_cliente"],
        "estudio": t["estudio"],
        "financiamiento": t["tipo_financiamiento"],
        "preferencial": t["preferencial"] ?? false,
        "modulo_estudio": (t["modulo_estudio"] ?? "B").toString().toUpperCase(),
        "recepcionista_mac": recepcionistaMac,
        "recepcionista_id": t["recepcionista_id"],
      }),
    );

    if (response.statusCode == 200) {
      setState(() {
        _colorTurnos[t["id"]] = Colors.yellow.shade100;
      });
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text("✅ Cambios guardados correctamente")),
      );
    }
  } catch (e) {
    debugPrint("❌ Error al guardar cambios: $e");
  }
}


  Future<void> llamarTurno(int id, String modulo) async {
  final ahora = DateTime.now();

  // 🔑 Clave única combinando el turno y el módulo
  String claveUnica = "$id-$modulo";

  // ⛔ Se puede volver a llamar después de 10 segundos
  if (_ultimoLlamadoPorTurno[claveUnica] != null &&
      ahora.difference(_ultimoLlamadoPorTurno[claveUnica]!).inSeconds < 10) {
    int restante = 10 - ahora.difference(_ultimoLlamadoPorTurno[claveUnica]!).inSeconds;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text("🚫 Espere $restante segundos para volver a llamar este turno"),
        backgroundColor: Colors.red,
      ),
    );
    return;
  }

  // ⏳ Registramos el tiempo de la última llamada
  _ultimoLlamadoPorTurno[claveUnica] = ahora;

  try {
    final configFile = File('C:/Program Files/Imagenologia/flutter_frontend/config.json');
    if (!await configFile.exists()) throw Exception("Config.json no encontrado");

    final configData = jsonDecode(await configFile.readAsString());
    final recepcionistaMac = configData['mac_address'] ?? '';

    final headers = await _buildHeaders();
    final response = await http.put(
      Uri.parse('${AppConfig.baseUrl}/turnos/llamar/$id'),
      headers: headers,
      body: jsonEncode({
        "mac_address": recepcionistaMac,
        "modulo_estudio": modulo.toUpperCase(),
      }),
    );

    if (response.statusCode == 200) {
      final data = jsonDecode(response.body);
      setState(() {
        _colorTurnos[id] = Colors.green.shade100;
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text("📢 ${data['message']}"), backgroundColor: Colors.green),
      );
      
    } else {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text("⚠ Error al llamar turno")),
      );
    }
  } catch (e) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text("❌ Error conexión: $e"), backgroundColor: Colors.red),
    );
  }
}


Future<void> enviarAEstudio(int id) async {
  try {
    final headers = await _buildHeaders();
    final response = await http.put(
      Uri.parse('${AppConfig.baseUrl}/turnos/enviar-al-estudio/$id'),
      headers: headers,
    );

    if (response.statusCode == 200) {
      ScaffoldMessenger.of(context)
          .showSnackBar(const SnackBar(content: Text("✅ Turno enviado al estudio")));
      
    } else {
      ScaffoldMessenger.of(context)
          .showSnackBar(const SnackBar(content: Text("⚠️ Error al enviar a estudio")));
    }
  } catch (e) {
    debugPrint("❌ Error al enviar a estudio: $e");
    ScaffoldMessenger.of(context)
        .showSnackBar(const SnackBar(content: Text("❌ Error de conexión")));
  }
}

Future<void> eliminarTurno(int id) async {
  try {
    final headers = await _buildHeaders();
    final response = await http.delete(
      Uri.parse('${AppConfig.baseUrl}/turnos/eliminar/$id'),
      headers: headers,
    );

    if (response.statusCode == 200) {
      ScaffoldMessenger.of(context)
          .showSnackBar(const SnackBar(content: Text("🗑️ Turno eliminado correctamente")));
      
    } else {
      ScaffoldMessenger.of(context)
          .showSnackBar(const SnackBar(content: Text("⚠️ No se pudo eliminar el turno")));
    }
  } catch (e) {
    debugPrint("❌ Error al eliminar turno: $e");
    ScaffoldMessenger.of(context)
        .showSnackBar(const SnackBar(content: Text("❌ Error de conexión con el servidor")));
  }
}

Future<void> cargarMiModulo() async {
  try {
    final file = File('C:/Program Files/Imagenologia/flutter_frontend/config.json');
    final data = jsonDecode(await file.readAsString());
    miModulo = (data['modulo'] ?? 'B').toString().toUpperCase();
  } catch (e) {
    debugPrint('⚠️ No se pudo cargar módulo, usando B');
    miModulo = 'B';
  }
}

Future<Map<String, String>> _buildHeaders() async {
  final headers = await getHeaders();
  headers['Content-Type'] = 'application/json';
  return headers;
}

Future<void> _logout() async {
  try {
    // Recuperar la cookie de sesión si la tenemos guardada
    final prefs = await SharedPreferences.getInstance();
    final cookie = prefs.getString('cookie') ?? '';

    // Llamada al backend para cerrar sesión
    final response = await http.post(
      Uri.parse('${AppConfig.baseUrl}/logout'),
      headers: {
        "Content-Type": "application/json",
        if (cookie.isNotEmpty) "Cookie": cookie, // Solo enviar si existe
      },
    );

    if (response.statusCode == 200) {
      final data = jsonDecode(response.body);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(data['message'] ?? 'Sesión cerrada correctamente'),
          backgroundColor: Colors.green,
        ),
      );
      // Limpiar la cookie localmente
      await prefs.remove('cookie');
    } else {
      final data = jsonDecode(response.body);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(data['message'] ?? '⚠️ No se pudo cerrar sesión correctamente'),
          backgroundColor: Colors.orange,
        ),
      );
    }
  } catch (e) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text('❌ Error al cerrar sesión: $e'),
        backgroundColor: Colors.redAccent,
      ),
    );
  } finally {
    // Redirigir a la pantalla de login
    Navigator.pushReplacementNamed(context, '/');
  }
}

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text("Turnos Pendientes - Recepcionista 2"),
        actions: [
          IconButton(icon: const Icon(Icons.refresh), onPressed: cargarTurnos),
          IconButton(
            icon: const Icon(Icons.logout),
            tooltip: 'Cerrar sesión',
            onPressed: _logout,
          )
        ],
      ),
      body: cargando
          ? const Center(child: CircularProgressIndicator())
          : SingleChildScrollView(
              scrollDirection: Axis.vertical,
              child: SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: DataTable(
                  columnSpacing: 25,
                  columns: const [
                    DataColumn(label: Text("ID")),
                    DataColumn(label: Text("Nombre")),
                    DataColumn(label: Text("Cédula")),
                    DataColumn(label: Text("Estudio")),
                    DataColumn(label: Text("Módulo")),
                    DataColumn(label: Text("Crédito")),
                    DataColumn(label: Text("Preferencial")),
                    DataColumn(label: Text("Recepcionista")),
                    DataColumn(label: Text("Fecha y Hora")),
                    DataColumn(label: Text("Acciones")),
                  ],
                  rows: turnos.map((t) {
                    return DataRow(
                      key: ValueKey(t["id"]),
                      color: WidgetStateProperty.resolveWith<Color?>(
                        (states) => _colorTurnos[t["id"]],
                      ),
                      cells: [
                        DataCell(Text(t["id"].toString())),
                        DataCell(
                          TextFormField(
                            initialValue: t["nombre_cliente"] ?? "",
                            inputFormatters: [
                              FilteringTextInputFormatter.allow(RegExp(r'[a-zA-Z\s]'))
                            ],
                            onChanged: (v) => t["nombre_cliente"] = v,
                            decoration: const InputDecoration(border: InputBorder.none),
                          ),
                        ),
                        DataCell(
                          TextFormField(
                            initialValue: t["cedula_cliente"] ?? "",
                            inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                            onChanged: (v) => t["cedula_cliente"] = v,
                            decoration: const InputDecoration(border: InputBorder.none),
                          ),
                        ),
                        DataCell(
                          DropdownButton<String>(
                            value: t["estudio"],
                            onChanged: (v) {
                              setState(() {
                                t["estudio"] = v!;
                                // ✅ Si cambia de estudio y no es Ecografía, asigna módulo por defecto "A"
                                if (v != "Ecografía") {
                                  t["modulo_estudio"] = "A";
                                } else {
                                  // ✅ Para Ecografía, mantener el módulo actual o usar "A" por defecto
                                  t["modulo_estudio"] ??= "A";
                                }
                              });
                            },
                            items: const [
                              DropdownMenuItem(value: "Radiografía", child: Text("Radiografía")),
                              DropdownMenuItem(value: "Mamografía", child: Text("Mamografía")),
                              DropdownMenuItem(value: "Ecografía", child: Text("Ecografía")),
                              DropdownMenuItem(value: "Osteodensitometría", child: Text("Osteodensitometría")),
                            ],
                          ),
                        ),

                        DataCell(
                          DropdownButton<String>(
                            value: t["modulo_estudio"]?.toString() ?? "A",
                            onChanged: (v) => setState(() => t["modulo_estudio"] = v ?? "A"),
                            items: (t["estudio"] == "Ecografía" ? ['A', 'B', 'C'] : ['A'])
                                .map((mod) => DropdownMenuItem(value: mod, child: Text(mod)))
                                .toList(),
                          ),
                        ),

                        DataCell(
                          DropdownButton<String>(
                            value: t["tipo_financiamiento"],
                            onChanged: (v) => setState(() => t["tipo_financiamiento"] = v),
                            items: const [
                              DropdownMenuItem(value: "EPS", child: Text("EPS")),
                              DropdownMenuItem(value: "MP", child: Text("Medicina Prepagada")),
                              DropdownMenuItem(value: "ASEG", child: Text("Aseguradora")),
                              DropdownMenuItem(value: "PART", child: Text("Particulares")),
                              DropdownMenuItem(value: "MAG", child: Text("Magisterio")),
                              DropdownMenuItem(value: "IPS", child: Text("IPS")),
                              DropdownMenuItem(value: "AGENDAMIENTO", child: Text("Agendamiento")),
                            ],
                          ),
                        ),
                        DataCell(
                          DropdownButton<String>(
                            value: t["preferencial"],
                            onChanged: (v) => setState(() => t["preferencial"] = v),
                            items: const [
                              DropdownMenuItem(value: "SI", child: Text("SI")),
                              DropdownMenuItem(value: "NO", child: Text("NO")),
                            ],
                          ),
                        ),
                          DataCell(
                            DropdownButton<int>(
                              value: recepcionistasActivos.contains(t["recepcionista_id"])
                                  ? t["recepcionista_id"]
                                  : recepcionistasActivos.isNotEmpty
                                      ? recepcionistasActivos.first
                                      : null,
                              onChanged: (v) {
                                setState(() {
                                  t["recepcionista_id"] = v;
                                });
                              },
                              items: recepcionistasActivos.map((r) {
                                return DropdownMenuItem(
                                  value: r,
                                  child: Text(
                                    "$r (${String.fromCharCode(64 + r)})", // 1=A,2=B...
                                  ),
                                );
                              }).toList(),
                            ),
                          ),
                        DataCell(Text(t["fecha_hora"] ?? "")),
                        DataCell(
                          Row(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              // 🟢 Guardar cambios
                              IconButton(
                                icon: const Icon(Icons.save, color: Colors.green),
                                tooltip: "Guardar",
                                onPressed: () => guardarCambios(t),
                              ),

                              // 🔵 Llamar turno
                              IconButton(
                                icon: const Icon(Icons.volume_up, color: Colors.blue),
                                tooltip: "Llamar",
                                onPressed: () {
                                  final moduloEstudio = (t["modulo_estudio"]?.toString().isNotEmpty ?? false)
                                      ? t["modulo_estudio"].toString().toUpperCase()
                                      : "A"; // Valor por defecto
                                  llamarTurno(t["id"], moduloEstudio);
                                },
                              ),

                              // 🟠 Enviar a estudio
                              IconButton(
                                icon: const Icon(Icons.send, color: Colors.orange),
                                tooltip: "Enviar",
                                onPressed: () => enviarAEstudio(int.parse(t["id"].toString())),
                              ),

                              // 🔴 Eliminar turno
                              IconButton(
                                icon: const Icon(Icons.delete, color: Colors.red),
                                tooltip: "Eliminar",
                                onPressed: () => eliminarTurno(t["id"]),
                              ),
                            ],
                          ),
                        ),

                      ],
                    );
                  }).toList(),
                ),
              ),
            ),
    );
  }
}
