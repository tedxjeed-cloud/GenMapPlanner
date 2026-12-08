#!/usr/bin/env python3
"""Gera os ícones do app (Android + favicon). Uso: python3 tools/make_icon.py"""
from PIL import Image, ImageDraw
import os
R = os.path.join(os.path.dirname(__file__), '..')
BG = (0, 0, 0, 255)
FLAG = Image.open(os.path.join(os.path.dirname(__file__), 'flag.png')).convert('RGBA')

def fg(size):
    """Brasão centralizado dentro da zona segura (~62%) do ícone adaptativo."""
    s = 1024; im = Image.new('RGBA', (s, s), (0, 0, 0, 255))
    k = min(s * 0.62 / FLAG.width, s * 0.62 / FLAG.height)
    f = FLAG.resize((int(FLAG.width * k), int(FLAG.height * k)), Image.LANCZOS)
    im.alpha_composite(f, ((s - f.width) // 2, (s - f.height) // 2))
    return im.resize((size, size), Image.LANCZOS)

def legacy(size, round_=False):
    s = size * 4; im = Image.new('RGBA', (s, s), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    if round_: d.ellipse([0, 0, s-1, s-1], fill=BG)
    else: d.rounded_rectangle([0, 0, s-1, s-1], radius=s//5, fill=BG)
    k = min(s * 0.80 / FLAG.width, s * 0.80 / FLAG.height)
    f = FLAG.resize((int(FLAG.width * k), int(FLAG.height * k)), Image.LANCZOS)
    im.alpha_composite(f, ((s - f.width) // 2, (s - f.height) // 2))
    return im.resize((size, size), Image.LANCZOS)

res = os.path.join(R, 'android/app/src/main/res')
for dens, base in (('mdpi', 48), ('hdpi', 72), ('xhdpi', 96), ('xxhdpi', 144), ('xxxhdpi', 192)):
    d = os.path.join(res, 'mipmap-' + dens)
    fg(base * 108 // 48).save(os.path.join(d, 'ic_launcher_foreground.png'))
    legacy(base).save(os.path.join(d, 'ic_launcher.png'))
    legacy(base, True).save(os.path.join(d, 'ic_launcher_round.png'))
open(os.path.join(res, 'values/ic_launcher_background.xml'), 'w').write(
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#000000</color>\n</resources>\n')
legacy(192).save(os.path.join(R, 'www/icon-192.png'))
legacy(512).save(os.path.join(R, 'www/icon-512.png'))
print('ok')
