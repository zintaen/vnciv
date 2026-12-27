# top of the fronts by itself: on the wall's plane every column is followed upwards until sky, in every round photo near it; middle of the photos where no tree stands in between -> joint/auto_top.json
import sys,os,json,time; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
import numpy as np; from flat import pickcams,photo; from geo import xy,bil; from auto_boards import wallline; from surface import ground_z
from concurrent.futures import ThreadPoolExecutor as T
ZZ=np.arange(2,45,.1)
def kind(p):  # colour -> 2 sky, 1 leaves, 0 else
    p=p.astype(np.float32); r,g,b=p[...,0],p[...,1],p[...,2]; mx,mn=p.max(-1),p.min(-1); s=(mx-mn)/(mx+1)
    sky=((mn>205)&(s<.14))|((b>150)&(b>=g-4)&(g>=r)&(b-r>18)&(mx>165)); leaf=(g>r*1.03)&(g>b*1.12)&(mx<200)&(s>.13); return np.where(sky,2,np.where(leaf,1,0))
def main():
    t=time.time(); C=pickcams(pano=True); O=[]
    for side in("left","right"):
        aa,oo=wallline(side); ok=np.isfinite(oo); s=1 if side=="left" else -1
        def one(a):
            o=float(np.interp(a,aa[ok],oo[ok])); R=[]; best=[]
            for c in sorted((c for c in C if 1.5<abs(c.a-a)<14),key=lambda c:abs(abs(c.a-a)-6))[:14]:
                X=np.empty((len(ZZ),3,3)); 
                for j,d in enumerate((-.15,0,.15)): X[:,j,:2]=xy(a+d,o)[0]; X[:,j,2]=ZZ+float(ground_z(np.array([a]),np.array([o]))[0])
                x,y,vis=c.px(X); k=kind(bil(photo(c.name),np.nan_to_num(x),np.nan_to_num(y),c.pano)); k[~vis]=0; k=np.median(k,1)
                sky=np.array([np.mean(k[i:i+15]==2)>.85 for i in range(len(ZZ)-15)])  # 1.5 m of sky above
                if not sky.any() or not vis[:20].all(): continue
                i=int(sky.argmax()); 
                if i<5: continue
                R.append((float(ZZ[i]),float(np.mean(k[max(0,i-20):i]==1))))
            raw=[[round(z,2),round(l,2)] for z,l in R]; good=sorted(z for z,l in R if l<.35)
            if len(good)<3: return dict(side=side,a=float(a),top=None,n=len(good),raw=raw)
            return dict(side=side,a=float(a),top=round(float(np.median(good)),2),spread=round(float(np.percentile(good,75)-np.percentile(good,25)),2),n=len(good),raw=raw)
        with T(3) as e: O+=list(e.map(one,np.arange(aa[0],aa[-1],.5)))
    json.dump(O,open("joint/auto_top.json","w")); print(len(O),"columns",sum(o["top"] is not None for o in O),"with a top",round(time.time()-t),"s")
def peak(L,w=.35):  # densest height among many readings: (height, share of the readings within w)
    z=np.array(L); 
    if len(z)<6: return None,0.
    n=(abs(z[:,None]-z)<w).sum(1); i=int(n.argmax()); return round(float(np.median(z[abs(z-z[i])<w])),2),round(float(n[i]/len(z)),2)
if __name__=="__main__": main()
