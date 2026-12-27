# detections of many photos -> one place each: rays of the same kind of thing that meet, from cameras of the joint reconstruction -> joint/places.json
import sys,os; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
import json,math,collections,numpy as np
from geo import cams,view_rays,ao,CUM
KIND=[("tree","tree trunk"),("lamp","street lamp"),("tlight","traffic light"),("sign","traffic sign"),("sign","parking sign"),("plate","street name"),("pole","pole"),("bin","trash bin"),("hydrant","hydrant"),("box","electrical cabinet"),("bollard","bollard"),("bench","bench"),("planter","planter"),("manhole","manhole"),("drain","drain"),("camera","camera")]
ALONG={"tree","pole","lamp"}  # tall things: only the bearing counts
C=cams(); Kf=1000/2/math.tan(math.radians(75/2))
def rays(yaw,x,y): 
    p,t=math.radians(5),math.radians(yaw); d=np.array([x-500,y-500,Kf]); Rx=np.array([[1,0,0],[0,math.cos(p),-math.sin(p)],[0,math.sin(p),math.cos(p)]]); Ry=np.array([[math.cos(t),0,math.sin(t)],[0,1,0],[-math.sin(t),0,math.cos(t)]]); d=Ry@Rx@d; return d/np.linalg.norm(d)
def load():
    D=collections.defaultdict(list)
    for l in open("joint/det.jsonl"):
        d=json.loads(l); c=C.get(d["id"])
        if not c: continue
        for lab,s,x0,y0,x1,y1 in d["box"]:
            k=next((k for k,w in KIND if w in lab),None)
            if not k: continue
            W,Hh=d["size"]; cut=x0<4 or x1>W-4
            if cut and k!="tree": continue
            ry=(lambda x,y:rays(d["v"],x,y)@c.R) if c.pano else (lambda x,y:c.ray(x+d["x"],y))
            xm=(x0+x1)/2; D[k].append(dict(id=d["id"],date=c.date,s=s,C=c.C,mid=ry(xm,(y0+y1)/2),top=ry(xm,y0),bot=ry(xm,y1),lab=lab,wid=float(np.arccos(np.clip(ry(x0,(y0+y1)/2)@ry(x1,(y0+y1)/2),-1,1))),lowcut=y1>Hh-4,topcut=y0<4))
    return D
def group(L,flat,rng=(1.5,28),ang=.9,near=.35,need=3):
    if len(L)<need: return []
    C0=np.array([l["C"] for l in L]); d=np.array([l["mid"] for l in L]).copy(); w=np.array([l["s"] for l in L]); ids=np.array([l["id"] for l in L])
    if flat: C0=C0.copy(); C0[:,2]=0; d[:,2]=0; d/=np.linalg.norm(d,axis=1,keepdims=True)
    i,j=np.triu_indices(len(L),1); D=np.linalg.norm(C0[i]-C0[j],axis=1); k=(ids[i]!=ids[j])&(D>1)&(D<35); i,j=i[k],j[k]
    b=(d[i]*d[j]).sum(1); k=(b<math.cos(math.radians(6)))&(b>math.cos(math.radians(172))); i,j,b=i[k],j[k],b[k]
    if len(i)>400000: k=np.random.default_rng(0).choice(len(i),400000,False); i,j,b=i[k],j[k],b[k]
    r=C0[j]-C0[i]; p,q=(r*d[i]).sum(1),(r*d[j]).sum(1); den=1-b*b; s=(p-b*q)/den; t=(b*p-q)/den
    X=(C0[i]+s[:,None]*d[i]+C0[j]+t[:,None]*d[j])/2; g=np.linalg.norm(C0[i]+s[:,None]*d[i]-C0[j]-t[:,None]*d[j],axis=1); k=(s>rng[0])&(t>rng[0])&(s<rng[1])&(t<rng[1])&(g<near)
    a,o=ao(X[:,0],X[:,1]); k&=(a>-8)&(a<CUM[-1]+8)&(abs(o+2.5)<17)&((X[:,2]>-1)&(X[:,2]<16)); X=X[k]
    if not len(X): return []
    def err(x):
        v=x-C0; t=(v*d).sum(1); e=np.linalg.norm(v-t[:,None]*d,axis=1); return np.where((t>rng[0])&(t<rng[1]),e,9),t
    X=X[np.random.default_rng(1).permutation(len(X))[:12000]]; free=np.ones(len(L),bool); out=[]; S=np.zeros((len(X),len(L)),bool)
    for n,x in enumerate(X): e,t=err(x); S[n]=e<np.minimum(near,np.maximum(.10,t*math.radians(ang)))
    while True:
        sc=(S&free)@w; n=sc.argmax()
        if sc[n]<need*.3: break
        x=X[n]
        for _ in range(8):
            e,t=err(x); m=free&(e<np.minimum(near,np.maximum(.12,t*math.radians(ang))))
            if m.sum()<2: break
            A=np.zeros((3,3)); B=np.zeros(3)
            for c,v,ww,tt in zip(C0[m],d[m],w[m],t[m]): Q=(np.eye(3)-np.outer(v,v))*ww/max(tt,2)**2; A+=Q; B+=Q@c
            if flat: A[2,2]+=1
            x=np.linalg.solve(A+1e-9*np.eye(3),B)
        u=len(set(ids[m])); free&=~m; S[n]=False
        if u>=need: out.append((x,np.flatnonzero(m),float(np.sqrt(np.mean(e[m]**2)))))
        elif m.sum()<2: free[np.flatnonzero(S[n])]=False
    return out
def main():
    D=load(); R=[]
    for k,L in D.items():
        G=group(L,k in ALONG)
        for x,m,e in G:
            a,o=(float(v[0]) for v in ao([x[0]],[x[1]])); T=[]; B=[]; Wd=[]
            for i in m:
                l=L[i]; h=np.hypot(*(x[:2]-l["C"][:2])); hz=lambda v:l["C"][2]+h*v[2]/np.hypot(v[0],v[1])
                if not l["topcut"]: T.append(hz(l["top"]))
                if not l["lowcut"]: B.append(hz(l["bot"]))
                Wd.append(np.linalg.norm(x-l["C"])*l["wid"] if k not in ALONG else h*l["wid"])
            f=lambda v:round(float(np.median(v)),2) if v else None
            R.append(dict(kind=k,xy=[round(float(x[0]),2),round(float(x[1]),2)],a=round(a,2),o=round(o,2),z=round(float(x[2]),2) if k not in ALONG else None,top=f(T),bot=f(B),wid=f(Wd),n=len({L[i]["id"] for i in m}),rms=round(e,3),conf=round(float(np.mean([L[i]["s"] for i in m])),2),dates=sorted({L[i]["date"] for i in m}),ids=[L[i]["id"] for i in m]))
        print(k,len(L),"boxes ->",len(G),"places",flush=True)
    R.sort(key=lambda r:(r["kind"],r["a"])); json.dump(R,open("joint/places.json","w"))
    for r in R: print({k:v for k,v in r.items() if k not in("ids",)} if len(r["dates"])<4 else {**{k:v for k,v in r.items() if k!="ids"},"dates":f"{len(r['dates'])} to {r['dates'][-1]}"})
if __name__=="__main__": main()
