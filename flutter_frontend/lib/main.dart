import 'package:flutter/material.dart';
import 'pages/login_page.dart';
import 'pages/admin_page.dart';
import 'pages/recepcionista1_page.dart';
import 'pages/recepcionista2_page.dart';
import 'pages/recepcionista3_page.dart';
import 'pages/recepcionista4_page.dart';
import 'pages/mamografia_page.dart';
import 'pages/ecografia1_page.dart';
import 'pages/ecografia2_page.dart';
import 'pages/ecografia3_page.dart';
import 'pages/osteodensitometria_page.dart';
import 'pages/radiografia_page.dart';
import 'pages/cambiar_credenciales_page.dart';
import 'pages/serviciosmultiples.dart';
void main() {
  runApp(const MyApp());
}

class MyApp extends StatelessWidget {
  const MyApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Sistema de Turnos',
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(seedColor: Colors.indigo),
        useMaterial3: true,
      ),
      debugShowCheckedModeBanner: false,
      initialRoute: '/',
      routes: {
        '/': (context) => const LoginPage(),
        '/admin': (context) => const AdminPage(),
        '/cambiar-credenciales': (context) => const CambiarCredencialesPage(),

        // Recepcionistas (A–D)
        '/recepcionistaa': (context) => const Recepcionista1Page(),
        '/recepcionistab': (context) => const Recepcionista2Page(),
        '/recepcionistac': (context) => const Recepcionista3Page(),
        '/recepcionistad': (context) => const Recepcionista4Page(),

        // Ecografías (A–C)
        '/ecografiaa': (context) => const Ecografia1Page(),
        '/ecografiab': (context) => const Ecografia2Page(),
        '/ecografiac': (context) => const Ecografia3Page(),

        // Otros módulos
        '/radiografia': (context) => const RadiografiaPage(),
        '/mamografia': (context) => const MamografiaPage(),
        '/osteodensitometria': (context) => const OsteodensitometriaPage(),
        '/serviciosmultiples': (context) => const Serviciosmultiples(),
      },


    );
  }
}
