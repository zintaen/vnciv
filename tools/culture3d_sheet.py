"""Contact sheet from vnkit_c_sheet.py renders: uv run --with pillow python tools/culture3d_sheet.py DIR OUT.png [cols]
One cell per model: day 3/4, night 3/4, day front, labelled with the id."""
import pathlib
import sys

from PIL import Image, ImageDraw

d, out = pathlib.Path(sys.argv[1]), sys.argv[2]
cols = int(sys.argv[3]) if len(sys.argv) > 3 else 2
ids = sorted({p.name[: -len("_day.png")] for p in d.glob("*_day.png") if not p.name.endswith("_front_day.png")})
tw, th = 260, 200
cw, ch = tw * 3, th + 18
sheet = Image.new("RGB", (cw * cols, ch * ((len(ids) + cols - 1) // cols)), "#202020")
dr = ImageDraw.Draw(sheet)
for i, n in enumerate(ids):
    x, y = (i % cols) * cw, (i // cols) * ch
    for k, suf in enumerate(("_day", "_night", "_front_day")):
        p = d / f"{n}{suf}.png"
        if p.exists():
            sheet.paste(Image.open(p).convert("RGB").resize((tw, th)), (x + k * tw, y + 18))
    dr.text((x + 4, y + 3), n, fill="#ffffff")
sheet.save(out)
print(out, len(ids))
