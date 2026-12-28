# the street's own frame: a = metres along OSM's centre line (it bends), o = metres to the left of it
import json,math,sys,numpy as np; from pathlib import Path; sys.path.append(str(Path(__file__).resolve().parent)); import cfg
from metres import scale
NAME=cfg.S["name"]; X0,Y0=cfg.S["x0"],cfg.S["y0"]; KX,KY=scale(Y0)
O=json.load(open("o.json"))["elements"]; nd={e["id"]:(e["lon"],e["lat"]) for e in O if e["type"]=="node"}
def m(lon,lat): return ((lon-X0)*KX,(lat-Y0)*KY)
W=[[m(*p) for p in cfg.S["line"]]] if "line" in cfg.S else [[m(*p) for p in ([(g["lon"],g["lat"]) for g in w["geometry"]] if "geometry" in w else [nd[n] for n in w["nodes"] if n in nd])] for w in O if w["type"]=="way" and w.get("tags",{}).get("name")==NAME and "highway" in w["tags"]] or None
if W is None: W=[[m(*p) for p in ([(g["lon"],g["lat"]) for g in w["geometry"]] if "geometry" in w else [nd[n] for n in w["nodes"] if n in nd])] for w in O if w["type"]=="way" and NAME in w.get("tags",{}).get("name","") and "highway" in w["tags"]]
A=min(W,key=lambda w:min(w[0][0],w[-1][0])); W.remove(A); A=A if A[0][0]<A[-1][0] else A[::-1]
while W:
    e=A[-1]; w=min(W,key=lambda w:min(math.dist(e,w[0]),math.dist(e,w[-1]))); W.remove(w)
    if math.dist(e,w[-1])<math.dist(e,w[0]): w=w[::-1]
    A=A+w[1:]
A=np.array(A); D=np.diff(A,axis=0); LEN=np.hypot(*D.T); CUM=np.r_[0,np.cumsum(LEN)]; U=D/LEN[:,None]
def ao(x,y):
    p=np.c_[x,y]; best=np.full(len(p),1e9); a=np.zeros(len(p)); o=np.zeros(len(p))
    for i in range(len(D)):
        t=(p-A[i])@U[i]; tc=np.clip(t,0 if i else -30,LEN[i] if i<len(D)-1 else LEN[i]+30); r=p-A[i]-tc[:,None]*U[i]; d=np.hypot(*r.T); k=d<best
        best[k]=d[k]; a[k]=CUM[i]+tc[k]; o[k]=(U[i][0]*r[:,1]-U[i][1]*r[:,0])[k]
    return a,o
if __name__=="__main__": print("length",CUM[-1].round(1)); print(A.round(1).tolist())
