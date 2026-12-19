# 标题字体的源文件

| 文件 | 说明 |
| --- | --- |
| `NotoSerifSC-Black.src.woff2` | 思源宋体（Noto Serif SC）可变字体取 `wght=900` 的静态实例，裁到 GB 2312 全部 6763 字 + 站上用到的字 + CJK 标点与全角符号，保留全部 OpenType 特性（含标点挤压用的 `halt` / `chws`） |
| `NotoSerifSC-Black.src.chars.txt` | 上面这份字体收录的全部字符，构建脚本据此判断缺字 |
| `NotoSerifSC-OFL.txt` | 字体许可（SIL OFL 1.1），同一份也随站点发布在 `/fonts/` |

站点构建时（`build/display-font.mjs`）只从这份源字体里再裁出站上真正用到的几百个字，输出到 `public/fonts/display-zh.woff2`（生成物，不入库）。

## 缺字时怎么补

构建报“标题字体缺字”时，把缺的字加进源字体重新生成（需要 Python 与 fontTools）：

```sh
pip install fonttools brotli
curl -L -o NotoSerifSC.ttf "https://raw.githubusercontent.com/google/fonts/main/ofl/notoserifsc/NotoSerifSC%5Bwght%5D.ttf"
python apps/site/fonts/make-source.py NotoSerifSC.ttf --add "缺的字"
```

脚本会重写本目录下的 `.src.woff2` 与 `.src.chars.txt`（已有的字全部保留）。

英文标题用的 Source Serif 4 Display（`wght=900`、`opsz=60`，只含拉丁字符）直接放在 `public/fonts/source-serif-display-black-latin.woff2`，体积很小，不需要构建期裁剪。
