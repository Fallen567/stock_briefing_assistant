"""Exercise a built package without launching Edge or touching the user's portfolio."""
from pathlib import Path
import subprocess
import sys
import time
from urllib.request import urlopen

here = Path(__file__).resolve().parent
package = max(p for p in (here / "dist").glob("PSX-*") if p.is_dir())
with subprocess.Popen([sys.executable, "server.py", "--check"], cwd=package, stdin=subprocess.PIPE) as server:
    try:
        for attempt in range(100):
            if server.poll() is not None:
                raise RuntimeError("Check service failed to start")
            try:
                with urlopen("http://127.0.0.1:8796/health", timeout=1) as response:
                    if response.status == 200:
                        break
            except OSError:
                time.sleep(.25)
        else:
            raise TimeoutError("Desktop service did not become ready")
        subprocess.run(["npm.cmd", "run", "e2e", "--", "--config", "playwright.desktop.config.ts"],
                       check=True, cwd=here.parent / "frontend")
    finally:
        server.stdin.close()
