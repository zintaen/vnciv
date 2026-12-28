# smooth ground out of relief.json: road(a,o) with crown and slopes, footpaths left and right -> joint/surface.json ; use: from surface import ground_z
import sys,os; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
import json,numpy as np; from axis import CUM
KN=np.arange(-10,CUM[-1]+25,25.) if cfg.DIR==H else np.arange(-10,CUM[-1]+10,10.)  # (25 m was too stiff for a street that climbs to an avenue: 0.5 m too low at its mouth)
# the kerbs as far as the surface needs them (0.3 m is enough here); the exact lines are in ground_read.py
KL=[(0,3.5),(12,1.4),(20,.4),(48,.9),(56,1.7),(110,1.6),(150,1.3),(157,.1),(170,.4),(190,1.2),(222,1.9),(240,1.9)]; KR=[(0,-6.3),(150,-6.6),(163,-6.6),(200,-6.2),(224,-6.2),(240,-6.2)]
if cfg.DIR!=H and "kl" not in cfg.S:  # another street, kerbs not found yet: 3.5 m to both sides of the way the cars drove
    from geo import cams; from axis import ao as _ao; _c=np.array([c.C for c in (lambda L:[c for c in L if c.pano] or L)(list(cams().values()))]); _m=float(np.median(_ao(_c[:,0],_c[:,1])[1])); KL=[(0,_m+3.5),(1,_m+3.5)]; KR=[(0,_m-3.5),(1,_m-3.5)]
KL=cfg.S.get("kl",KL); KR=cfg.S.get("kr",KR)
kl=lambda a:np.interp(a,*zip(*KL)); kr=lambda a:np.interp(a,*zip(*KR))
def rows(a,o):
    a=np.asarray(a,float).ravel(); o=np.asarray(o,float).ravel(); L,Rr=kl(a),kr(a); m=(L+Rr)/2; hw=(L-Rr)/2; i=np.clip(np.searchsorted(KN,a)-1,0,len(KN)-2); t=np.clip((a-KN[i])/(KN[i+1]-KN[i]),0,1); M=np.zeros((len(a),len(KN)+6)); n=np.arange(len(a)); M[n,i]=1-t; M[n,i+1]=t; k=len(KN)
    oc=np.clip(o,Rr,L); M[:,k]=-((oc-m)/hw)**2; M[:,k+1]=(oc-m)/hw   # crown (m, middle over edge), cross fall
    fl=o>L; fr=o<Rr; M[fl,k+2]=1; M[fl,k+3]=np.clip(o-L,0,6)[fl]; M[fr,k+4]=1; M[fr,k+5]=np.clip(Rr-o,0,6)[fr]; return M
def fit():
    R=json.load(open("joint/relief.json")); X=np.array([(r["a"],r["o"],r["z"],r["lead"],r["q"]) for r in R]); L,Rr=kl(X[:,0]),kr(X[:,0]); X=X[(X[:,3]>.04)&(X[:,4]>.42)&(abs(X[:,1]-L)>.45)&(abs(X[:,1]-Rr)>.45)]; X=X if cfg.DIR!=H else X[~((X[:,1]<kr(X[:,0]))&(((X[:,0]>90)&(X[:,0]<107))|((X[:,0]>151)&(X[:,0]<161))))]  # (the trial street's side streets)
    M=rows(X[:,0],X[:,1]); k=len(KN); nx=len(X); D=[]; Z=X[:,2]
    if cfg.DIR!=H:  # second witness: a drive keeps its camera at one height over the road, whatever that height is
        from geo import cams; from axis import ao; G={}
        for c in cams().values():
            a,o=ao(c.C[0],c.C[1]); a,o=float(a[0]),float(o[0])
            if c.pano and KN[0]-5<a<CUM[-1] and kr(a)-1<o<kl(a)+1: G.setdefault(c.name.split("/")[0],[]).append((a,o,c.C[2]))
        D=[np.array(v) for v in G.values() if len(v)>7 and np.ptp([p[0] for p in v])>40]
    N=len(D); M=np.hstack([M,np.zeros((nx,N))])
    for i,d in enumerate(D): B=np.hstack([rows(d[:,0],d[:,1]),np.zeros((len(d),N))]); B[:,k+6+i]=1; M=np.vstack([M,B]); Z=np.r_[Z,d[:,2]]
    print("drives as a second witness",[len(d) for d in D]); reg=np.zeros((k-2+6,k+6+N))
    for i in range(k-2): reg[i,i:i+3]=[1,-2,1]
    pr=np.r_[np.zeros(k-2),[.09,0,.12,.01,.15,.01]]
    for j in range(6): reg[k-2+j,k+j]=1
    rw=np.r_[np.full(k-2,.3 if N else 2.),np.full(6,1.)]; w=np.ones(len(Z)); c=np.zeros(k+6+N); c[:k]=-.12
    for n in range(60):
        r=Z-M@c; w=1/(1+(r/(.035 if not N else max(.035,.3*.9**n)))**2)**1.5; w[nx:]=3/(1+(r[nx:]/.15)**2); A=np.vstack([M*np.sqrt(w)[:,None],reg*rw[:,None]]); c=np.linalg.lstsq(A,np.r_[Z*np.sqrt(w),pr*rw],rcond=None)[0]
    if N: print("camera heights",c[k+6:].round(2),"left over",np.abs(Z-M@c)[nx:].max().round(2)); M,c=M[:nx,:k+6],c[:k+6]
    if cfg.DIR!=H: seen=np.r_[X[:,0],*[d[:,0] for d in D]]; e=[i for i,a in enumerate(KN) if seen.min()-10<=a<=seen.max()+10]; c[:e[0]]=c[e[0]]; c[e[-1]+1:k]=c[e[-1]]  # no photo there: level, not the last slope drawn on
    r=X[:,2]-M@c; ok=abs(r)<.08; json.dump(dict(knots=KN.tolist(),c=c.tolist(),spread=float(r[ok].std()),n=int(ok.sum()),of=len(X)),open("joint/surface.json","w"))
    print("spots",len(X),"kept",ok.sum(),"spread %.3f m"%r[ok].std()); print("road middle:"," ".join(f"{a:.0f}:{z*100:+.0f}cm" for a,z in zip(KN,c)))
    print("crown %.3f m, cross fall %.3f m per half width; left footpath %.3f above the gutter + %.4f per m; right %.3f + %.4f per m"%tuple(c[len(KN):]))
_c=None
def ground_z(a,o):
    global _c,KN
    if _c is None: j=json.load(open(cfg.DIR/"joint/surface.json")); _c=np.array(j["c"]); KN=np.array(j["knots"])
    return (rows(a,o)@_c).reshape(np.shape(a))
if __name__=="__main__": fit()
