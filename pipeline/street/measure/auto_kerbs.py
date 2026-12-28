# kerb lines by themselves: in stretches of 12 m the place where the road's height jumps to the footpath's and the colour changes, over all days with round photos; where parked motorbikes hide a place on one day (joint/life.jsonl), that day counts little there
# -> joint/auto_kerbs.json; with --put into cfg.json (surface.py uses them)
import sys,os,json,glob,re,warnings; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
import numpy as np; warnings.simplefilter("ignore")
PX=.04; STIFF=.3
def picture(day):
    import cv2; from flat import ground,pickcams; from surface import ground_z; from axis import CUM
    f=cfg.DIR/("joint/auto_ground.npz" if day==cfg.day() else f"joint/auto_ground_{day}.npz"); use=pickcams(pano=True,dates=(day,)*2)
    if not f.exists():
        T=[]; W_=[]; N=[]; c0=float(np.median([c.o for c in use]))
        for a in np.arange(0,CUM[-1],10.): p,w_,x,y=ground(a,min(a+10,CUM[-1]),c0-15,c0+15,PX,k=3,use=use,z=lambda A,O:ground_z(A,np.full(A.shape,c0))); T.append(p); W_.append(np.where(w_>=0,w_+len(N),-1)); N+=[c.name for c in ground.use]
        np.savez_compressed(f,p=np.concatenate(T,1),c0=c0,w=np.concatenate(W_,1),names=N)
    Z=np.load(f); L=cv2.cvtColor(Z["p"],cv2.COLOR_RGB2LAB).astype(np.float32); L[Z["p"].sum(-1)<25]=np.nan; HW=L.shape[0]*PX/2; return L,np.arange(float(Z["c0"])+HW,float(Z["c0"])-HW,-PX)[:L.shape[0]]
def edge(L,OO,a,o,s):  # how sharp and how large the change of colour is across the line o, near a (s = +1 left)
    x0,x1=int(max(0,a-6)/PX),int((a+6)/PX); q=L[:,x0:x1]; i=int(np.argmin(abs(OO-o))); w=lambda d0,d1:q[max(0,min(i-s*int(d0/PX),i-s*int(d1/PX))):max(i-s*int(d0/PX),i-s*int(d1/PX))]
    n,f1,r,f2=w(.08,.35),w(.35,1.2),w(-.35,-.08),w(-1.2,-.35)  # (row numbers fall to the left)
    if min(map(len,(n,f1,r,f2)))<3: return 0.
    m=lambda v:np.nanmedian(v.reshape(-1,3),0); d=lambda a,b:float(np.sqrt((((m(a)-m(b))**2)*[.5,2,2]).sum()))
    v=min(d(n,r),25)/25*.6+min(d(f1,f2),25)/25*.4; return v if np.isfinite(v) else 0.
def limits(mid,hi=13.5):  # a kerb stands at least 1 m before the building line of the map (middle over the street's length, so that a kiosk or a metro stair in the road does not pull it in), 13.5 m from the middle at most
    from axis import ao,m,CUM; O=[w for w in json.load(open("o.json"))["elements"] if w["type"]=="way" and "building" in w.get("tags",{}) and "geometry" in w]; W=[]
    for w in O: q=np.array([m(g["lon"],g["lat"]) for g in w["geometry"]]); a,o=ao(*q.T); W+=list(zip(a[:-1],o[:-1]-mid,a[1:],o[1:]-mid))
    return {s:line(W,s,np.arange(5,CUM[-1]-5,2.),hi) for s in(1,-1)}
def line(W,s,aa,hi=13.5):  # W wall pieces (a,d,a,d): middle of the nearest wall over the places aa
    N=[min((v for a,d,b,e in W if min(a,b)<=x<=max(a,b) and abs(b-a)>.01 for v in[s*(d+(e-d)*(x-a)/(b-a))] if 4<v<20),default=99) for x in aa]; N=[n for n in N if n<99]
    return float(np.clip(np.median(N)-1,5,hi)) if len(N)>len(aa)/4 else hi
def cov(L,OO,a,o,s):  # is the ground beyond the line o on the picture at all? (the edge of what was photographed looks like a kerb, sharp and straight: photos from a car that all look ahead)
    q=L[(OO*s>o*s+.15)&(OO*s<o*s+.65),int(max(0,a-6)/PX):int((a+6)/PX),0]; return float(np.isfinite(q).mean()) if q.size else 0.
def low(z): h=[((z>v-.12)&(z<v+.12)).sum() for v in z]; return float(np.median(z[np.array(h)>.6*max(h)]))  # the height most places share: car roofs and bonnets (.4 m and more above it) are no ground
def steps(R,aa,G,mid,s):  # height step at every place: R rows (a,o,z)
    S=np.full((len(aa),len(G)),-.05)
    for i,a in enumerate(aa):
        q=R[abs(R[:,0]-a)<12]; q=q[abs(q[:,2]-low(q[:,2]))<.3] if len(q) else q; d=(q[:,1]-mid)*s; z=q[:,2]
        for j,g in enumerate(G):
            r=(d>g-3.5)&(d<g-.15); f=(d>g+.15)&(d<g+2.2)
            if r.sum()<8 or f.sum()<6: S[i,j]=0; continue
            c=np.polyfit(d[r],z[r],1); up=np.median(z[f])-np.polyval(c,g); e=np.r_[np.minimum(abs(z[r]-np.polyval(c,d[r])),.15),np.minimum(abs(z[f]-np.median(z[f])),.15)].mean()
            if up>.03: S[i,j]=np.clip(up,0,.16)*1.2-e
    return S
def hidden(B,aa,G,mid,s):  # places a row of parked bikes stands on: 3 finds within 6 m along and .9 m across
    H_=np.zeros((len(aa),len(G)),bool)
    if len(B):
        for i,a in enumerate(aa): d=(B[abs(B[:,0]-a)<6,1]-mid)*s; H_[i]=(abs(d[:,None]-G)<.9).sum(0)>=3
    return H_
def path(S,G,stiff=STIFF):  # smooth line through the best places
    B=S[0].copy(); K=[]
    for i in range(1,len(S)): T=B[None]-stiff*abs(G[:,None]-G[None]); K.append(T.argmax(1)); B=T.max(1)+S[i]
    j=int(B.argmax()); p=[j]
    for b in K[::-1]: j=int(b[j]); p.append(j)
    return p[::-1]
NEED=.5; SURE=.04; STEP=.3  # share of the strip beyond the kerb that must be on the picture; middle score a side needs to count as found; share of the places where the height must rise too
def join(D):  # days [(score, hidden)] -> one score: a day that sees the place counts fully; where bikes stand the step may still be the kerb behind them, so it counts .7 (tried on the trial street: 0 lost the right kerb, 1 the left), and little beside a free day
    S,h=np.array([s for s,_ in D]),np.array([h for _,h in D]); w=np.where(h,.2,1.); return (S*np.where(h,.7,1.)*w).sum(0)/w.sum(0)
def main():
    from axis import CUM; from flat import pickcams; cams=pickcams(pano=True); days=[(cfg.day(),"joint/relief.json")]+[(re.search(r"relief_(.*)\.json",f)[1],f) for f in sorted(glob.glob("joint/relief_*.json"))]; aa=np.arange(6,CUM[-1],12.); out={}; T={}
    life=[json.loads(l) for l in open("joint/life.jsonl")] if Path("joint/life.jsonl").exists() else []
    for day,f in days:
        L,OO=picture(day); T[day]=(L,OO,np.array([(r["a"],r["o"],r["z"]) for r in json.load(open(f)) if r["lead"]>.03 and r["q"]>.4]),np.array([(t[1],t[2]) for p in life if p["day"]==day and p["good"] for t in p["it"] if t[0] in("motorbike","bicycle")]).reshape(-1,2))
    mid=float(np.mean([T[cfg.day()][1][0],T[cfg.day()][1][-1]])); LIM=limits(mid); print("search up to",LIM,"days",{d:len(t[3]) for d,t in T.items()})
    for s,k in((1,"kl"),(-1,"kr")):
        G=np.arange(1.6,LIM[s],.1); V=[np.array([[cov(L,OO,a,mid+s*g,s) for g in G] for a in aa])>=NEED for L,OO,_,_ in T.values()]; H_=[steps(R,aa,G,mid,s) for _,_,R,_ in T.values()]; D=[(h+.22*np.array([[edge(L,OO,a,mid+s*g,s) for g in G] for a in aa]),hidden(B,aa,G,mid,s)|~v) for h,v,(L,OO,R,B) in zip(H_,V,T.values())]
        S=join(D); p=path(S,G); out[k]=[[round(float(a),1),round(mid+s*float(G[j]),2)] for a,j in zip(aa,p)]; out[k+"_step"]=[round(float(S[i,j]),3) for i,j in enumerate(p)]; out[k+"_days"]=[int(sum(not h[i,j] for _,h in D)) for i,j in enumerate(p)]
        ok=float(np.median(out[k+"_step"])); out[k+"_src"]="photos"
        up=float(np.mean([any(h[i,max(0,j-3):j+4].max()>0 for h in H_) for i,j in enumerate(p)])); print(k,"places with a step in height",round(up,2))
        if ok<SURE or up<STEP and not any(c.pano for c in cams) or np.mean([any(v[i,j] for v in V) for i,j in enumerate(p)])<.5:  # not seen: a footpath of 3.5 m before the map's houses, and said so
            out[k+"_src"]="map"; w=limits(mid,99)[s]; w=w+1-3.5 if w<99 else 4.; out[k]=[[round(float(a),1),round(mid+s*w,2)] for a in aa]; out[k+"_step"]=[0. for _ in aa]
    json.dump(out,open("joint/auto_kerbs.json","w"))
    if "--put" in sys.argv: cfg.put(kl=out["kl"],kr=out["kr"])
    for k in("kl","kr"): print(k,out[k+"_src"],[(a,o,f"{t:.2f}",n) for (a,o),t,n in zip(out[k],out[k+"_step"],out[k+"_days"])])
if __name__=="__main__": main()
