#!/usr/bin/env python3
"""Gera os ícones do app (Android + favicon). Uso: python3 tools/make_icon.py"""
from PIL import Image, ImageDraw
import os
R = os.path.join(os.path.dirname(__file__), '..')
GOLD, BG, BLUE = (231, 193, 74, 255), (27, 33, 23, 255), (47, 125, 225, 255)

def fg(size):
    s = 1024; im = Image.new('RGBA', (s, s), (0, 0, 0, 0)); d = ImageDraw.Draw(im); c = s // 2
    r = 250
    d.ellipse([c-r, c-r, c+r, c+r], outline=GOLD, width=38)
    for a, b in (((c, c-r-70), (c, c-r+60)), ((c, c+r-60), (c, c+r+70)), ((c-r-70, c), (c-r+60, c)), ((c+r-60, c), (c+r+70, c))):
        d.line([a, b], fill=GOLD, width=38)
    w, h = 190, 130
    d.rounded_rectangle([c-w, c-h, c+w, c+h], radius=18, fill=BLUE, outline=(13, 17, 23, 255), width=14)
    d.line([c-w+22, c-h+22, c+w-22, c+h-22], fill='white', width=22)
    d.line([c+w-22, c-h+22, c-w+22, c+h-22], fill='white', width=22)
    return im.resize((size, size), Image.LANCZOS)

def legacy(size, round_=False):
    s = size * 4; im = Image.new('RGBA', (s, s), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    if round_: d.ellipse([0, 0, s-1, s-1], fill=BG)
    else: d.rounded_rectangle([0, 0, s-1, s-1], radius=s//5, fill=BG)
    f = fg(int(s * 1.5)).crop((int(s*.25), int(s*.25), int(s*1.25), int(s*1.25))).resize((s, s), Image.LANCZOS)
    im.alpha_composite(f)
    return im.resize((size, size), Image.LANCZOS)

res = os.path.join(R, 'android/app/src/main/res')
for dens, base in (('mdpi', 48), ('hdpi', 72), ('xhdpi', 96), ('xxhdpi', 144), ('xxxhdpi', 192)):
    d = os.path.join(res, 'mipmap-' + dens)
    fg(base * 108 // 48).save(os.path.join(d, 'ic_launcher_foreground.png'))
    legacy(base).save(os.path.join(d, 'ic_launcher.png'))
    legacy(base, True).save(os.path.join(d, 'ic_launcher_round.png'))
open(os.path.join(res, 'values/ic_launcher_background.xml'), 'w').write(
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#1B2117</color>\n</resources>\n')
legacy(192).save(os.path.join(R, 'www/icon-192.png'))
legacy(512).save(os.path.join(R, 'www/icon-512.png'))
print('ok')
