# photos of the street worth measuring from: 360-degree ones of 2024-05 and every flat photo since 2024-06, full size -> photos/ID.jpg, photos.json
import sys,os; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
import json,urllib.request,datetime
from concurrent.futures import ThreadPoolExecutor as T
from axis import ao,CUM,X0,Y0,KX,KY
def get(u,h={}):
    for k in range(5):
        try: return urllib.request.urlopen(urllib.request.Request(u,headers={"User-Agent":"generic-client/1.0",**h}),timeout=90).read()
        except Exception as e: err=e
    raise RuntimeError(type(err).__name__)  # (the address is left out: it may be signed)
def off(g):  # metres from a photo to the street's line, also past its ends
    import math; b=1e9; L=[((x-X0)*KX,(y-Y0)*KY) for x,y in cfg.S["line"]]; p=((g[0]-X0)*KX,(g[1]-Y0)*KY)
    for u,v in zip(L,L[1:]): d=(v[0]-u[0],v[1]-u[1]); t=max(0,min(1,((p[0]-u[0])*d[0]+(p[1]-u[1])*d[1])/((d[0]**2+d[1]**2) or 1))); b=min(b,math.hypot(p[0]-u[0]-t*d[0],p[1]-u[1]-t*d[1]))
    return b
if __name__=="__main__":
    tok=cfg.KEY.read_text().strip(); L=[]; OLD=[]; FAR=[]
    for m in json.load(open("street_meta.json")):
        g=(m.get("computed_geometry") or m.get("geometry") or {}).get("coordinates")
        if not g or not m.get("captured_at"): continue
        a,o=(float(v[0]) for v in ao([(g[0]-X0)*KX],[(g[1]-Y0)*KY])); d=str(datetime.date.fromtimestamp(m["captured_at"]/1000)); pano=bool(m.get("is_pano"))
        near_=-25<a<CUM[-1]+25 and abs(o)<(14 if pano else 25)
        if not near_ and (not pano or off(g)>45): continue
        h=(datetime.datetime.fromtimestamp(m["captured_at"]/1000,datetime.timezone(datetime.timedelta(hours=7)))); h=h.hour+h.minute/60
        if not pano and cfg.clock(m) and not 6.2<h<17.6: continue  # in the dark nothing can be placed; night.py fetches those
        old=d<(cfg.S.get("since","2024-05") if pano else cfg.S.get("since_flat","2024-06"))
        (OLD if old else L if near_ else FAR).append(dict(id=m["id"],xy=[round((g[0]-X0)*KX/2),round((g[1]-Y0)*KY/2)],a=round(a,1),o=round(o,1),date=d,t=m["captured_at"],pano=pano,seq=m["sequence"],w=m["width"],h=m["height"],make=m.get("make"),model=m.get("model"),compass=m.get("computed_compass_angle"),cluster=(m.get("sfm_cluster") or {}).get("id"),q=m.get("quality_score")))
    cell=lambda p:round(p["a"]/2)
    if len({cell(p) for p in L if p["pano"]})<20:  # a lane nobody drove into: seen from its mouth only, so the round photos of the streets around it have to carry the reconstruction
        L+=FAR; cell=lambda p:tuple(p["xy"]); print("few photos in the lane itself:",len(FAR),"round ones within 45 m added")
    if cfg.S.get("thin") and len(L)>60:  # (both passes of a drive are kept whole: thinned together, neither is a chain the reconstruction can follow) streets with thousands of photos: every day one photo per 2 m and direction (round: per 2 m), the days with the longest runs first, newest first among the flat ones
        import collections; K={}
        for p in sorted(L,key=lambda p:-(p["q"] or 0)): K.setdefault((p["pano"],p["date"],cell(p) if p["pano"] else round(p["a"]/3),(p["seq"],p["t"]//60000) if p["pano"] else round((p["compass"] or 0)/90)%4),p)
        by=collections.defaultdict(list)
        for p in K.values(): by[p["pano"],p["date"]].append(p)
        R=sorted((k for k in by if k[0]),key=lambda k:-len(by[k])); R=R[:3]+[k for k in R[3:] if k==max(R,key=lambda k:k[1])]; Fl=sorted((k for k in by if not k[0] and len(by[k])>=CUM[-1]/12),key=lambda k:k[1],reverse=True)[:cfg.S["thin"]]; L=[p for k in R+Fl for p in by[k]]; print("days:",[(k[1],len(by[k]),"round" if k[0] else "flat") for k in R+Fl])
    # the newest source first, older ones where there is none: every 10 m without a photo gets those of the newest day that has any there
    near=lambda P,c:[p for p in P if abs(p["a"]-c)<=10]; add={}
    for c in range(5,int(CUM[-1])+5,10):
        if not near(L,c) and (O:=near(OLD,c)): n=max(p["date"] for p in O); add.update({p["id"]:p for p in O if p["date"]==n})
    if add: L+=add.values(); print(len(add),"older photos where no newer one is, from",min(p["date"] for p in add.values()))
    (cfg.DIR/"photos").mkdir(exist_ok=True)
    def dl(p):
        f=cfg.DIR/"photos"/f"{p['id']}.jpg"
        if f.exists(): return
        d=json.loads(get(f"https://graph.mapillary.com/{p['id']}?fields=thumb_original_url",{"Authorization":"OAuth "+tok})); b=get(d["thumb_original_url"]); f.write_bytes(b)
    def safe(p):
        try: dl(p)
        except Exception as e: return p["id"],type(e).__name__
    with T(12) as e: bad=[x for x in e.map(safe,L) if x]
    b={x[0] for x in bad}; L=[p for p in L if p["id"] not in b]; json.dump(L,open("photos.json","w")); print(len(L),"photos",sum(p["pano"] for p in L),"round; failed",bad[:5],len(bad))
