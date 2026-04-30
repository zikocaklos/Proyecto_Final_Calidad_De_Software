import 'package:shared_preferences/shared_preferences.dart';

Future<Map<String, String>> getHeaders() async {
  final prefs = await SharedPreferences.getInstance();

  final userId = prefs.getInt('userId');
  final token = prefs.getString('token');

  Map<String, String> headers = {
    'Content-Type': 'application/json',
  };

  if (userId != null) {
    headers['x-user-id'] = userId.toString();
  }

  if (token != null) {
    headers['Authorization'] = 'Bearer $token';
  }

  print('📤 HEADERS GENERADOS: $headers');

  return headers;
}