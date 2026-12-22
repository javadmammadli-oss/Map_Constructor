"""Yerli şəbəkə hostu: redaktoru və xəritələri eyni şəbəkədəki başqa kompüter / telefona açır.

İşə salmaq:   python host.py [port]      (standart port 8765)  — və ya paylas.bat
Ünvanlar:     http://<bu-kompüterin-IP>:8765/index.html?view3d=maps/XERITE.seatmap.json   (yalnız 3D)
              http://<bu-kompüterin-IP>:8765/index.html?preview=maps/XERITE.seatmap.json  (Preview)
Əlavə yollar: /__lan  -> {"ips": [...], "port": N}      /__maps -> maps qovluğundakı .json fayllar
Keş söndürülüb (həmişə ən yeni fayl): başqa kompüterdə yenilənmiş xəritə dərhal görünsün.
"""
import json
import os
import socket
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")   # Windows konsolunda Azərbaycan hərfləri xəta verməsin
except Exception:
    pass

ROOT = os.path.dirname(os.path.abspath(__file__))
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8765


def lan_ips():
    ips = []
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))          # paket göndərilmir; yalnız aktiv şəbəkə interfeysi seçilir
        ips.append(s.getsockname()[0])
        s.close()
    except Exception:
        pass
    try:
        for ip in socket.gethostbyname_ex(socket.gethostname())[2]:
            if ip not in ips:
                ips.append(ip)
    except Exception:
        pass

    def private(ip):
        p = ip.split(".")
        return ip.startswith("192.168.") or ip.startswith("10.") or (ip.startswith("172.") and len(p) > 1 and 16 <= int(p[1]) <= 31)
    ips = [ip for ip in ips if private(ip)]
    return ips


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=ROOT, **k)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("Access-Control-Allow-Origin", "*")
        super().end_headers()

    def _json(self, obj):
        data = json.dumps(obj).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path == "/__lan":
            return self._json({"ips": lan_ips(), "port": PORT})
        if path == "/__maps":
            out = []
            d = os.path.join(ROOT, "maps")
            if os.path.isdir(d):
                for n in sorted(os.listdir(d)):
                    if n.lower().endswith(".json"):
                        fp = os.path.join(d, n)
                        out.append({"name": n, "size": os.path.getsize(fp), "mtime": int(os.path.getmtime(fp) * 1000)})
            return self._json({"maps": out})
        return super().do_GET()

    def log_message(self, fmt, *args):
        pass


if __name__ == "__main__":
    srv = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    print("Host işləyir: port %d" % PORT)
    for ip in lan_ips():
        print("  Redaktor: http://%s:%d/index.html" % (ip, PORT))
        print("  3D:       http://%s:%d/index.html?view3d=maps/XERITE.seatmap.json" % (ip, PORT))
    print("Dayandırmaq üçün bu pəncərəni bağlayın (Ctrl+C).")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
