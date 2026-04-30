import 'package:flutter/material.dart';
import 'pages/solicitarturnopage.dart';

void main() {
  runApp(const TurneroApp());
}

class TurneroApp extends StatelessWidget {
  const TurneroApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      debugShowCheckedModeBanner: false,
      title: 'Solicitar Turno',
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(seedColor: Colors.blue),
        useMaterial3: true,
      ),
      home: const SolicitarTurnoPage(),
    );
  }
}
