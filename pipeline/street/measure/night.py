# the street in the dark, for how signs are lit: photos taken 18:15 to 05:30 since cfg night_since, per 12 m and way of looking the newest and best few -> sources/night/ID.jpg, joint/night.json, sheets FOLDER/night_*.jpg (2 x 2). night.py FOLDER
import sys,json,datetime,collections,math; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
from concurrent.futures import ThreadPoolExecutor as T; from PIL import Image,ImageDraw,ImageOps,ImageFont
from axis import ao,CUM,X0,Y0,KX,KY,U; import numpy as np; from fetch import get
out=Path(sys.argv[1]); out.mkdir(parents=True,exist_ok=True); D=Path("sources/night"); D.mkdir(parents=True,exist_ok=True); tok=cfg.KEY.read_text().strip(); B=collections.defaultdict(list)
for m in json.load(open("street_meta.json")):
    t=datetime.datetime.fromtimestamp(m["captured_at"]/1000,datetime.timezone(datetime.timedelta(hours=7))); h=t.hour+t.minute/60; g=(m.get("computed_geometry") or m.get("geometry") or dict(coordinates=(0,0)))["coordinates"]; a,o=(float(v[0]) for v in ao([(g[0]-X0)*KX],[(g[1]-Y0)*KY]))
    if 5.5<h<18.25 or not cfg.clock(m) or str(t.date())<cfg.S.get("night_since","2023-04") or not -30<a<CUM[-1]+30 or abs(o)>18: continue
    i=int(np.clip(np.searchsorted(CUM,a)-1,0,len(U)-1)); d=(m.get("computed_compass_angle") or 0)-math.degrees(math.atan2(U[i][0],U[i][1])); d=(d+180)%360-180
    B[round(a/12),"round" if m.get("is_pano") else "on" if abs(d)<60 else "back" if abs(d)>120 else "across"].append(dict(id=m["id"],a=round(a,1),o=round(o,1),deg=round(d),t=str(t)[:16],q=m.get("quality_score") or 0,pano=bool(m.get("is_pano"))))
L=[]
for k,V in B.items():
    V.sort(key=lambda p:(p["t"][:4],p["q"]),reverse=True); S=set()
    for p in V:
        if p["t"][:10] not in S and len(S)<(1 if k[1]=="round" else 3): S.add(p["t"][:10]); L.append(p)
def dl(p):
    f=D/f"{p['id']}.jpg"
    if not f.exists(): f.write_bytes(get(json.loads(get(f"https://graph.mapillary.com/{p['id']}?fields=thumb_2048_url",{"Authorization":"OAuth "+tok}))["thumb_2048_url"]))
with T(6) as e: list(e.map(dl,L))
L.sort(key=lambda p:(p["pano"],abs(p["deg"])>90,p["a"])); json.dump(L,open("joint/night.json","w"),indent=0); F=ImageFont.load_default(22)
for n in range(0,len(L),4):
    I=Image.new("RGB",(1880,1880 if any(p["pano"] for p in L[n:n+4]) else 1440))
    for j,p in enumerate(L[n:n+4]):
        im=ImageOps.exif_transpose(Image.open(D/f"{p['id']}.jpg")).convert("RGB"); 
        if p["pano"]: im=im.crop((0,int(im.height*.2),im.width,int(im.height*.65)))
        im.thumbnail((936,940 if I.height>1500 else 716)); h=I.height//2; I.paste(im,(j%2*940,j//2*h)); ImageDraw.Draw(I).text((j%2*940+6,j//2*h+h-28),f"#{n+j} a {p['a']:.0f} {'round' if p['pano'] else 'looks on' if abs(p['deg'])<90 else 'looks back'} {p['t']}",fill="white",font=F,stroke_width=2,stroke_fill="black")
    I.save(out/f"night_{n//4:02d}.jpg",quality=88)
print(len(L),"night photos",dict(collections.Counter(p["t"][:7] for p in L)))
