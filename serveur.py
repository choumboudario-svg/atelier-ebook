# Lance l'appli sur ce PC, sans jamais laisser le navigateur garder une ancienne version.
import http.server, os, sys


class Serveur(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


os.chdir(os.path.dirname(os.path.abspath(__file__)))
port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
http.server.ThreadingHTTPServer(("127.0.0.1", port), Serveur).serve_forever()
