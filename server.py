"""Local transport for the C++ perception library."""
import ctypes as c
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import json
from threading import Lock

# OpenCV DNN mutates its cached network between setInput and forward.
model_lock = Lock()
controller_lock = Lock()

root = Path(__file__).resolve().parent
brain = c.CDLL(str(root / 'brain.so'))
brain.perceive.argtypes = [c.c_void_p, c.c_void_p, c.c_int, c.POINTER(c.c_float), c.c_double]
offset = 12 + 640*360*4
assets = {'/urban.js': ('urban.js','text/javascript'), '/lane.js': ('lane.js','text/javascript'), '/': ('index.html','text/html'), '/style.css': ('style.css','text/css'),
          '/lab.js': ('lab.js','text/javascript'), '/rover.js': ('rover.js','text/javascript')}


def observe(frame, prior=0):
    n, tail = divmod(len(frame)-offset, 20)
    if tail or not 0 <= n <= 720*48:
        raise ValueError('bad sensor packet')
    buf = c.create_string_buffer(frame)
    result = (c.c_float*17)()
    with controller_lock:
        status = brain.perceive(c.byref(buf,12), c.byref(buf,offset), n, result, prior)
    if status:
        raise ValueError('check ONNX model and OpenCV')
    return list(result)


class Lab(BaseHTTPRequestHandler):
    def reply(self, body, mime):
        self.send_response(200)
        self.send_header('Content-Type', mime+'; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path not in assets:
            return self.send_error(404)
        name, mime = assets[self.path]
        self.reply((root/name).read_bytes(), mime)

    def do_POST(self):
        if self.path not in ('/observe','/inspect') or self.headers.get('Origin') != 'http://127.0.0.1:8765':
            return self.send_error(403)
        try:
            size = int(self.headers.get('Content-Length', '0'))
        except ValueError:
            return self.send_error(400)
        if self.path == '/inspect':
            if size != offset-12:
                return self.send_error(400)
            image = self.rfile.read(size)
            if len(image) != size:
                return self.send_error(400)
            try:
                from perception import inspect
                with model_lock:
                    result = inspect(image, self.headers.get("X-Compare") == "1")
            except ImportError:
                result = {"error": "OpenCV unavailable. Start with the Webots lane environment."}
            return self.reply(json.dumps(result).encode(), 'application/json')
        if not offset <= size <= offset+720*48*20:
            return self.send_error(400)
        try:
            self.reply(json.dumps(observe(self.rfile.read(size),float(self.headers.get("X-Lane-Centre","0")))).encode(), 'application/json')
        except ValueError as exc:
            self.send_error(400, str(exc))

    def log_message(self, *args):
        pass


if __name__ == '__main__':
    import sys
    if len(sys.argv) > 1:
        for path in sys.argv[1:]:
            print(path, observe(Path(path).read_bytes()))
    else:
        print('Drive Lab at http://127.0.0.1:8765')
        ThreadingHTTPServer(('127.0.0.1',8765), Lab).serve_forever()
