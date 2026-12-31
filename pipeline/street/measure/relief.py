# height of road and footpath: at every spot the height is taken at which several round photos agree best (patches 1.6 m wide) -> joint/relief.json, and the smooth model used by everything else: road(a,o), foot(side,a)
import sys,os; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
import functools,json,math,time,numpy as np
from concurrent.futures import ThreadPoolExecutor as T
from flat import pickcams,photo,xy,sees,grey_at
from geo import CUM,U
PX=.05; N=33; ZZ=np.arange(-.9,1.0,.02)
DAY=sys.argv[1] if sys.argv[0].endswith("relief.py") and sys.argv[-1][:2]=="20" else cfg.day()  # relief.py 2023-11-08 -> joint/relief_2023-11-08.json
cs=pickcams(pano=True,dates=(DAY,)*2)
@functools.lru_cache(40)  # (52 MB each; a spot asks for the 7 nearest, and the spots go along the street: all of a day's 241 photos took 12 GB)
def grayof(n): return photo.__wrapped__(n).astype(np.float32)@np.array([.3,.59,.11],np.float32)
def gray(c): return grayof(c.name)
def cell(q):
    a,o=q; t=(np.arange(N)-N//2)*PX; A,O=np.meshgrid(a+t,o+t); p=xy(A.ravel(),O.ravel()); X=np.c_[p,np.zeros(len(p))]
    C=[(math.hypot(*(c.C[:2]-p[len(p)//2])),c) for c in cs]; C=sorted([x for x in C if 1.9<x[0]<(8.5 if x[1].pano else 14) and sees(x[1],X[len(p)//2])],key=lambda x:x[0])[:7]
    if len(C)<3: return None
    S=[]
    for d,c in C:
        Y=np.repeat(X[None],len(ZZ),0); Y[...,2]=ZZ[:,None]; v=grey_at(c,gray(c),Y); v is None or S.append(v)
    if len(S)<3: return None
    S=np.stack(S,1).astype(np.float32)
    S-=S.mean(2,keepdims=True); sd=S.std(2,keepdims=True); S/=sd+4; G=np.einsum("zip,zjp->zij",S,S)/S.shape[2]; i,j=np.triu_indices(S.shape[1],1); v=np.sort(G[:,i,j],1)[:,len(i)//3:].mean(1)  # the worst third (a car, a leg) is left out
    k=int(v.argmax())
    if not 1<k<len(ZZ)-2 or v[k]<.35: return None
    far=np.r_[v[:max(0,k-5)],v[k+6:]].max(initial=-1); dn=v[k-1]-2*v[k]+v[k+1]; z=ZZ[k]+(.5*(v[k-1]-v[k+1])/dn*.02 if dn<0 else 0); return dict(a=float(a),o=float(o),z=round(float(z),3),q=round(float(v[k]),2),lead=round(float(v[k]-far),2))
def main():
    t=time.time(); Q=[(a,o) for a in np.arange(4,CUM[-1]-3,2.) for o in np.arange(*(lambda m:(m-15,m+15))(float(np.median([c.o for c in cs]))),.75)]
    if len(cs)<20: sys.exit(f"only {len(cs)} round photos on {DAY}")
    with T(3) as e: R=[r for r in e.map(cell,Q) if r]
    json.dump(R,open("joint/relief.json" if DAY==cfg.day() else f"joint/relief_{DAY}.json","w")); print(len(Q),"spots",len(R),"with an answer",round(time.time()-t),"s")
def others():  # the two other days with most round photos: they see what was hidden on the first
    import collections,subprocess; n=collections.Counter(c.date for c in pickcams(pano=True))
    for d in [d for d,k in n.most_common() if d!=cfg.day() and k>=20][:2]: subprocess.run([sys.executable,"-I",__file__,d],check=True)
if __name__=="__main__": others() if "others" in sys.argv else main()
