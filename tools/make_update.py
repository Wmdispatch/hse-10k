#!/usr/bin/env python3
"""Pack the built website (dist/) as the update that installed Android apps download.

Writes dist/app/hse10k-VERSION.zip and dist/app/update.json. Run after `npm run build`.
Usage: tools/make_update.py [DIST]
"""
import hashlib, io, json, pathlib, re, shutil, sys, zipfile

root = pathlib.Path(__file__).resolve().parent.parent
dist = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else root / 'dist'
version = json.loads((dist / 'version.json').read_text())['version']
native = int(re.search(r'NATIVE_LEVEL = (\d+);', (root / 'android-src/AppUpdatePlugin.java').read_text())[1])

shutil.rmtree(dist / 'app', ignore_errors=True)
buf = io.BytesIO()
with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for f in sorted(p for p in dist.rglob('*') if p.is_file()):
        z.write(f, f.relative_to(dist).as_posix())
data = buf.getvalue()
(dist / 'app').mkdir()
(dist / 'app' / f'hse10k-{version}.zip').write_bytes(data)
info = {'version': version, 'native': native, 'sha256': hashlib.sha256(data).hexdigest(), 'size': len(data)}
(dist / 'app' / 'update.json').write_text(json.dumps(info))
print(info)
