# map and photo list of one street into its folder: street_get.py osm|meta  (cfg: name, box = W,S,E,N, since)
import sys,os,json,time,urllib.request,urllib.parse; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
UA={"User-Agent":"generic-client/1.0"}
def get(u,h={},d=None): return json.loads(urllib.request.urlopen(urllib.request.Request(u,data=d,headers={**UA,**h}),timeout=90).read())
def osm():
    w,s,e,n=cfg.S["box"]; q=f'[out:json][timeout:60];(way["highway"]({s},{w},{n},{e});way["building"]({s},{w},{n},{e});node["natural"="tree"]({s},{w},{n},{e});node["highway"]({s},{w},{n},{e}););out tags geom;'
    for k in range(4):
        try: r=get("https://overpass-api.de/api/interpreter",d=urllib.parse.urlencode({"data":q}).encode()); break
        except Exception as x: print("map service:",type(x).__name__,"- again"); time.sleep(20*(k+1))
    else: sys.exit("map service does not answer")
    if "line" in cfg.S: json.dump(r,open("o.json","w")); cfg.put(x0=cfg.S["line"][0][0],y0=cfg.S["line"][0][1]); print(len(r["elements"]),"map objects"); return  # the axis is given (a piece of a cluster)
    W=[x for x in r["elements"] if x["type"]=="way" and x.get("tags",{}).get("name")==cfg.S["name"] and "highway" in x["tags"]]
    if not W: sys.exit("no street of that name in the box")
    json.dump(r,open("o.json","w")); g=W[0]["geometry"][0]; cfg.put(x0=g["lon"],y0=g["lat"],ways=[x["id"] for x in W]); print(len(r["elements"]),"map objects,",len(W),"ways of the street")
def meta():
    from axis import A,X0,Y0,KX,KY,CUM; tok=cfg.KEY.read_text().strip(); I={}; bad=0
    F="id,captured_at,geometry,computed_geometry,computed_compass_angle,computed_rotation,camera_type,camera_parameters,atomic_scale,merge_cc,sequence,quality_score,sfm_cluster,width,height,is_pano,make,model,altitude"; m=35
    x0,y0=A.min(0)-m; x1,y1=A.max(0)+m; Q=[]; st=45.; x=x0
    while x<x1:
        y=y0
        while y<y1:
            if min(((A[i]+(A[i+1]-A[i])*t-[x+st/2,y+st/2])**2).sum() for i in range(len(A)-1) for t in(0,.25,.5,.75,1))**.5<st: Q.append((x,y,st))
            y+=st
        x+=st
    while Q:
        x,y,s=Q.pop(); b=",".join(f"{v:.7f}" for v in(X0+x/KX,Y0+y/KY,X0+(x+s)/KX,Y0+(y+s)/KY))
        try: r=get(f"https://graph.mapillary.com/images?fields={F}&limit=2000&start_captured_at={cfg.S.get('since','2023-01')}-01T00:00:00Z&bbox={b}",{"Authorization":"OAuth "+tok})["data"]
        except Exception as e:
            if s>8: Q+=[(x+i*s/2,y+j*s/2,s/2) for i in(0,1) for j in(0,1)]
            else: bad+=1
            continue
        if len(r)>=2000 and s>8: Q+=[(x+i*s/2,y+j*s/2,s/2) for i in(0,1) for j in(0,1)]
        I.update({d["id"]:d for d in r})
    json.dump(list(I.values()),open("street_meta.json","w")); print(len(I),"photos listed,",sum(bool(d.get("is_pano")) for d in I.values()),"round; cells without an answer",bad)
globals()[sys.argv[1]]()
