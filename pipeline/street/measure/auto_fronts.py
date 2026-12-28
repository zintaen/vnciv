# where one front ends and the next begins, by itself: jumps in colour, depth and roof along the wall -> joint/auto_fronts.json (a0,a1,o,top,share,col) and joint/auto_wall_*.npz
import sys,os,json,time; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
import numpy as np,cv2; from flat import wall,pickcams,shot; from auto_boards import wallline; from auto_heights import peak
from openings import write; from geo import xy; from surface import ground_z
PX=.05; DZ=json.load(open("joint/fronts_depth.json")); TOP=json.load(open("joint/auto_top.json"))
def score(side):
    aa,oo=wallline(side); ok=np.isfinite(oo); f=Path(f"joint/auto_wall_{side}.npz")
    if not f.exists():
        P=[]; Q=[]; N=[]; s=np.arange(aa[0],aa[-1],10.)
        for a in s:
            p,w,h,z=wall(a,min(a+10,aa[-1]),[(float(x),float(y)) for x,y in zip(aa[ok],oo[ok])],2.2,11,PX,k=3,use=pickcams(pano=True)); P.append(p if h[0]<h[-1] else p[:,::-1]); w=np.where(w>=0,w+len(N),-1); Q.append(w if h[0]<h[-1] else w[:,::-1]); N+=[c.name for c in wall.use]
        np.savez_compressed(f,p=np.concatenate(P,1),w=np.concatenate(Q,1),names=N)
    p=np.load(f)["p"]; L=cv2.cvtColor(p,cv2.COLOR_RGB2LAB).astype(np.float32); leaf=(p[...,1]>p[...,0]*1.03)&(p[...,1]>p[...,2]*1.1); dark=p.sum(-1)<30; L[leaf|dark]=np.nan
    n=L.shape[1]; A=aa[0]+np.arange(n)*PX; bands=[(int(i),int(i+30)) for i in range(0,L.shape[0]-29,30)]; w=int(1.6/PX); S=np.zeros(n)
    with np.errstate(all="ignore"):
        import warnings; warnings.simplefilter("ignore")
        for b0,b1 in bands:
            c=np.nanmedian(L[b0:b1],0); 
            for i in range(w,n-w): d=np.nanmedian(c[i-w:i-3],0)-np.nanmedian(c[i+3:i+w],0); v=float(np.sqrt((d*d*[.6,1.5,1.5]).sum())); S[i]+=min(v,45) if np.isfinite(v) else 0
        # a real joint runs upright: share of the rows with an edge just there
        g=np.nanmean(L,2); e=np.abs(np.nan_to_num(g[:,6:]-g[:,:-6]))>14; ee=np.zeros(n); ee[3:3+e.shape[1]]=e.mean(0); S=S/len(bands)/12+ee*2.2
        for i in range(n):
            q=[[d["o"] for d in DZ if d["side"]==side and 2<d["y"]<9 and lo<d["a"]-A[i]<hi] for lo,hi in((-2.6,0),(0,2.6))]
            if min(map(len,q))>2: S[i]+=min(abs(np.median(q[0])-np.median(q[1])),1.2)
            z=[peak([z for t in TOP if t["side"]==side and lo<t["a"]-A[i]<hi for z,l in t["raw"] if l<.35]) for lo,hi in((-3,-.2),(.2,3))] if i%5==0 else z
            if min(z[0][1],z[1][1])>.3: S[i]+=min(abs(z[0][0]-z[1][0])/1.5,1.2)
    return A,cv2.GaussianBlur(S[None].astype(np.float32),(0,0),4)[0],p
def seen(side,i,j):  # the photo that shows most of this front
    Z=np.load(f"joint/auto_wall_{side}.npz"); return shot(Z["w"][:,i:j],[type("C",(),dict(name=str(n))) for n in Z["names"]]) if "w" in Z else None
def cuts(A,S,thr=1.5,gap=2.8):
    K=[]
    for i in np.argsort(-S):
        if S[i]<thr: break
        if all(abs(A[i]-A[k])>gap for k in K): K.append(int(i))
    return sorted(K)
def parts(K,A,G,gap=2.8):  # cuts K (indices) of the wall A, mouths G [(a0,a1)] -> stretches (i,j) of front; none crosses a mouth
    n=lambda a:int(np.clip(np.searchsorted(A,a),0,len(A)-1)); E=sorted({n(x) for g in G for x in g}); K=sorted({*E,*(k for k in K if all(abs(A[k]-A[e])>gap*.6 for e in E) or k in(0,len(A)-1))}); return [(i,j) for i,j in zip(K,K[1:]) if A[j]-A[i]>=1.5 and not any(g[0]<=(A[i]+A[j])/2<=g[1] for g in G)]
def main(thr=3.6):
    O=[]; M=write()
    for side in("left","right"):
        A,S,p=score(side); np.savez(f"joint/auto_score_{side}.npz",A=A,S=S); K=[0,*cuts(A,S,thr),len(A)-1]; aa,oo=wallline(side); k=np.isfinite(oo)
        for i,j in parts(K,A,[(m["a0"],m["a1"]) for m in M if m["side"]==side]):
            q=p[:,i:j].reshape(-1,3); q=q[(q.sum(1)>60)&~((q[:,1]>q[:,0]*1.03)&(q[:,1]>q[:,2]*1.1))]; z,sh=peak([z for t in TOP if t["side"]==side and A[i]+.3<t["a"]<A[j]-.3 for z,l in t["raw"] if l<.35]); m=np.median(q,0) if len(q) else [128]*3
            O.append(dict(photo=seen(side,i,j),side=side,a0=round(float(A[i]),2),a1=round(float(A[j]),2),o=round(float(np.interp((A[i]+A[j])/2,aa[k],oo[k])),2),top=z,share=sh,col="#%02x%02x%02x"%tuple(int(v) for v in m),joint=[round(float(S[i]),2),round(float(S[j]),2)]))
    json.dump(O,open("joint/auto_fronts.json","w"),indent=0); print(len(O),"fronts")
if __name__=="__main__": main()
