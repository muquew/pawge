"""Cut list to animated WebP (or MP4) and the held frame. Reads one JSON spec: {frames: [path], size, fade, blank?, border, quality, webp?, mp4?, still?}."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor

from PIL import Image, ImageDraw, ImageOps

spec = json.load(open(sys.argv[1], encoding="utf-8"))
W, H = spec["size"]
FPS = 30


def picture(path):
    im = Image.open(path).convert("RGB")
    if im.size != (W, H):  # centred on its own flat background; the bottom corner, as the top one can be the browser's bar
        im = ImageOps.pad(im, (W, H), Image.LANCZOS, im.getpixel((0, im.height - 1)))
    if spec.get("border"):  # an ink line round the browser window, so its white bar has an edge on a white page
        ImageDraw.Draw(im).rectangle((0, 0, W - 1, H - 1), outline="#16130f", width=spec["border"])
    return im


out = tempfile.mkdtemp(prefix="pawge-cut-")
try:
    frames = spec["frames"]
    first = picture(frames[0])
    # the last frames melt into the first, or into the page without the pets when they end up somewhere else
    blank = picture(spec["blank"]["src"]) if spec.get("blank") else None
    fade = spec["blank"]["frames"] if blank else spec.get("fade", 0)
    goal = blank or first

    def write(item):
        i, path = item
        im = picture(path)
        k = i - (len(frames) - fade)
        if k >= 0:
            im = Image.blend(im, goal, (k + 1) / (fade + 1))
        im.save(f"{out}/{i:05d}.png", compress_level=1)

    with ThreadPoolExecutor(4) as pool:
        list(pool.map(write, enumerate(frames)))
    count = len(frames)
    if blank:
        for k in range(fade + 1):
            Image.blend(blank, first, k / (fade + 1)).save(f"{out}/{count:05d}.png", compress_level=1)
            count += 1
    names = [f"{out}/{i:05d}.png" for i in range(count)]
    if spec.get("webp"):
        made = subprocess.run(["img2webp", "-loop", "0", "-min_size", "-d", "33", "-lossy", "-q", str(spec["quality"]), "-m", "4", *names, "-o", spec["webp"]], capture_output=True, text=True)
        if made.returncode:
            sys.exit(made.stderr or "img2webp failed")
        print(f"{os.path.basename(spec['webp'])}  {count / FPS:.1f} s  {os.path.getsize(spec['webp']) // 1024} KB")
    if spec.get("mp4"):
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-framerate", str(FPS), "-i", f"{out}/%05d.png", "-c:v", "libx264", "-crf", "17", "-preset", "slow", "-pix_fmt", "yuv420p", "-movflags", "+faststart", spec["mp4"]], check=True)
        print(f"{os.path.basename(spec['mp4'])}  {count / FPS:.1f} s  {os.path.getsize(spec['mp4']) // 1024} KB")
    if spec.get("still"):
        out_still = spec["still"]["out"]
        picture(spec["still"]["src"]).save(out_still, **({"optimize": True} if out_still.endswith(".png") else {"quality": 90, "method": 6}))
        print(f"{os.path.basename(out_still)}  {os.path.getsize(out_still) // 1024} KB")
finally:
    shutil.rmtree(out)
