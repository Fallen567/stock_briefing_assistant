"""Build the Windows ZIP from an allowlist. Never package the working database or .env."""
from datetime import datetime
import os
from pathlib import Path
import shutil
import subprocess
import zipfile

here = Path(__file__).resolve().parent
backend = here.parent / "backend"
out = here / "dist" / datetime.now().strftime("PSX-%Y%m%d-%H%M%S")
out.mkdir(parents=True)
for filename in ("server.py", "Setup.cmd", "README.md"):
    shutil.copy2(here / filename, out)
for file in [backend / "requirements.txt", backend / "requirements-runtime.txt", *(backend / "app").rglob("*.py"), *(backend / "config").glob("*.yaml")]:
    dest = out / "backend" / file.relative_to(backend)
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(file, dest)
compiler = Path(os.environ["WINDIR"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
subprocess.run([compiler, "/nologo", "/target:winexe", f"/out:{out / 'PSX Briefing.exe'}",
                "/reference:System.Windows.Forms.dll", "/reference:System.Drawing.dll", here / "Launcher.cs"], check=True)
subprocess.run(["npm.cmd", "run", "build", "--", "--outDir", str(out / "web")],
               cwd=here.parent / "frontend", check=True, env=dict(os.environ, VITE_API_URL="http://127.0.0.1:8796"))
with zipfile.ZipFile(out.with_suffix(".zip"), "w", zipfile.ZIP_DEFLATED) as archive:
    for file in out.rglob("*"):
        if file.is_file():
            if file.name.startswith(".env") or file.suffix in {".db", ".sqlite3"}:
                raise ValueError("Unexpected private file in package")
            archive.write(file, file.relative_to(out.parent))
print(out.with_suffix(".zip"))
