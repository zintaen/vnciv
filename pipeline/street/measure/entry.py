# the blind test: cuts out of single open photos, known by their ids (entry.json: photo, direction, marks) -> FOLDER/ID.jpg + questions.json. entry.py ENTRY.json FOLDER
import sys,os,json,math,io,urllib.request; from pathlib import Path; import numpy as np; from PIL import Image,ImageDraw
def draw(im,M,fov,marks,n=700):  # a flat view out of a round photo; M: view -> camera, marks: lines and rings in pixels of the view
    f=n/2/math.tan(math.radians(fov)/2); u,v=np.meshgrid(np.arange(n)-n/2,np.arange(n)-n/2); d=np.stack([u,v,np.full(u.shape,f)],-1)@np.array(M,float).reshape(3,3); h,w=im.shape[:2]
    x=((np.arctan2(d[...,0],d[...,2])/2/math.pi+.5)*w).astype(int)%w; y=np.clip(((np.arctan2(d[...,1],np.hypot(d[...,0],d[...,2]))/math.pi+.5)*h).astype(int),0,h-1); I=Image.fromarray(im[y,x]); return mark(I,marks)
def mark(I,marks):
    g=ImageDraw.Draw(I)
    for m in marks:
        if len(m)>2: g.line([tuple(p) for p in m[1:]],fill="red",width=2)
        if m[0]: x,y=m[1]; r=m[0]; g.ellipse((x-r,y-r,x+r,y+r),outline="red",width=3)
    return I
def get(u,h={}): return urllib.request.urlopen(urllib.request.Request(u,headers={"User-Agent":"generic-client/1.0",**h}),timeout=90).read()
if __name__=="__main__":
    E=json.load(open(sys.argv[1])); out=Path(sys.argv[2]); tok=Path(os.environ["VNCIV_MAPILLARY_KEY_FILE"]).expanduser().read_text().strip(); c=out/"photos"; c.mkdir(exist_ok=True)
    for i in sorted({v["photo"] for q in E["questions"] for v in q["views"]}):
        f=c/f"{int(i)}.jpg"
        if not f.exists():
            try: f.write_bytes(get(json.loads(get(f"https://graph.mapillary.com/{int(i)}?fields=thumb_original_url",{"Authorization":"OAuth "+tok}))["thumb_original_url"]))
            except Exception as e: sys.exit(f"photo {i}: {type(e).__name__}")  # (no address: it may be signed)
    for q in E["questions"]:
        I=Image.new("RGB",(700*len(q["views"]),700))
        for k,v in enumerate(q["views"]): I.paste(draw(np.asarray(Image.open(c/f"{int(v['photo'])}.jpg").convert("RGB")),v["M"],v["fov"],v["marks"]),(700*k,0))
        I.save(out/f"{q['q']}.jpg",quality=88)
    (out/"questions.json").write_text(json.dumps([dict(q=q["q"],ask=q["ask"],picture=q["q"]+".jpg",answer="") for q in E["questions"]],ensure_ascii=False,indent=1)); print(len(E["questions"]),"questions")
