
import 'package:flutter/material.dart';
import 'package:dio/dio.dart';
import 'package:intl/intl.dart';
import 'package:url_launcher/url_launcher.dart';
import 'dart:convert';
import 'package:flutter_frontend/config/app_config.dart';


// ================== MODELO ==================
class Usuario {
  final String id;
  final String nombre;
  final String rol;

  Usuario({
    required this.id,
    required this.nombre,
    required this.rol,
  });

  factory Usuario.fromJson(Map<String, dynamic> json) {
    return Usuario(
      id: json['id'].toString(),
      nombre: json['nombre'] ?? 'Sin nombre',
      rol: json['cargo'], // recep | estudio
    );
  }
}

class AdminPage extends StatefulWidget {
  const AdminPage({super.key});

  @override
  State<AdminPage> createState() => _AdminPageState();
}

class _AdminPageState extends State<AdminPage> {
  int _selectedIndex = 0;
  final Dio dio = Dio(
    BaseOptions(
      baseUrl: AppConfig.baseUrl,
      connectTimeout: const Duration(seconds: 5),
      receiveTimeout: const Duration(seconds: 5),
    ),
  );


  // ---------------- Dashboard data ----------------
  int _turnosActivos = 0;
  int _turnosHoy = 0;
  int _equiposActivos = 0;
  int _equiposInactivos = 0;
  bool _loadingDashboard = false;


  // Usuarios (crear)
  final _formUsuarioKey = GlobalKey<FormState>();
  final TextEditingController _nuevoNombreCtrl = TextEditingController();
  final TextEditingController _nuevoUsuarioCtrl = TextEditingController();
  final TextEditingController _nuevoPassCtrl = TextEditingController();
  String _nuevoCargo = 'recep';
  String _nuevoEstudio = 'Radiografía'; // si aplica a cargos de tipo "módulo"
  bool _creatingUser = false;

// ================== Reportes ==================

// Fechas
DateTime? _fechaInicio;
DateTime? _fechaFin;

// Estado UI
bool _generandoReporte = false;



  // Historial
  List<Map<String, dynamic>> _historial = [];
  bool _loadingHistorial = false;

  final List<String> _sections = [
    "Dashboard",
    "Usuarios",
    "Reportes",
    "Historial",
    "Configuración"
  ];

  @override
  void initState() {
    super.initState();
    _loadDashboard();
    _loadHistorial();
    _loadEquipos();
  }
// ---------------- Dashboard ----------------
Future<void> _loadDashboard() async {
  setState(() => _loadingDashboard = true);

  try {
    final res = await dio.get('/admin/dashboard');

    final data = res.data;

    setState(() {
      _turnosActivos   = data['turnos_activos'] ?? 0;
      _turnosHoy       = data['turnos_hoy'] ?? 0;
      _equiposActivos  = data['equipos_activos'] ?? 0;
      _equiposInactivos= data['equipos_inactivos'] ?? 0;
    });
  } catch (e) {
    debugPrint('Error cargando dashboard: $e');
  } finally {
    setState(() => _loadingDashboard = false);
  }
}

// Equipos activos/inactivos
List<Map<String, dynamic>> _equipos = [];
bool _loadingEquipos = false;

Future<void> _loadEquipos() async {
  setState(() => _loadingEquipos = true);

  try {
    final res = await dio.get('/admin/equipos');
    setState(() {
      _equipos = List<Map<String, dynamic>>.from(res.data);
    });
  } catch (e) {
    debugPrint('Error cargando equipos: $e');
  } finally {
    setState(() => _loadingEquipos = false);
  }
}

  // ---------------- Usuarios (crear) ----------------
  String? _validarPassword(String? v) {
  if (v == null || v.isEmpty) return 'Ingrese una contraseña';
  if (v.length < 6) return 'Mínimo 6 caracteres';

  final hasUpper = RegExp(r'[A-Z]').hasMatch(v);
  final hasDigit = RegExp(r'\d').hasMatch(v);

  if (!hasUpper) return 'Debe contener al menos una letra mayúscula';
  if (!hasDigit) return 'Debe contener al menos un número';
  return null;
}


  Future<void> _crearUsuario() async {
    if (!_formUsuarioKey.currentState!.validate()) return;

    setState(() => _creatingUser = true);

    

    try {
      final payload = {
        "usuario": _nuevoUsuarioCtrl.text.trim(),
        "password": _nuevoPassCtrl.text,
        "cargo": _nuevoCargo,
      };

      debugPrint('📤 Enviando payload: $payload');

      final res = await dio.post(
        'http://192.168.1.41:3001/api/admin/crear-usuario',
        data: payload,
      );


      if (res.statusCode == 200 && res.data['success'] == true) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Usuario creado correctamente')),
        );

        _nuevoUsuarioCtrl.clear();
        _nuevoPassCtrl.clear();
        setState(() => _nuevoCargo = 'recep');
      } else {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(res.data['message'] ?? 'Error al crear usuario')),
        );
      }
    } catch (e) {
      debugPrint('Error crear usuario: $e');
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Error al crear usuario')),
      );
    } finally {
      setState(() => _creatingUser = false);
    }
  }

// ---------------- Reportes ----------------

Future<void> _pickFechaInicio() async {
  final now = DateTime.now();
  final picked = await showDatePicker(
    context: context,
    initialDate: _fechaInicio ?? now,
    firstDate: DateTime(now.year - 5),
    lastDate: DateTime(now.year + 1),
  );
  if (picked != null) setState(() => _fechaInicio = picked);
}

Future<void> _pickFechaFin() async {
  final now = DateTime.now();
  final picked = await showDatePicker(
    context: context,
    initialDate: _fechaFin ?? now,
    firstDate: DateTime(now.year - 5),
    lastDate: DateTime(now.year + 1),
  );
  if (picked != null) setState(() => _fechaFin = picked);
}

Future<void> _generarReporte() async {

  if (_fechaInicio == null || _fechaFin == null) {
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('Seleccione un rango de fechas')),
    );
    return;
  }

  if (_fechaFin!.isBefore(_fechaInicio!)) {
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('La fecha fin debe ser mayor a inicio')),
    );
    return;
  }

  setState(() => _generandoReporte = true);

  try {
    final df = DateFormat('yyyy-MM-dd');

    final url =
        '${dio.options.baseUrl}/admin/reportes/excel'
        '?fecha_inicio=${df.format(_fechaInicio!)}'
        '&fecha_fin=${df.format(_fechaFin!)}';

    final uri = Uri.parse(url);

    if (await canLaunchUrl(uri)) {
      await launchUrl(
        uri,
        mode: LaunchMode.externalApplication,
      );
    } else {
      throw Exception('No se pudo abrir el enlace');
    }

  } catch (e) {

    debugPrint('Error generando reporte: $e');

    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('Error generando reporte')),
    );

  } finally {
    setState(() => _generandoReporte = false);
  }
}


  // ---------------- Historial ----------------
  Future<void> _loadHistorial() async {
    setState(() => _loadingHistorial = true);
    try {
      // GET /admin/historial -> [ {id, usuario, accion, fecha, detalle}, ... ]
      final res = await dio.get('/admin/historial');
      setState(() {
        _historial = List<Map<String, dynamic>>.from(res.data ?? []);
      });
    } catch (e) {
      debugPrint('Error historial: $e');
    } finally {
      setState(() => _loadingHistorial = false);
    }
  }

  // ---------------- UI ----------------
  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: Row(
        children: [
          // SIDEBAR
          Container(
            width: 220,
            color: const Color(0xFF2f3640),
            padding: const EdgeInsets.symmetric(vertical: 20, horizontal: 10),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Padding(
                  padding: EdgeInsets.only(bottom: 20, left: 10),
                  child: Text(
                    "Administración",
                    style: TextStyle(
                        fontSize: 20, color: Color(0xFF00a8ff), fontWeight: FontWeight.bold),
                  ),
                ),
                for (int i = 0; i < _sections.length; i++)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 6.0),
                    child: ListTile(
                      shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(8)),
                      tileColor: _selectedIndex == i
                          ? const Color(0xFF40739e)
                          : const Color(0xFF353b48),
                      title: Text(
                        _sections[i],
                        style: const TextStyle(color: Colors.white),
                      ),
                      onTap: () {
                        setState(() => _selectedIndex = i);
                        if (i == 0) _loadDashboard();
                        if (i == 3) _loadHistorial();
                      },
                    ),
                  ),
                const Spacer(),
                ListTile(
                  tileColor: const Color(0xFF353b48),
                  shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(8)),
                  title: const Text("🚪 Cerrar Sesión",
                      style: TextStyle(color: Colors.white)),
                  onTap: () {
                    Navigator.pushReplacementNamed(context, '/');
                  },
                ),
              ],
            ),
          ),

          // CONTENIDO
          Expanded(
            child: Container(
              color: const Color(0xFFF5F6FA),
              padding: const EdgeInsets.all(24),
              child: IndexedStack(
                index: _selectedIndex,
                children: [
                  _buildDashboard(),
                  _buildUsuarios(),
                  _buildReportes(),
                  _buildHistorial(),
                  _buildConfiguracion(),
                ],
              ),
            ),
          )
        ],
      ),
    );
  }

  // ---------------- Widgets por sección ----------------
  Widget _buildDashboard() {
  return SingleChildScrollView(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Text("Dashboard",
            style: TextStyle(fontSize: 22, color: Color(0xFF273c75))),
        const SizedBox(height: 12),
        _loadingDashboard
            ? const Center(child: CircularProgressIndicator())
            : Wrap(
                spacing: 12,
                runSpacing: 12,
                children: [
                  _cardDashboard('Turnos activos', '$_turnosActivos'),
                  _cardDashboard('Turnos hoy', '$_turnosHoy'),
                  _cardDashboard('Equipos activos', '$_equiposActivos'),
                  _cardDashboard('Equipos inactivos', '$_equiposInactivos'),
                ],
              ),
        const SizedBox(height: 20),
        ElevatedButton.icon(
          onPressed: () {
            _loadDashboard();
            _loadEquipos();
          },
          icon: const Icon(Icons.refresh),
          label: const Text('Actualizar datos'),
        ),
        const SizedBox(height: 20),

        // 🔹 Tabla de equipos activos/inactivos
        const Text(
          "📡 Equipos conectados e inactivos",
          style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
        ),
        const SizedBox(height: 10),
        _loadingEquipos
            ? const Center(child: CircularProgressIndicator())
            : _equipos.isEmpty
                ? const Text('No hay equipos registrados.')
                : SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: DataTable(
                      columns: const [
                        DataColumn(label: Text('MAC Address')),
                        DataColumn(label: Text('Módulo')),
                        DataColumn(label: Text('Rol')),
                        DataColumn(label: Text('Estado')),
                        DataColumn(label: Text('Última conexión')),
                      ],
                      rows: _equipos.map((e) {
                        final activo = e['activo'] == 1;
                        return DataRow(
                          cells: [
                            DataCell(Text(e['mac_address'] ?? '-')),
                            DataCell(Text(e['modulo'] ?? '-')),
                            DataCell(Text(e['rol'] ?? '-')),
                            DataCell(Container(
                              padding: const EdgeInsets.symmetric(
                                  horizontal: 8, vertical: 4),
                              decoration: BoxDecoration(
                                color: activo
                                    ? Colors.green.shade100
                                    : Colors.red.shade100,
                                borderRadius: BorderRadius.circular(8),
                              ),
                              child: Text(
                                activo ? 'Activo' : 'Inactivo',
                                style: TextStyle(
                                  color: activo ? Colors.green : Colors.red,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                            )),
                            DataCell(Text(
                              e['ultima_conexion'] != null
                                  ? DateFormat('yyyy-MM-dd HH:mm:ss').format(
                                      DateTime.parse(e['ultima_conexion']))
                                  : '-',
                            )),
                          ],
                        );
                      }).toList(),
                    ),
                  ),
      ],
    ),
  );
}


  Widget _cardDashboard(String title, String value) {
    return Card(
      elevation: 4,
      child: Container(
        padding: const EdgeInsets.all(16),
        width: 220,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(title, style: const TextStyle(color: Colors.black54)),
            const SizedBox(height: 8),
            Text(value, style: const TextStyle(fontSize: 28, fontWeight: FontWeight.bold)),
          ],
        ),
      ),
    );
  }

  Widget _buildUsuarios() {
    return SingleChildScrollView(
      child: Column(
        children: [
          const Text("👤 Gestión de usuarios", style: TextStyle(fontSize: 20)),
          const SizedBox(height: 12),

          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Form(
                key: _formUsuarioKey,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'Crear usuario',
                      style: TextStyle(fontWeight: FontWeight.bold),
                    ),
                    const SizedBox(height: 12),

                    /// Usuario
                    TextFormField(
                      controller: _nuevoUsuarioCtrl,
                      decoration: const InputDecoration(
                        labelText: 'Usuario (login)',
                      ),
                      validator: (v) =>
                          v == null || v.trim().isEmpty
                              ? 'Ingrese usuario'
                              : null,
                    ),
                    const SizedBox(height: 8),

                    /// Contraseña
                    TextFormField(
                      controller: _nuevoPassCtrl,
                      decoration: const InputDecoration(
                        labelText: 'Contraseña',
                      ),
                      obscureText: true,
                      validator: _validarPassword,
                    ),
                    const SizedBox(height: 8),

                    /// Cargo (ENUM real de la BD)
                    DropdownButtonFormField<String>(
                      value: _nuevoCargo,
                      decoration: const InputDecoration(labelText: 'Cargo'),
                      items: const [
                        DropdownMenuItem(
                          value: 'admin',
                          child: Text('Administrador'),
                        ),
                        DropdownMenuItem(
                          value: 'recep',
                          child: Text('Recepción'),
                        ),
                        DropdownMenuItem(
                          value: 'radiografia',
                          child: Text('Radiografía'),
                        ),
                        DropdownMenuItem(
                          value: 'ecografia',
                          child: Text('Ecografía'),
                        ),
                        DropdownMenuItem(
                          value: 'mamografia',
                          child: Text('Mamografía'),
                        ),
                        DropdownMenuItem(
                          value: 'osteodensitrometria',
                          child: Text('Osteodensitometría'),
                        ),
                      ],
                      onChanged: (v) =>
                          setState(() => _nuevoCargo = v ?? 'recep'),
                    ),

                    const SizedBox(height: 16),

                    _creatingUser
                        ? const Center(child: CircularProgressIndicator())
                        : SizedBox(
                            width: double.infinity,
                            child: ElevatedButton.icon(
                              onPressed: _crearUsuario,
                              icon: const Icon(Icons.person_add),
                              label: const Text('Crear usuario'),
                            ),
                          ),
                  ],
                ),
              ),
            ),
          ),

          const SizedBox(height: 16),
          const Text('Lista de usuarios (TODO)'),
        ],
      ),
    );
  }


  Widget _buildReportes() {

  final df = DateFormat('yyyy-MM-dd');

  return Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [

      const Text(
        "📊 Generar reporte Excel",
        style: TextStyle(fontSize: 22, fontWeight: FontWeight.bold),
      ),

      const SizedBox(height: 10),

      const Text(
        "Seleccione el rango de fechas para generar el reporte del sistema.",
        style: TextStyle(color: Colors.grey),
      ),

      const SizedBox(height: 20),

      Card(
        elevation: 3,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(12),
        ),

        child: Padding(
          padding: const EdgeInsets.all(16),

          child: Column(
            children: [

              Row(
                children: [

                  Expanded(
                    child: InkWell(
                      onTap: _pickFechaInicio,
                      child: InputDecorator(
                        decoration: const InputDecoration(
                          labelText: 'Fecha inicio',
                          prefixIcon: Icon(Icons.date_range),
                          border: OutlineInputBorder(),
                        ),
                        child: Text(
                          _fechaInicio == null
                              ? 'Seleccionar'
                              : df.format(_fechaInicio!),
                        ),
                      ),
                    ),
                  ),

                  const SizedBox(width: 12),

                  Expanded(
                    child: InkWell(
                      onTap: _pickFechaFin,
                      child: InputDecorator(
                        decoration: const InputDecoration(
                          labelText: 'Fecha fin',
                          prefixIcon: Icon(Icons.date_range),
                          border: OutlineInputBorder(),
                        ),
                        child: Text(
                          _fechaFin == null
                              ? 'Seleccionar'
                              : df.format(_fechaFin!),
                        ),
                      ),
                    ),
                  ),
                ],
              ),

              const SizedBox(height: 20),

              SizedBox(
                width: double.infinity,
                height: 48,
                child: ElevatedButton.icon(

                  icon: _generandoReporte
                      ? const SizedBox(
                          height: 20,
                          width: 20,
                          child: CircularProgressIndicator(
                            strokeWidth: 2,
                            color: Colors.white,
                          ),
                        )
                      : const Icon(Icons.download),

                  label: Text(
                    _generandoReporte
                        ? 'Generando...'
                        : 'Descargar Excel',
                  ),

                  onPressed: _generandoReporte
                      ? null
                      : _generarReporte,
                ),
              ),

              const SizedBox(height: 12),

              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: Colors.blue.shade50,
                  borderRadius: BorderRadius.circular(8),
                ),
                child: const Row(
                  children: [
                    Icon(Icons.info_outline, color: Colors.blue),
                    SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        "El archivo Excel incluirá resumen, turnos, usuarios y equipos del sistema.",
                        style: TextStyle(fontSize: 13),
                      ),
                    ),
                  ],
                ),
              ),

            ],
          ),
        ),
      )
    ],
  );
}

  Widget _buildHistorial() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Text("🕓 Historial de cambios", style: TextStyle(fontSize: 20)),
        const SizedBox(height: 12),
        _loadingHistorial
            ? const Center(child: CircularProgressIndicator())
            : Expanded(
                child: ListView.builder(
                  itemCount: _historial.length,
                  itemBuilder: (context, i) {
                    final h = _historial[i];
                    final fecha = h['fecha'] != null
                        ? DateFormat('yyyy-MM-dd HH:mm')
                            .format(DateTime.parse(h['fecha']))
                        : '-';

                    return Card(
                      child: ListTile(
                        leading: const Icon(Icons.history),
                        title: Text(h['accion'] ?? '-'),
                        subtitle: Text(
                          '${h['usuario'] ?? '-'}'
                          '${h['detalle'] != null ? '\n${h['detalle']}' : ''}',
                        ),
                        trailing: Text(fecha, style: const TextStyle(fontSize: 12)),
                      ),
                    );
                  },
                ),
              ),
      ],
    );
  }


  Widget _buildConfiguracion() {
    return const Center(child: Text("⚙️ Configuración del sistema (opciones)"));
  }
}
