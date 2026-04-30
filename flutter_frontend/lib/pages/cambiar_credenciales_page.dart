import 'package:flutter/material.dart';
import 'package:dio/dio.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:flutter_frontend/config/app_config.dart';

class CambiarCredencialesPage extends StatefulWidget {
  const CambiarCredencialesPage({super.key});

  @override
  State<CambiarCredencialesPage> createState() => _CambiarCredencialesPageState();
}

class _CambiarCredencialesPageState extends State<CambiarCredencialesPage> {
  final _formKey = GlobalKey<FormState>();
  final _usuarioController = TextEditingController();
  final _actualController = TextEditingController();
  final _nuevaController = TextEditingController();
  final _confirmarController = TextEditingController();

  bool _loading = false;
  String? _mensaje;

  // 👁️ control de visibilidad de contraseñas
  bool _verActual = false;
  bool _verNueva = false;
  bool _verConfirmar = false;

  final Dio dio = Dio(BaseOptions(baseUrl: AppConfig.baseUrl));

  @override
  void dispose() {
    _usuarioController.dispose();
    _actualController.dispose();
    _nuevaController.dispose();
    _confirmarController.dispose();
    super.dispose();
  }

  // ✅ Validador de contraseña
  String? _validarPassword(String? v) {
    if (v == null || v.isEmpty) return 'Ingrese una contraseña';
    if (v.length < 6) return 'Mínimo 6 caracteres';

    final hasUpper = RegExp(r'[A-Z]').hasMatch(v);
    final hasDigit = RegExp(r'\d').hasMatch(v);
    const String specialChars = "!@#\$%&=\\-_+[]{};:'\",.<>/?\\|`~?-";
    final hasSpecial = v.split('').any((c) => specialChars.contains(c));

    if (!hasUpper) return 'Debe contener al menos una letra mayúscula';
    if (!hasDigit) return 'Debe contener al menos un número';
    if (!hasSpecial) return 'Debe contener al menos un carácter especial (#\$%&= u otros)';
    return null;
  }

  Future<void> _cambiarCredenciales() async {
    if (!_formKey.currentState!.validate()) return;

    setState(() {
      _loading = true;
      _mensaje = null;
    });

    try {
      final prefs = await SharedPreferences.getInstance();
      final idUsuario = prefs.getInt('userId');

      if (idUsuario == null) {
        setState(() => _mensaje = "❌ Error: No se encontró el ID del usuario.");
        return;
      }

      final response = await dio.post(
        '/cambiar-credenciales',
        data: {
          'id': idUsuario,
          'nuevoUsuario': _usuarioController.text.trim(),
          'nuevaPassword': _nuevaController.text.trim(),
        },
      );

      if (response.statusCode == 200 && response.data['success'] == true) {
        // ✅ Limpia cualquier sesión vieja
        await prefs.remove('token');
        await prefs.remove('userId');
        await prefs.remove('cargo');
        await prefs.setBool('credencialesActualizadas', true);

        setState(() => _mensaje = "✅ Credenciales actualizadas correctamente");

        // Regresar al login después de 2 segundos
        Future.delayed(const Duration(seconds: 2), () {
          Navigator.pushReplacementNamed(context, '/');
        });
      } else {
        setState(() =>
            _mensaje = "❌ ${response.data['message'] ?? 'Error al actualizar credenciales'}");
      }
    } catch (e) {
      setState(() => _mensaje = "❌ Error: $e");
    } finally {
      setState(() => _loading = false);
    }
  }

  void _logout() {
    Navigator.pushReplacementNamed(context, '/');
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text("Cambiar Credenciales"),
        backgroundColor: Colors.indigo,
        foregroundColor: Colors.white,
        actions: [
          IconButton(icon: const Icon(Icons.logout), onPressed: _logout)
        ],
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.symmetric(vertical: 24, horizontal: 16),
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 420),
            child: Container(
              padding: const EdgeInsets.all(20),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(12),
                boxShadow: const [
                  BoxShadow(color: Colors.black26, blurRadius: 8, offset: Offset(0, 3))
                ],
              ),
              child: Form(
                key: _formKey,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Text(
                      "Actualizar Usuario y Contraseña",
                      style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold),
                    ),
                    const SizedBox(height: 20),

                    // 🧑 Nuevo usuario
                    TextFormField(
                      controller: _usuarioController,
                      maxLength: 8, // 🔒 límite máximo de 8 caracteres
                      decoration: const InputDecoration(
                        labelText: "Nuevo Usuario (máx. 8 caracteres)",
                        border: OutlineInputBorder(),
                        counterText: '', // oculta contador
                      ),
                      validator: (value) =>
                          value == null || value.isEmpty ? "Ingrese un usuario" : null,
                    ),

                    const SizedBox(height: 15),

                    // 🔐 Contraseña actual
                    TextFormField(
                      controller: _actualController,
                      obscureText: !_verActual,
                      decoration: InputDecoration(
                        labelText: "Contraseña Actual",
                        border: const OutlineInputBorder(),
                        suffixIcon: IconButton(
                          icon: Icon(
                            _verActual ? Icons.visibility_off : Icons.visibility,
                          ),
                          onPressed: () {
                            setState(() => _verActual = !_verActual);
                          },
                        ),
                      ),
                      validator: (value) =>
                          value == null || value.isEmpty ? "Ingrese su contraseña actual" : null,
                    ),

                    const SizedBox(height: 15),

                    // 🔒 Nueva contraseña
                    TextFormField(
                      controller: _nuevaController,
                      obscureText: !_verNueva,
                      decoration: InputDecoration(
                        labelText: "Nueva Contraseña",
                        border: const OutlineInputBorder(),
                        suffixIcon: IconButton(
                          icon: Icon(
                            _verNueva ? Icons.visibility_off : Icons.visibility,
                          ),
                          onPressed: () {
                            setState(() => _verNueva = !_verNueva);
                          },
                        ),
                      ),
                      validator: (value) => _validarPassword(value),
                    ),

                    const SizedBox(height: 15),

                    // ✅ Confirmar contraseña
                    TextFormField(
                      controller: _confirmarController,
                      obscureText: !_verConfirmar,
                      decoration: InputDecoration(
                        labelText: "Confirmar Contraseña",
                        border: const OutlineInputBorder(),
                        suffixIcon: IconButton(
                          icon: Icon(
                            _verConfirmar ? Icons.visibility_off : Icons.visibility,
                          ),
                          onPressed: () {
                            setState(() => _verConfirmar = !_verConfirmar);
                          },
                        ),
                      ),
                      validator: (value) =>
                          value != _nuevaController.text ? "Las contraseñas no coinciden" : null,
                    ),

                    const SizedBox(height: 25),

                    _loading
                        ? const CircularProgressIndicator()
                        : ElevatedButton.icon(
                            // ✅ bloquea el botón mientras carga
                            onPressed: _loading ? null : _cambiarCredenciales,
                            icon: const Icon(Icons.save),
                            label: const Text("Guardar Cambios"),
                            style: ElevatedButton.styleFrom(
                              backgroundColor: Colors.indigo,
                              foregroundColor: Colors.white,
                              minimumSize: const Size(double.infinity, 50),
                            ),
                          ),
                    const SizedBox(height: 15),

                    if (_mensaje != null)
                      Text(
                        _mensaje!,
                        style: TextStyle(
                          color: _mensaje!.startsWith('✅') ? Colors.green : Colors.red,
                        ),
                      ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
