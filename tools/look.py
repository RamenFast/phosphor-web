#!/usr/bin/python3
"""A private headless Thorium for looking at the page. No window on Ben's desk, no sound in his room.
   with Look(width, height, dpr, mobile) as p: p.go(url); p.js("1+1"); p.shot("x.png")"""
import base64, json, os, shutil, signal, subprocess, tempfile, time, urllib.request
import websocket

BIN = "/opt/chromium.org/thorium/thorium"


class Look:
    def __init__(self, w=1440, h=900, dpr=1, mobile=False, flags=(), mute=True, window=False):
        self.size = (w, h, dpr, mobile)
        self.dir = tempfile.mkdtemp(prefix="pw-")
        env = {k: v for k, v in os.environ.items() if k != "LD_LIBRARY_PATH"}
        how = ["--ozone-platform=wayland"] if window else ["--headless=new", "--use-angle=gl-egl", "--ignore-gpu-blocklist"]
        if window:                                        # a real window, only ever on a private stage
            assert os.environ.get("WAYLAND_DISPLAY", "wayland-1") != "wayland-1" and "DISPLAY" not in os.environ, "not on a stage"
        cmd = [BIN, *how, f"--user-data-dir={self.dir}", "--remote-debugging-port=0", "--no-first-run",
               "--autoplay-policy=no-user-gesture-required", "--enable-gpu",
               "--allow-file-access-from-files", f"--window-size={w},{h}", *(["--mute-audio"] if mute else []), *flags, "about:blank"]
        self.proc = subprocess.Popen(cmd, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        f = os.path.join(self.dir, "DevToolsActivePort")
        for _ in range(200):
            if os.path.exists(f) and open(f).read().count("\n"):
                break
            time.sleep(.05)
        self.port = int(open(f).read().split("\n")[0])
        page = [t for t in self.tabs() if t["type"] == "page"][0]
        self.log = []
        self.attach(page["webSocketDebuggerUrl"])
        if not window:
            self.emulate(w, h, dpr, mobile)

    def tabs(self):
        return json.load(urllib.request.urlopen(f"http://127.0.0.1:{self.port}/json/list"))

    def attach(self, url):
        self.ws = websocket.create_connection(url, suppress_origin=True, timeout=120)
        self.n = 0
        for m in ("Page.enable", "Runtime.enable", "Log.enable", "DOM.enable"):
            self.cdp(m)

    def emulate(self, w, h, dpr=1, mobile=False):
        self.cdp("Emulation.setDeviceMetricsOverride", width=w, height=h, deviceScaleFactor=dpr, mobile=mobile)
        if mobile:
            self.cdp("Emulation.setTouchEmulationEnabled", enabled=True, maxTouchPoints=5)

    def cdp(self, method, **params):
        self.n += 1
        self.ws.send(json.dumps({"id": self.n, "method": method, "params": params}))
        while True:
            m = json.loads(self.ws.recv())
            if m.get("id") == self.n:
                if "error" in m:
                    raise RuntimeError(m["error"])
                return m["result"]
            if m.get("method") in ("Runtime.exceptionThrown", "Runtime.consoleAPICalled", "Log.entryAdded"):
                self.log.append(json.dumps(m["params"])[:700])

    def go(self, url, wait=.8):
        self.cdp("Page.navigate", url=url)
        time.sleep(wait)
        for _ in range(100):
            if self.js("document.readyState") == "complete":
                return
            time.sleep(.05)

    def js(self, code, gesture=True):
        r = self.cdp("Runtime.evaluate", expression=code, returnByValue=True, awaitPromise=True, userGesture=gesture)
        if "exceptionDetails" in r:
            raise RuntimeError(json.dumps(r["exceptionDetails"])[:900])
        return r["result"].get("value")

    def shot(self, path):
        d = self.cdp("Page.captureScreenshot", format="png", fromSurface=True)["data"]
        open(path, "wb").write(base64.b64decode(d))

    def file(self, selector, path):
        root = self.cdp("DOM.getDocument")["root"]["nodeId"]
        node = self.cdp("DOM.querySelector", nodeId=root, selector=selector)["nodeId"]
        self.cdp("DOM.setFileInputFiles", nodeId=node, files=[path])

    def __enter__(self):
        return self

    def __exit__(self, *a):
        try:
            os.killpg(self.proc.pid, signal.SIGTERM)
            self.proc.wait(5)
        except Exception:
            os.killpg(self.proc.pid, signal.SIGKILL)
        shutil.rmtree(self.dir, ignore_errors=True)
