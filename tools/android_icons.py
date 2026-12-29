#!/usr/bin/env python3
"""Make the Android launcher icons and start screen from public/assets (needs Pillow)."""
import pathlib
from PIL import Image, ImageDraw

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'android-res'
art = Image.open(ROOT / 'public/assets/icon-maskable-512.png').convert('RGB')
for name, k in {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}.items():
    d = OUT / f'mipmap-{name}'
    d.mkdir(parents=True, exist_ok=True)
    art.resize((int(108 * k),) * 2, Image.LANCZOS).save(d / 'ic_launcher_foreground.png')
    n = int(48 * k)
    # Older phones: crop the empty border, then round the shape
    small = art.crop((66, 66, 446, 446)).resize((n * 4,) * 2, Image.LANCZOS)
    for file, radius in (('ic_launcher', n * 4 // 5), ('ic_launcher_round', n * 2)):
        mask = Image.new('L', small.size, 0)
        ImageDraw.Draw(mask).rounded_rectangle((0, 0, n * 4 - 1, n * 4 - 1), radius, fill=255)
        icon = small.copy()
        icon.putalpha(mask)
        icon.resize((n, n), Image.LANCZOS).save(d / f'{file}.png')
(OUT / 'drawable').mkdir(exist_ok=True)
(OUT / 'drawable/splash.xml').write_text('''<?xml version="1.0" encoding="utf-8"?>
<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
    <item><color android:color="#191B15" /></item>
</layer-list>
''')
(OUT / 'values').mkdir(exist_ok=True)
bg = '#%02X%02X%02X' % art.getpixel((4, 4))
(OUT / 'values/ic_launcher_background.xml').write_text(f'''<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">{bg}</color>
</resources>
''')
