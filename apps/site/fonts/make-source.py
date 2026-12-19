"""重新生成标题字体的源文件（见同目录 README.md）。

用法：python make-source.py NotoSerifSC.ttf [--add 额外的字]
"""
import argparse
import os

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

HERE = os.path.dirname(os.path.abspath(__file__))
OUT_FONT = os.path.join(HERE, 'NotoSerifSC-Black.src.woff2')
OUT_CHARS = os.path.join(HERE, 'NotoSerifSC-Black.src.chars.txt')


def gb2312() -> set:
    chars = set()
    for b1 in range(0xA1, 0xF8):
        for b2 in range(0xA1, 0xFF):
            try:
                chars.add(bytes([b1, b2]).decode('gb2312'))
            except UnicodeDecodeError:
                pass
    return chars


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('variable_font')
    ap.add_argument('--add', default='')
    args = ap.parse_args()
    chars = gb2312() | set(args.add)
    if os.path.exists(OUT_CHARS):
        chars |= set(open(OUT_CHARS, encoding='utf-8').read())
    chars |= {chr(c) for c in list(range(0x3000, 0x3040)) + list(range(0xFF01, 0xFF5F))}
    chars |= set('\u2014\u2018\u2019\u201c\u201d\u2026\u00b7\u2027\u2e3a')
    chars = {c for c in chars if ord(c) >= 0x2000 or c == '\u00b7'}
    font = instancer.instantiateVariableFont(TTFont(args.variable_font), {'wght': 900})
    opts = subset.Options()
    opts.flavor = 'woff2'
    opts.layout_features = ['*']
    opts.name_IDs = ['*']
    opts.notdef_outline = True
    opts.hinting = False
    opts.desubroutinize = True
    s = subset.Subsetter(opts)
    s.populate(text=''.join(sorted(chars)))
    s.subset(font)
    font.flavor = 'woff2'
    font.save(OUT_FONT)
    with open(OUT_CHARS, 'w', encoding='utf-8') as f:
        f.write(''.join(sorted(chars)))
    print(f'{len(chars)} chars, {os.path.getsize(OUT_FONT)} bytes')


if __name__ == '__main__':
    main()
