# the open image model looks once at what the finders bring: covers in the ground (joint/top.json -> joint/covers.json), fixed things on the footpath in the looks across (joint/side.jsonl views -> joint/furn.json), paving of the footpaths (-> joint/paving.json). confirm.py [covers] [furn] [paving]
import sys,json,time,collections; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
import numpy as np; from PIL import Image; import vlm; from flat import ground,pickcams,shot; from surface import ground_z,kl,kr; from axis import CUM,ao; from auto_boards import wallline
W=Path("joint/look"); W.mkdir(exist_ok=True)
E=lambda *v:dict(type="string",enum=list(v)); O=lambda **p:dict(type="object",properties=p,required=list(p))
def covers():
    C=pickcams(pano=True); R=[r for r in json.load(open("joint/top.json")) if .25<r["l"]<2.6 and .25<r["w"]<2.6 and max(r["l"]/r["w"],r["w"]/r["l"])<3 and r["s"]>=.25]; G=[]
    for r in sorted(R,key=lambda r:-r["s"]):
        g=next((g for g in G if np.hypot(g[0]["a"]-r["a"],g[0]["o"]-r["o"])<.6),None); g.append(r) if g else G.append([r])
    K=[]
    for n,g in enumerate(G[:int(CUM[-1]*.5)]):
        for r in {q["day"]:q for q in reversed(g)}.values():
            p,w,_,_=ground(r["a"]-1.3,r["a"]+1.3,r["o"]-1.3,r["o"]+1.3,.0075,k=1,use=[c for c in C if c.date==r["day"]],z=ground_z); f=W/f"c{n}.jpg"; Image.fromarray(p).save(f,quality=90)
            t=(vlm.ask([str(f)],"The ground of a street seen from straight above. What lies in the middle of the picture?",O(thing=E("manhole or service cover","drain grating","tree pit: earth, plants or a frame round a trunk","ribbed paving slabs for the blind","other: car, wheel, mirror, helmet, motorbike, paint, shadow, plain ground")),40) or {}).get("thing","")
            if t[:5]!="other" and t: K.append(dict(t="pit" if "pit" in t else "tactile" if "ribbed" in t else "grate" if "grating" in t else "cover",a=r["a"],o=r["o"],l=r["l"],w=r["w"],conf=r["s"],n=len({q["day"] for q in g}),date=r["day"],photo=shot(w[120:-120,120:-120],ground.use))); break
    json.dump(K,open("joint/covers.json","w"),indent=0); return len(G),"candidates",len(K),"covers"
FN={"electric cabinet":"cabinet","trash bin":"bin","bollard":"bollard","kiosk or booth":"booth","transformer":"transformer","bench":"bench","planter":"planter","fire hydrant":"hydrant","post box":"postbox"}
def furn():  # the model gives boxes in thousandths of the picture; the foot of the box on the ground gives the place, two views must agree
    from eye_views import frame,S,PITCH,FOV; from geo import view_rays,sample; from flat import photo,allcams; from surface import ground_z; import math
    C={Path(c.name).stem:c for c in allcams()}; V=[json.loads(l) for l in open("joint/side.jsonl")]; day=collections.Counter(v["day"] for v in V).most_common(1)[0][0]; f=S/2/math.tan(math.radians(FOV/2)); P=[]; m=0
    for v in V:
        if v["day"]!=day: continue
        c=C[v["id"]]; yaw,M=frame(c,v["side"]); I=Image.fromarray(sample(photo(c.name),view_rays(yaw,PITCH,FOV,S,S))); fn=W/f"f{m}.jpg"; I.save(fn,quality=90); m+=1
        r=vlm.ask([str(fn)],"Find every fixed thing of the street on the footpaths: "+", ".join(FN)+". Not vehicles, not people, not shop fronts. Give each a box bbox_2d [x0,y0,x1,y1] and its label. An empty list if there is none.",O(things=dict(type="array",maxItems=8,items=O(label=E(*FN),bbox_2d=dict(type="array",minItems=4,maxItems=4,items=dict(type="integer"))))),300) or {}
        for q in r.get("things",[]):
            x0,y0,x1,y1=[k/1000*S for k in q["bbox_2d"]]
            if x1<=x0 or y1<=y0 or x0<4 or x1>S-4: continue
            d=np.array([(x0+x1)/2-S/2,y1-S/2,f])@M.T@c.R; d/=np.linalg.norm(d); t=np.linspace(1,18,1701)[:,None]; X=c.C+d*t; a,o=ao(X[:,0],X[:,1]); g=ground_z(np.clip(a,0,CUM[-1]),o); k=int(np.argmin(abs(X[:,2]-g)))
            if abs(X[k,2]-g[k])<.1: P.append(dict(t=FN[q["label"]],a=float(a[k]),o=float(o[k]),id=v["id"],far=float(t[k,0]),w=float((x1-x0)/f*t[k,0]),h=float((y1-y0)/f*t[k,0]),box=[x0,y0,x1,y1],f=str(fn)))
    G=[]
    for p in sorted(P,key=lambda p:p["far"]):
        g=next((g for g in G if g[0]["t"]==p["t"] and np.hypot(g[0]["a"]-p["a"],g[0]["o"]-p["o"])<.8+.08*p["far"] and all(q["id"]!=p["id"] for q in g)),None); g.append(p) if g else G.append([p])
    json.dump(P,open("joint/furn_raw.json","w")); K=[dict(t=g[0]["t"],a=round(float(np.average([q["a"] for q in g],weights=[1/q["far"] for q in g])),2),o=round(float(np.average([q["o"] for q in g],weights=[1/q["far"] for q in g])),2),w=round(float(np.median([q["w"] for q in g])),2),h=round(float(np.median([q["h"] for q in g])),2),n=len(g),date=day,ids=[q["id"] for q in g]) for g in G]
    json.dump(sorted(K,key=lambda k:k["a"]),open("joint/furn.json","w"),indent=0); return m,"views",len(P),"boxes",sum(k["n"]>1 for k in K),"things seen twice"
def paving():
    C=pickcams(pano=True); R=[]; PV=["concrete blocks","granite slabs","patterned tiles","plain concrete","asphalt","small cobbles","brick","grass or earth","cannot be seen"]
    for side,ed,s in(("left",kl,1),("right",kr,-1)):
        aa,oo=wallline(side); k=np.isfinite(oo)
        for a in np.arange(0,CUM[-1]-4,8.):
            e=float(ed(a+4)); o=float(np.interp(a+4,aa[k],oo[k])); lo,hi=sorted((e,o if 1<abs(o-e)<8 else e+s*4)); p,w,_,_=ground(a,a+8,lo,hi,.01,k=1,use=C,z=ground_z); f=W/f"p{side[0]}{a:.0f}.jpg"; Image.fromarray(p).save(f,quality=90)
            if (w>=0).mean()<.3: continue
            t=vlm.ask([str(f)],"A footpath seen from straight above. What is it paved with, and in which colour?",O(paving=E(*PV),colour=E("grey","dark grey","red","yellow","beige","white","mixed colours")),50) or {}; R.append(dict(side=side,a0=float(a),a1=float(a+8),t=t.get("paving"),col=t.get("colour"),photo=shot(w,ground.use),rgb=[int(x) for x in np.median(p[w>=0],0)]))
    json.dump(R,open("joint/paving.json","w"),indent=0); return len(R),"stretches",dict(collections.Counter(r["t"] for r in R))
if __name__=="__main__":
    for k in sys.argv[1:] or ["covers","paving"]: t=time.time(); print(k,*globals()[k](),round(time.time()-t),"s",flush=True)
