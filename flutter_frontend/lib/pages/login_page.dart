import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../services/api_service.dart';
import 'dart:convert';
import 'dart:io';
import '../services/socket_service.dart';
import '../config/app_config.dart';


class LoginPage extends StatefulWidget {
  const LoginPage({super.key});

  @override
  State<LoginPage> createState() => _LoginPageState();
}

class _LoginPageState extends State<LoginPage> {
  final TextEditingController usuarioCtrl = TextEditingController();
  final TextEditingController passwordCtrl = TextEditingController();
  final ApiService api = ApiService();
  bool isLoading = false;
  String? errorMsg;

  Future<void> _login() async {
    setState(() {
      isLoading = true;
      errorMsg = null;
    });

    try {
      // 📂 Leer configuración local (config.json generado por el instalador)
      final file = File(r'C:\Program Files\Imagenologia\flutter_frontend\config.json');
      Map<String, dynamic>? localConfig;

      if (await file.exists()) {
        final content = await file.readAsString();
        localConfig = json.decode(content);
      }

      final macAddress = localConfig?['mac_address'] ?? '';
      final rol = localConfig?['rol'] ?? '';
      final modulo = localConfig?['modulo'] ?? '';

      print('💻 Config detectada: MAC=$macAddress, ROL=$rol, MÓDULO=$modulo');

      // 🧠 Login con MAC incluida
      final res = await api.login(
        usuarioCtrl.text.trim(),
        passwordCtrl.text.trim(),
        macAddress: macAddress,
      );

      setState(() => isLoading = false);

      if (res['success'] == true) {
        final prefs = await SharedPreferences.getInstance();
      // ================= SOCKET =================
      final socketService = SocketService();

      final serverUrl = '${AppConfig.baseUrl}';

      // 1️⃣ Inicializar socket
      socketService.initSocket(serverUrl);

      // 2️⃣ Conectar socket
      socketService.connect();

      // 3️⃣ Unirse a la sala de recepción si aplica
      if (rol == 'recepcionista' && modulo.isNotEmpty) {
        socketService.joinRecepcion(modulo);
      }
      // =========================================


        // Guardamos datos clave si existen
        if (res['token'] != null) await prefs.setString('token', res['token']);
        if (res['id'] != null) {
          await prefs.setInt('userId', res['id']);
        } else if (res['userId'] != null) {
          await prefs.setInt('userId', res['userId']);
        }

        // 🔹 Primer login → cambiar credenciales
        if (res['primerLogin'] == true) {
          await prefs.setBool('credencialesActualizadas', false);
          Navigator.pushReplacementNamed(context, '/cambiar-credenciales');
          return;
        }
      

        // 🔹 Redirección según `redirectPage` enviado por backend
        final redirectRaw = (res['redirectPage'] ?? '').toString();
        final redirect = redirectRaw.toLowerCase().replaceAll(' ', '');

        print('🔀 Redirección solicitada por backend: $redirectRaw');
        print('🔄 Ruta normalizada: $redirect');

        // Mapear las rutas que envía el backend a las que tienes registradas
        final routeMap = {
          '/admin': '/admin',
          '/recepcionistaa': '/recepcionistaa',
          '/recepcionistab': '/recepcionistab',
          '/recepcionistac': '/recepcionistac',
          '/recepcionistad': '/recepcionistad',
          '/ecografiaa': '/ecografiaa',
          '/ecografiab': '/ecografiab',
          '/ecografiac': '/ecografiac',
          '/radiografia': '/radiografia',
          '/mamografia': '/mamografia',
          '/osteodensitometria': '/osteodensitometria',
          '/serviciosmultiples': '/serviciosmultiples',
        };

        final route = routeMap[redirect];
        if (route != null) {
          Navigator.pushReplacementNamed(context, route);
        } else {
          setState(() {
            errorMsg = '⚠️ No se encontró una página válida para este usuario ($redirectRaw).';
          });
        }


      } else {
        setState(() {
          errorMsg = res['message'] ?? 'Credenciales incorrectas';
        });
      }
    } catch (e) {
      setState(() {
        isLoading = false;
        errorMsg = '❌ Error al conectar: $e';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.grey[200],
      body: Center(
        child: SingleChildScrollView( // 🧩 evita desbordamiento visual
          child: Card(
            elevation: 8,
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
            margin: const EdgeInsets.all(24),
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: SizedBox(
                width: 340,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Text(
                      'Iniciar Sesión',
                      style: TextStyle(fontSize: 26, fontWeight: FontWeight.bold),
                    ),
                    const SizedBox(height: 24),
                    TextField(
                      controller: usuarioCtrl,
                      decoration: const InputDecoration(
                        labelText: 'Usuario',
                        prefixIcon: Icon(Icons.person),
                      ),
                    ),
                    const SizedBox(height: 16),
                    TextField(
                      controller: passwordCtrl,
                      obscureText: true,
                      decoration: const InputDecoration(
                        labelText: 'Contraseña',
                        prefixIcon: Icon(Icons.lock),
                      ),
                    ),
                    const SizedBox(height: 24),
                    if (errorMsg != null)
                      Text(
                        errorMsg!,
                        style: const TextStyle(color: Colors.red),
                        textAlign: TextAlign.center,
                      ),
                    const SizedBox(height: 12),
                    ElevatedButton(
                      onPressed: isLoading ? null : _login,
                      style: ElevatedButton.styleFrom(
                        backgroundColor: Colors.indigo,
                        minimumSize: const Size(double.infinity, 48),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(12),
                        ),
                      ),
                      child: isLoading
                          ? const CircularProgressIndicator(color: Colors.white)
                          : const Text(
                              'Entrar',
                              style: TextStyle(color: Colors.white),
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
