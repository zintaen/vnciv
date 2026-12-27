# how far back every piece of front stands: upright patches 1.8 m wide, every metre and every 1.5 m of height, slid towards and away from the road until the round photos agree -> joint/fronts_depth.json
import sys,os; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
import json,math,time,numpy as np
from concurrent.futures import ThreadPoolExecutor as T
from flat import pickcams,xy,sees,grey_at
from relief import gray,cs
from surface import ground_z,kl,kr; from axis import CUM
PX=.05; N=37
def cell(q):
    side,a,z=q; g=float(ground_z(np.array([a]),np.array([kl(a)+2.5 if side>0 else kr(a)-2.5]))[0]); D=float(kl(a))+np.arange(1.5,11.8,.06) if side>0 else float(kr(a))-np.arange(1.5,14.,.06); t=(np.arange(N)-N//2)*PX; A,Z=np.meshgrid(a+t,g+z+t)
    n=len(D); X=np.empty((n,N*N,3)); 
    for k,o in enumerate(D): X[k,:,:2]=xy(A.ravel(),np.full(N*N,o)); X[k,:,2]=Z.ravel()
    mid=X[n//3].mean(0); C=[(math.dist(c.C[:2],mid[:2])+2.0*abs(c.a-a),c) for c in cs if abs(c.a-a)<(9 if c.pano else 16) and sees(c,mid)]; C=[c for _,c in sorted(C,key=lambda x:x[0])[:8]]
    if len(C)<4: return None
    S=[v for c in C if (v:=grey_at(c,gray(c),X)) is not None]
    if len(S)<4: return None
    S=np.stack(S,1).astype(np.float32)
    S-=S.mean(2,keepdims=True); S/=S.std(2,keepdims=True)+5; V=np.einsum("zip,zjp->zij",S,S)/S.shape[2]; i,j=np.triu_indices(S.shape[1],1); v=np.sort(V[:,i,j],1)[:,len(i)//2:].mean(1); k=int(v.argmax())
    if not 2<k<n-3 or v[k]<.4: return None
    far=np.r_[v[:max(0,k-8)],v[k+9:]].max(initial=-1); return dict(side="left" if side>0 else "right",a=float(a),y=float(z),o=round(float(D[k]),2),q=round(float(v[k]),2),lead=round(float(v[k]-far),2))
def from_map(R,W=None):  # where no patch within 6 m has an answer: the nearest wall of the map's houses, src "map", q 0 (photos that all look along the street never see a wall square on)
    from axis import ao,m; import cfg; O=[]
    if W is None:
        W=[]
        for w in json.load(open("o.json"))["elements"]:
            if w["type"]=="way" and "building" in w.get("tags",{}) and "geometry" in w: O.append([(g["lon"],g["lat"]) for g in w["geometry"]])
        f=cfg.DIR/"outlines.json"; O+=json.loads(f.read_text()) if f.exists() else []  # (rings of another open source, where the map has few houses)
        for q in O: P=np.array([m(*g) for g in q]); a,o=ao(*P.T); W+=list(zip(a[:-1],o[:-1],a[1:],o[1:]))
    N=[]
    for s in(1,-1):
        side="left" if s>0 else "right"; have=[d["a"] for d in R if d["side"]==side and 2<d["y"]<9]
        for a in np.arange(3,CUM[-1]-3,1.):
            if any(abs(x-a)<6 for x in have): continue
            v=[s*(o0+(o1-o0)*(a-a0)/(a1-a0)) for a0,o0,a1,o1 in W if min(a0,a1)<=a<=max(a0,a1) and abs(a1-a0)>.3]; v=[x for x in v if 3<x<25]
            if v: N+=[dict(side=side,a=float(a),y=y,o=round(s*min(v),2),q=0.,lead=0.,src="map") for y in(3.,5.,7.)]
    return N
if __name__=="__main__":
    t=time.time(); Q=[(s,a,z) for s in(1,-1) for a in np.arange(6,CUM[-1]-9,1.) for z in np.arange(1.2,13,1.5)]
    with T(3) as e: R=[r for r in e.map(cell,Q) if r]
    k=len(R); R+=from_map(R)
    json.dump(R,open("joint/fronts_depth.json","w")); print(len(Q),"patches",k,"with an answer,",len(R)-k,"places from the map's houses",round(time.time()-t),"s")
