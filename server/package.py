"""Produce an offline runtime ZIP from an explicit allowlist. Run npm ci first."""
from pathlib import Path
import json
import subprocess
import sys
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
subprocess.run([sys.executable, "-X", "utf8", "workers/build.py", "--node"], cwd=root, check=True)
ws = root / "server/node_modules/ws"
version = json.loads((ws / "package.json").read_text(encoding="utf8"))["version"]
expected = json.loads((root / "server/package.json").read_text(encoding="utf8"))["dependencies"]["ws"]
if version != expected:
    raise SystemExit("Run npm ci in server first")
paths = [root / s for s in (
    "server/server.cjs", "server/package.json", "server/package-lock.json",
    "server/mail-agent.mjs", "server/mail-flow.html", "server/test.mjs", "workers/dist/office.mjs", "start.cmd",
    "server/README.md", "workers/OPERATIONS.md")]
paths.extend(ws / name for name in ("index.js", "wrapper.mjs", "browser.js", "package.json", "LICENSE"))
paths.extend((ws / "lib").glob("*.js"))
paths.extend(p for p in (root / "workers/art").glob("*.png") if p.name!="apple-touch-icon.png")
output = root / "server/dist/virtualoffice.zip"
output.parent.mkdir(exist_ok=True)
with ZipFile(output, "w", compression=ZIP_DEFLATED) as archive:
    for path in sorted(paths):
        if path == root / "server/README.md":
            archive.writestr("README.md", path.read_text(encoding="utf8").replace("../workers/", "workers/").replace("(mail-flow.html)", "(server/mail-flow.html)").split("## ソースからの起動")[0])
        else:
            archive.write(path, path.relative_to(root))
print(output)
