"""head.npz, hair.npz → raw parts for pack.mjs: head, eye, lash (with the brows' own hairs), hair"""
import numpy as np, json, common
m,b=common.body(); d=np.load("g/head.npz",allow_pickle=True); X,N,F,uv=d["X"],d["N"],d["F"],d["uv"]; H=m["H"]; hb=[i for i,(n,_) in enumerate(m["bones"]) if n=="head"][0]; rg=np.random.default_rng(3); parts=[]; FAR={}
ROW={}
def part(kind,name,I,far=None,**a): parts.append((kind,name,np.asarray(I).astype("<u4"),a)); FAR[kind+name]=far
def fixes(fix,fj,fb): f=fix.reshape(-1,12); return dict(fix0=f[:,:4],fix1=f[:,4:8],fix2=f[:,8:],fixj=np.c_[fj&3,fj>>2,fb,0*fb].astype("u1"))
# head: corners split where the picture's seam runs
c=np.c_[F.ravel(),np.round(uv.reshape(-1,2)*16384)].astype(int); u,inv=np.unique(c,axis=0,return_inverse=True); v=u[:,0]; ih=np.load("g/inhair2.npy"); X_=np.load("g/head.npz",allow_pickle=True)["X"]; q_=np.clip((np.abs(np.degrees(np.arctan2(X_[:,0],X_[:,2]-.032)))-26)/20,0,1); ih=ih+13*q_*q_*(3-2*q_)*(X_[:,1]>1.46) # (hair.py fwd: at the temple the hair begins 13 mm further forward)
part("head","",inv.reshape(-1,3),position=X[v].astype("<f4"),normal=N[v].astype("<f4"),uv=(u[:,1:]/16384).astype("<f4"),skinIndex=d["ji"][v].astype("u1"),skinWeight=d["jw"][v].astype("u1"),near=np.c_[np.clip(d["ao"][v]*255,0,255),255*np.clip(1-(d["th"][v]-1.5)/9,0,1),np.clip(128+ih[v]*4,0,255),255*(1-d["down"][v])].astype("u1"),**fixes(d["fix"][v],d["fj"][v],d["fb"][v]))
# eyes
Q=0.0153*H/1.6; P,NN,eo,lid,I=[],[],[],[],[]; n0=0; lids=d["lids"]; rimU=[lids[0],lids[2]]; rimL=[lids[1],lids[3]]
def line(r,x): p=X[np.array(r,int)]; o=np.argsort(p[:,0]); return np.interp(x,p[o,0],p[o,1]),np.interp(x,p[o,0],p[o,2])
for s,cn in enumerate(d["eye"]):
    f=d["FE"]; f=f[(X[f][:,:,0]*(1 if s==0 else -1)>0).all(1)&((X[f]-cn)[:,:,2]>0.003).all(1)]; q,g=np.unique(f,return_inverse=True); p=X[q]; dd=p-cn; nn=np.zeros_like(p); fn=np.cross(X[f[:,1]]-X[f[:,0]],X[f[:,2]]-X[f[:,0]]); [np.add.at(nn,g.reshape(-1,3)[:,k],fn) for k in range(3)]; nn/=np.linalg.norm(nn,axis=1)[:,None]
    e=dd[:,:2]/Q; dy=-0.0006; e[:,1]-=dy/Q; P.append(p); NN.append(nn); eo.append(np.c_[e,np.sqrt(np.maximum(0,1-(e**2).sum(1)))]); lid.append(np.c_[(line(rimU[s],p[:,0])[0]-cn[1]-dy)/Q,(line(rimL[s],p[:,0])[0]-cn[1]-dy)/Q,0*p[:,0]]); I.append(g.reshape(-1,3)+n0); n0+=len(q)
    # the wet edge: water in the corner between eyeball and lower lid
    r=X[np.array(rimL[s],int)]; r=r[np.argsort(r[:,0])]; mm=40; x=np.linspace(r[0,0],r[-1,0],mm+1); y,z=np.interp(x,r[:,0],r[:,1]),np.interp(x,r[:,0],r[:,2]); inner=np.abs(x-(r[0,0] if s==0 else r[-1,0]))/abs(r[-1,0]-r[0,0]); R=0.0149; k=[]
    for h in range(4):
        t=h/3; yy=y-0.00025+t*(0.00075+0.0011*np.exp(-(inner/0.07)**2)); ball=cn[2]+np.sqrt(np.maximum(R**2-(x-cn[0])**2-(yy-cn[1])**2,0)); zz=np.where(ball>cn[2]+0.001,ball,z-0.001)+0.0004*np.cos(t*1.57)*np.minimum(1,np.abs(1-2*np.linspace(0,1,mm+1)-0)+0.9)*1.0; zz=np.minimum(zz,z+0.0001) if h==0 else zz; k.append(np.c_[x,yy,zz])
    k=np.array(k); 
    for h in range(4): P.append(k[h]); a=np.c_[0*x,np.full_like(x,.75-.5*h/3),np.full_like(x,.7)]; NN.append(a/np.linalg.norm(a,axis=1)[:,None]); w=(k[h]-cn)/Q; w[:,1]-=dy/Q; eo.append(w); lid.append(np.c_[1+0*x,(y-cn[1])/Q,1+np.exp(-(inner/0.09)**2)])
    j=np.arange(mm); 
    for h in range(3): a=n0+h*(mm+1)+j; e_=a+mm+1; I.append(np.c_[a,a+1,e_+1]); I.append(np.c_[a,e_+1,e_])
    n0+=4*(mm+1)
P=np.concatenate(P); n=len(P); part("eye","",np.concatenate(I),position=P.astype("<f4"),normal=np.concatenate(NN).astype("<f4"),eo=np.concatenate(eo).astype("<f4"),lid=np.concatenate(lid).astype("<f4"),skinIndex=np.tile([hb,0,0,0],(n,1)).astype("u1"),skinWeight=np.tile([255,0,0,0],(n,1)).astype("u1"))
# lashes and brows, hair by hair
P,NN,I,FX=[],[],[],[]; n0=0; fine=d["fix"].reshape(-1,12)
def near(p): return np.argmin(((X[su]-p)**2).sum(1))
su=np.unique(F)
def fibre(pts,w,nrm,f):
    global n0
    D=np.gradient(pts,axis=0); S=np.cross(D,nrm); S/=np.linalg.norm(S,axis=1)[:,None]+1e-12; k=len(pts); ww=w*np.r_[np.linspace(.8,1,2),np.linspace(1,.12,k-2)][:,None]/2; P.append(np.r_[pts-S*ww,pts+S*ww]); NN.append(np.tile(nrm,(2*k,1))); FX.append(np.tile(f,(2*k,1))); a=np.arange(k-1)+n0; I.append(np.r_[np.c_[a,a+1,a+k],np.c_[a+1,a+k+1,a+k]]); n0+=2*k
for s,cn in enumerate(d["eye"]):
    sg=1 if s==0 else -1
    for up,rim,cnt in ((1,rimU[s],74),(0,rimL[s],40)):
        r=np.array(rim,int); r=r[np.argsort(X[r,0]*sg)]; p=X[r]; a=np.r_[0,np.cumsum(np.linalg.norm(np.diff(p,axis=0),axis=1))]; a/=a[-1]
        for j in range(cnt):
            t=np.clip((j+rg.random())/cnt*.93+.05,0,1); q=np.array([np.interp(t,a,p[:,k]) for k in range(3)]); f=np.stack([np.interp(t,a,fine[r,k]) for k in range(12)]); o=(q-cn)/np.linalg.norm(q-cn); fan=(t-.42)*1.25+rg.normal()*.10
            l=(0.0068+0.0016*np.sin(3.14*min(1,t*1.05)))*rg.uniform(.7,1.05)*(1 if t>.12 else .6) if up else 0.0040*rg.uniform(.6,1)
            dirv=np.array([sg*fan*0.8,(-.12 if up else -.5),1.0]); dirv/=np.linalg.norm(dirv); lift=np.array([sg*fan*.35,1.0 if up else -.22,.1]); u=np.linspace(0,1,6)[:,None]; pts=q+o*0.0002+dirv*l*u*(1-.28*u)+lift*l*(.62 if up else .5)*u**2.0; fibre(pts,0.00013*rg.uniform(.8,1.15) if up else 0.00009,np.array([0,.45,.9]) ,f)
P=np.concatenate(P); n=len(P); part("lash","",np.concatenate(I),position=P.astype("<f4"),normal=(np.concatenate(NN)).astype("<f4"),skinIndex=np.tile([hb,0,0,0],(n,1)).astype("u1"),skinWeight=np.tile([255,0,0,0],(n,1)).astype("u1"),**fixes(np.concatenate(FX).astype("i2"),np.full(n,8),np.full(n,hb)))
h=np.load("g/hair.npz"); n=len(h["P"]); part("hair","",h["I"],far=h["far"],under=((h["P"][:,1]<np.where(h["P"][:,2]>.02,1.40,1.385))*8).astype("u1")[:,None],position=h["P"].astype("<f4"),normal=h["N"].astype("<f4"),uv=h["uv"].astype("<f4"),shade=(np.clip(h["sh"][:,:2]*[200,255],0,255)).astype("u1"),along=np.c_[h["tg"]*0.5+0.5,h["sh"][:,2]].__mul__(255).round().astype("u1"),skinIndex=h["ji"].astype("u1"),skinWeight=h["jw"].astype("u1"),**fixes(h["fix"],np.full(n,10),np.full(n,hb)))
import os
if os.path.exists("g/wear.npz"):
    z=dict(np.load("g/wear.npz",allow_pickle=True)); z=__import__("lie").lie(z,m,b) if "tunic_X" in z and "silk_X" in z else z; fx_=lambda F,fj,fb:fixes(F,fj,fb)
    for n in sorted({k[:-2] for k in z if k.endswith("_X")}):
        q=lambda k:z[f"{n}_{k}"]; part("cloth",n,q("F"),under=np.asarray(q("under")).astype("u1")[:,None],position=q("X").astype("<f4"),normal=q("N").astype("<f4"),uv=(q("uv") if f"{n}_uv" in z else np.load(f"g/{n}-uv.npy")).astype("<f4"),near=np.c_[np.clip(q("ao")*255,0,255),255*q("inside")].astype("u1"),skinIndex=q("ji").astype("u1"),skinWeight=q("jw").astype("u1"),**fx_(np.clip(np.round(q("fix")),-32767,32767).astype("i2"),q("fj").astype(int),q("fb").astype(int)))
    if "tunic_X" in z: # the ao dai's edge the two panels hang from: 37 points in front, 37 behind, from the middle of the front round to her left (js panels.js); the slit's end lies between two of them
        TX,tp=z["tunic_X"],z["tunic_pc"]; low=(np.abs(TX[:,1]-1.0)<.035)&(np.abs(TX[:,0])<.2)&(z["tunic_inside"]==0); row=[]
        for p_ in (0,1):
            e_=z["tunic_hem"]; k_=np.unique(e_); k_=k_[low[k_]&(tp[k_]==p_)]; k_=k_[np.argsort(TX[k_,0]*(1-2*p_))]; q_=TX[k_];  l_=np.r_[0,np.cumsum(np.linalg.norm(np.diff(q_,axis=0),axis=1))]; row.append([int(k_[np.argmin(np.abs(l_-t))]) for t in (np.arange(37)+.5)/37*l_[-1]]); print("slit edge",p_,"points",len(k_),"mm",(l_[-1]*1000).round())
        ROW["clothtunic"]=row[0][18:]+row[1]+row[0][:18]
    s=np.load("g/shoe.npz"); u,p=s["uv"],s["part"]; n=len(u); uv_=np.where((p==0)[:,None],np.c_[u[:,0],u[:,1]*.5],np.where((p==1)[:,None],np.c_[u[:,0],.505+np.clip((u[:,1]+.43)/.65,0,1)*.24],np.c_[u[:,0]*.25,.76+u[:,1]*.23])); part("cloth","trainers",s["F"],under=z["shoe_under"].astype("u1")[:,None],position=s["X0"].astype("<f4"),normal=s["N"].astype("<f4"),uv=uv_.astype("<f4"),near=np.c_[np.full(n,235),0*p].astype("u1"),skinIndex=s["ji"].astype("u1"),skinWeight=s["jw"].astype("u1"),**fixes(np.zeros((n,12),"i2"),np.zeros(n,int),np.zeros(n,int)))
    if os.path.exists("g/guoc.npz"): s=np.load("g/guoc.npz"); n=len(s["uv"]); part("cloth","guoc",s["F"],position=s["X0"].astype("<f4"),normal=s["N"].astype("<f4"),uv=s["uv"].astype("<f4"),near=np.tile([235,0],(n,1)).astype("u1"),skinIndex=s["ji"].astype("u1"),skinWeight=s["jw"].astype("u1"),**fixes(np.zeros((n,12),"i2"),np.zeros(n,int),np.zeros(n,int)))
    cv=z["covered"].copy()
    q_=(np.abs(cv[:,0])<.15)&(cv[:,1]>1.03)&(cv[:,1]<1.24)&(cv[:,2]>.03); m_=np.zeros(len(cv),int)
    for k_,v_ in dict(tee=1,shirt=2,tunic=4,jacket=8).items(): # (wear.py BIT)
        m_|=np.where(q_,v_,0)
    cv[:,3]=cv[:,3].astype(int)|m_ # (over the chest cloth hangs free, further off than wear.py looks: her skin stayed there and threw its shadow on the cloth)
    if "tunic_X" in z: # the stiff collar stands over its own seam: skin below its middle is hidden, up to the seam itself (wear.py keeps 3 cm from every hem)
        rb=np.load("g/aodai0.npz",allow_pickle=True)["rib"].item(); q_=rb["X"][np.abs(rb["v"])<.005]
        def foot(P): d=np.linalg.norm(P[:,None]-q_[None],axis=2); i=d.argmin(1); return (d.min(1)<.036)&(P[:,1]<q_[i,1]+.014)
        k_=np.where((cv[:,1]>1.2)&(cv[:,3]!=255))[0]; k_=k_[foot(cv[k_,:3])]; cv[k_,3]=cv[k_,3].astype(int)|4; HU=np.zeros(len(v),"u1"); HU[foot(X[v])]=4; [q for q in parts if q[0]=='head'][0][3]['under']=HU[:,None]; print("under the collar's foot: body",len(k_),"head",int((HU>0).sum()))
    if "silk_X" in z: q_=(np.abs(cv[:,0])<.21)&(cv[:,1]>.14)&(cv[:,1]<z["silk_X"][:,1].max()-.018)&(cv[:,3]!=255); cv[q_,3]=cv[q_,3].astype(int)|64 # (inside the trousers all of her is hidden: some points at the hip had been missed and showed as brown squares when she walked)
    cv.astype("<f4").tofile("g/covered.bin")
def dump(parts,path):
    J=[]; B=[]; o=0
    def put(a,w):
        nonlocal o; t=a.dtype; ty={"f4":"Float32Array","i2":"Int16Array","u1":"Uint8Array","u4":"Uint32Array"}[t.str[1:]]; x=a.tobytes(); B.append(x); r=[ty,o,a.size,w]; o+=len(x); pad=-o&7; B.append(b"\0"*pad); o+=pad; return r
    for kind,name,I,a in parts: J.append(dict(kind=kind,name=name,**({"far":put(np.ascontiguousarray(FAR[kind+name]).astype("<u4").ravel(),3)} if FAR.get(kind+name) is not None else {}),**({"row":ROW[kind+name]} if kind+name in ROW else {}),index=put(np.ascontiguousarray(I).ravel(),3),a={k:put(np.ascontiguousarray(v),v.shape[1]) for k,v in a.items()})); print(kind,name,len(I),"tris")
    json.dump(J,open(path+".json","w")); open(path+".bin","wb").write(b"".join(B))
if __name__=="__main__": dump(parts,"g/parts")
