class AppConfig {
  static const String serverIP = '192.168.80.80';
  static const int serverPort = 3000;

  static String get baseUrl => 'http://$serverIP:$serverPort/api';
}
