import 'package:flutter/material.dart';
import 'package:dio/dio.dart';
import '../config/app_config.dart';


class SolicitarTurnoPage extends StatefulWidget {
  const SolicitarTurnoPage({super.key});

  @override
  State<SolicitarTurnoPage> createState() => _SolicitarTurnoPageState();
}

class _SolicitarTurnoPageState extends State<SolicitarTurnoPage> {
  final _formKey = GlobalKey<FormState>();

  final _nombreCtrl = TextEditingController();
  final _cedulaCtrl = TextEditingController();
  bool redCorrecta = true;

  String _estudio = 'Radiografía';
  String _financiamiento = 'EPS';
  String _preferencial = 'NO';

  final Dio dio = Dio(BaseOptions(baseUrl: AppConfig.baseUrl));

  @override
  void initState() {
    super.initState();
    verificarRed();
  }

  Future<bool> backendDisponible() async {
    try {
      final res = await dio.get(
        '/api/ping',
        options: Options(
          sendTimeout: const Duration(seconds: 2),
          receiveTimeout: const Duration(seconds: 2),
        ),
      );
      return res.statusCode == 200;
    } catch (_) {
      return false;
    }
  }

  Future<void> _refreshApp() async {
  ScaffoldMessenger.of(context).showSnackBar(
    const SnackBar(
      content: Text('🔄 Verificando conexión...'),
      duration: Duration(seconds: 2),
    ),
  );

  await verificarRed();

  _formKey.currentState?.reset();
  _nombreCtrl.clear();
  _cedulaCtrl.clear();

  ScaffoldMessenger.of(context).showSnackBar(
    SnackBar(
      content: Text(
        redCorrecta
            ? '✅ Conexión restablecida'
            : '❌ Sin conexión con el servidor',
      ),
      backgroundColor: redCorrecta ? Colors.green : Colors.red,
      duration: const Duration(seconds: 3),
    ),
  );
}


  Future<void> verificarRed() async {
    final ok = await backendDisponible();
    setState(() {
      redCorrecta = ok;
    });
  }

  Future<void> _enviarTurno() async {
    if (!_formKey.currentState!.validate()) return;

    final ok = await backendDisponible();

    if (!ok) {
      setState(() => redCorrecta = false);

      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text(
            '🚫 RED INCORRECTA\nConéctese a la red autorizada de la clínica.',
          ),
          backgroundColor: Colors.redAccent,
          duration: Duration(seconds: 4),
        ),
      );
      return;
    }

    setState(() => redCorrecta = true);

    try {
      final res = await dio.post('/api/solicitar-turno', data: {
        'nombre': _nombreCtrl.text.trim(),
        'cedula': _cedulaCtrl.text.trim(),
        'estudio': _estudio,
        'financiamiento': _financiamiento,
        'preferencial': _preferencial,
      });

      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(res.data['message'] ?? 'Turno generado'),
          backgroundColor: Colors.green,
        ),
      );

      _formKey.currentState!.reset();
      _nombreCtrl.clear();
      _cedulaCtrl.clear();
    } catch (_) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('❌ Error inesperado del servidor'),
          backgroundColor: Colors.red,
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.grey.shade100,
      appBar: AppBar(
        elevation: 0,
        backgroundColor: Colors.blue.shade100,
        actions: [
          IconButton(
            icon: const Icon(Icons.refresh),
            tooltip: 'Actualizar conexión',
            onPressed: _refreshApp,
          ),
        ],
      ),
      body: Column(
        children: [
          // 🔷 HEADER
           if (!redCorrecta)
            Container(
              padding: const EdgeInsets.all(12),
              margin: const EdgeInsets.only(bottom: 12),
              decoration: BoxDecoration(
                color: Colors.red.shade100,
                borderRadius: BorderRadius.circular(8),
              ),
              child: const Text(
                '⚠️ Este dispositivo NO está conectado a la red autorizada.\n'
                'No se pueden generar turnos.',
                style: TextStyle(color: Colors.red),
                textAlign: TextAlign.center,
              ),
            ),
          Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(vertical: 24),
            decoration: BoxDecoration(
              color: Colors.blue.shade100,
              borderRadius: const BorderRadius.only(
                bottomLeft: Radius.circular(24),
                bottomRight: Radius.circular(24),
              ),
            ),
            child: Column(
              children: const [
                Text(
                  'Imagenología del Huila',
                  style: TextStyle(
                    fontSize: 22,
                    fontWeight: FontWeight.bold,
                    color: Colors.blueAccent,
                  ),
                ),
                SizedBox(height: 6),
                Text(
                  'Solicitar Turno',
                  style: TextStyle(
                    fontSize: 16,
                    color: Colors.black87,
                  ),
                ),
              ],
            ),
          ),
          // 📋 FORMULARIO
          Expanded(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Form(
                key: _formKey,
                child: ListView(
                  children: [
                    TextFormField(
                      controller: _nombreCtrl,
                      decoration: const InputDecoration(
                        labelText: 'Nombre completo',
                        border: OutlineInputBorder(),
                      ),
                      validator: (v) =>
                          v!.isEmpty ? 'Campo obligatorio' : null,
                    ),
                    const SizedBox(height: 12),

                    TextFormField(
                      controller: _cedulaCtrl,
                      keyboardType: TextInputType.number,
                      decoration: const InputDecoration(
                        labelText: 'Documento',
                        border: OutlineInputBorder(),
                      ),
                      validator: (v) =>
                          v!.isEmpty ? 'Campo obligatorio' : null,
                    ),
                    const SizedBox(height: 12),

                    DropdownButtonFormField(
                      value: _estudio,
                      decoration: const InputDecoration(
                        labelText: 'Tipo de estudio',
                        border: OutlineInputBorder(),
                      ),
                      items: const [
                        'Radiografía',
                        'Mamografía',
                        'Ecografía',
                        'Osteodensitometría',
                      ]
                          .map((e) =>
                              DropdownMenuItem(value: e, child: Text(e)))
                          .toList(),
                      onChanged: (v) => setState(() => _estudio = v!),
                    ),
                    const SizedBox(height: 12),

                    DropdownButtonFormField(
                      value: _financiamiento,
                      decoration: const InputDecoration(
                        labelText: 'Financiamiento',
                        border: OutlineInputBorder(),
                      ),
                      items: const [
                        'EPS',
                        'MP',
                        'ASEG',
                        'PART',
                        'MAG',
                        'IPS',
                        'AGENDAMIENTO',
                      ]
                          .map((e) =>
                              DropdownMenuItem(value: e, child: Text(e)))
                          .toList(),
                      onChanged: (v) => setState(() => _financiamiento = v!),
                    ),
                    const SizedBox(height: 12),

                    DropdownButtonFormField(
                      value: _preferencial,
                      decoration: const InputDecoration(
                        labelText: 'Preferencial',
                        border: OutlineInputBorder(),
                      ),
                      items: const ['SI', 'NO']
                          .map((e) =>
                              DropdownMenuItem(value: e, child: Text(e)))
                          .toList(),
                      onChanged: (v) => setState(() => _preferencial = v!),
                    ),
                    const SizedBox(height: 24),
                    ElevatedButton.icon(
                      icon: const Icon(Icons.send),
                      label: const Text('Solicitar Turno'),
                      onPressed: redCorrecta ? _enviarTurno : null,
                      style: ElevatedButton.styleFrom(
                        padding: const EdgeInsets.symmetric(vertical: 14),
                        textStyle: const TextStyle(fontSize: 16),
                        backgroundColor: redCorrecta ? Colors.blue : Colors.grey,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
