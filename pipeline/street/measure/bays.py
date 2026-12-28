# parking bays: thin white lines across the road's edge that come back at one distance -> joint/bays.json [{side,a,o0,o1,lean,seen}], from the ground pictures of all days. A line under cars is filled in by the rhythm (seen: false)
import sys,json,glob; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
import numpy as np,cv2; PX=.04
def ridge(p,hw=1):  # white, thin along a: brighter than both neighbours .2 m away; nan where nothing was seen
    g=p.max(-1).astype(np.float32); s=p.max(-1).astype(int)-p.min(-1); seen=p.sum(-1)>0; g=cv2.blur(g,(hw,5)); d=round(.2/PX); l,r=np.roll(g,d,1),np.roll(g,-d,1); return np.where(seen,((g-np.maximum(l,r)>9)&(s<45)).astype(np.float32),np.nan)
def lines(Rg,o_top,kerb,sgn,A,depth):  # Rg rows go down with o. share of the zone between kerb and depth metres in that shows a line, per a and lean
    n=len(A); best=np.zeros(n); lean=np.zeros(n); ts=np.arange(.5,depth,.1)
    for L in np.arange(-.36,.361,.06):  # metres along per metre across
        acc=np.zeros((len(ts),n)); 
        for k,t in enumerate(ts):
            o=kerb-sgn*t; y=((o_top-o)/PX).astype(int); x=np.round((A+L*(t-depth/2))/PX).astype(int); ok=(y>=0)&(y<Rg.shape[0])&(x>=0)&(x<Rg.shape[1]); v=np.full(n,np.nan); v[ok]=Rg[y[ok],x[ok]]; acc[k]=v
        ns=np.isfinite(acc).sum(0); f=np.where(ns>len(ts)*.3,np.nansum(acc,0)/np.maximum(ns,1),0); m=f>best; best[m]=f[m]; lean[m]=L
    return best,lean
def widen(A,F): return cv2.dilate(F[None].astype(np.float32),np.ones((1,int(.3/(A[1]-A[0]))|1),np.uint8))[0]
def comb(A,G,a0,a1,p,ph): q=np.arange(a0+(ph-a0)%p,a1,p); return q,float(np.mean(np.minimum(np.interp(q,A,G),.5))-np.mean(np.minimum(np.interp(q+p/2,A,G),.5)))
def rhythm(A,F,lo=2.2,hi=2.8,span=20.):  # -> [(a0,a1,period,phase,score)]: windows where a comb fits much better than beside it
    G=widen(A,F); base=np.median(G); O=[]
    for a in np.arange(A[0],A[-1]-span+.1,2.):
        b=(0,)
        for p in np.arange(lo,hi,.02):
            for ph in np.arange(0,p,.1):
                q=np.arange(a+ph,a+span,p); v=np.interp(q,A,G); s=np.mean(np.minimum(v,.5))-np.mean(np.minimum(np.interp(q+p/2,A,G),.5))
                if s>b[0]: b=(float(s),float(p),float(a+ph),float(np.mean(v>max(.25,base*2))))
        O.append((float(a),*b))
    return O
def main(show=False):
    from surface import kl,kr; from axis import CUM
    from flat import shot; A=np.arange(0,CUM[-1],.04); K={"left":(np.array([float(kl(a)) for a in A]),1),"right":(np.array([float(kr(a)) for a in A]),-1)}; out=[]
    for side,(kerb,sg) in K.items():
        F=np.zeros(len(A)); Ln=np.zeros(len(A)); Sh=[None]*len(A)
        for f in sorted(glob.glob("joint/auto_ground*.npz")):
            Z=np.load(f); p=Z["p"]; top=float(Z["c0"])+p.shape[0]*PX/2; f_,l_=lines(ridge(p),top,kerb,sg,A,4.6); m=f_>F; F[m]=f_[m]; Ln[m]=l_[m]; day=(f,Z["w"],Z["names"],top) if "w" in Z else None; Sh=[day if k else s for k,s in zip(m,Sh)]
        W=rhythm(A,F); show and print(side,[tuple(round(v,2) for v in w) for w in W if w[1]>.1])
        L=[]; G=widen(A,F); runs=[]
        for w in W:  # neighbours with the same distance make one run
            if w[1]<LIM[0]: continue
            if runs and w[0]-runs[-1][-1][0]<4.1 and abs(w[2]-np.median([v[2] for v in runs[-1]]))<LIM[1]: runs[-1].append(w)
            else: runs.append([w])
        for r in runs:
            if len(r)<LIM[2]: continue
            a0,a1=r[0][0],r[-1][0]+20; m=np.median([w[2] for w in r]); _,sc,p,ph=max((comb(A,G,a0,a1,p,ph)[1]-abs(p-m)*.01,comb(A,G,a0,a1,p,ph)[1],p,ph) for p in np.arange(m-.08,m+.081,.005) for ph in np.arange(0,p,.06)); q=comb(A,G,a0,a1,p,ph)[0]; v=np.interp(q,A,G); k=np.flatnonzero(v>.25)
            if not len(k): continue
            for a,f_ in zip(q[k[0]:k[-1]+1],v[k[0]:k[-1]+1]):
                m_=np.flatnonzero(abs(A-a)<.3); i=m_[F[m_].argmax()]; see=f_>.25
                if all(abs(a-x["a"])>1.2 for x in L): L.append(dict(side=side,a=round(float(A[i]) if see else float(a),2),lean=round(float(Ln[i]),2) if see else 0,share=round(float(f_),2),seen=bool(see),step=round(float(p),3)))
        for x in L:
            e=float(np.interp(x["a"],A,kerb)); x["o0"],x["o1"]=sorted((round(e,2),round(e-sg*4.6,2))); d=Sh[int(np.argmin(abs(A-x["a"])))]
            if x["seen"] and d: i=int(x["a"]/PX); x["photo"]=shot(d[1][int((d[3]-x["o1"])/PX):int((d[3]-x["o0"])/PX),max(0,i-4):i+5],[type("C",(),dict(name=str(n))) for n in d[2]])  # the photo the line was seen on
        out+=sorted(L,key=lambda x:x["a"])
    json.dump(out,open("joint/bays.json","w"),indent=0); print(len(out),"bay lines,",sum(x["seen"] for x in out),"seen",sorted({x["side"] for x in out})); return out
LIM=(.17,.09,4)  # strength of the rhythm, how far its distance may wander, windows in a row
def test():  # painted every 2.5 m: found; an empty road: nothing
    A=np.arange(0,40,.04); rng=np.random.default_rng(0); F=rng.random(len(A))*.15; e=max(w[1] for w in rhythm(A,F)); 
    for a in np.arange(1,39,2.5): F[abs(A-a)<.05]=.7
    W=rhythm(A,F); assert e<LIM[0]<min(w[1] for w in W) and abs(np.median([w[2] for w in W])-2.5)<.05,(e,W); print("ok")
if __name__=="__main__": test() if "test" in sys.argv else main("show" in sys.argv)
