# through.py: what lay under a garment and shows through it in motion. Seen = the cloth is behind the point (against its own normal, 30 mm) and none is before it (60 mm)
import json,numpy as np
from mathutils.bvhtree import BVHTree
from mathutils import Vector
J=json.load(open("g/th.json")); T={k:np.array(v).reshape(-1,3) for k,v in J["parts"].items()}; w={}; z_=np.load("g/wear.npz",allow_pickle=True); R0={}
LEG=[k for k in T if k in ("clothjeans","clothslacks","clothsilk")]; TOP=[k for k in T if k in ("clothtee","clothshirt","clothtunic")]; OUT=[k for k in T if k=="clothjacket"]; PAIRS=[("skin",k) for k in LEG+TOP+OUT]+[(a,b) for a in LEG for b in TOP+OUT]+[(a,b) for a in TOP for b in OUT]+[("clothtrainers",k) for k in LEG]
def vn(X,F):
    N=np.zeros_like(X); f=np.cross(X[F[:,1]]-X[F[:,0]],X[F[:,2]]-X[F[:,0]])
    for k in range(3): np.add.at(N,F[:,k],f)
    return N/np.maximum(np.linalg.norm(N,axis=1),1e-12)[:,None]
PAIRS=[p for p in PAIRS if p[0] in T and p[1] in T]
for fi,f in enumerate(J["frames"]):
    P={k:np.array(f[k]).reshape(-1,3) for k in T}
    for inner,outer in PAIRS:
        t=BVHTree.FromPolygons([Vector(x) for x in P[outer]],T[outer].tolist()); u=np.unique(T[inner]); N=vn(P[inner],T[inner]); z=np.zeros(len(u)); cov=np.zeros(len(u),bool)
        for k,i in enumerate(u):
            p,n=Vector(P[inner][i]),Vector(N[i]); cov[k]=t.ray_cast(p+n*1e-4,n,.06)[0] is not None
            if not cov[k]: h=t.ray_cast(p-n*1e-4,-n,.03); z[k]=h[3] if h[0] is not None else 0
        key=(inner,outer)
        if fi==0: R0[key]=cov; print(key,"points covered",cov.sum()); continue
        z=np.where(R0[key],z,0); bad=z>.002; a=w.get((*key,f["v"]),(0,0,None))
        if bad.sum()>=a[1]: w[(*key,f["v"])]=(max(a[0],z.max()),bad.sum(),P[inner][u[bad]]-P["skin"].min(0))
for k,(m,c,q) in w.items(): print(*k,"deepest mm",round(m*1000,1),"points",c,"at x y z",q.mean(0).round(2) if c else "",q.min(0).round(2) if c else "",q.max(0).round(2) if c else "")
