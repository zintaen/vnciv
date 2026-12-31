"""The ao dai and its trousers laid on her, after the sewing and before packing (parts.py): the trousers' waist up to her waist and on the skin; the bodice's last hand's breadth above the slit
turned to hang straight, so that it goes over into the panels without a line; the sleeves drawn to the arm: ease by station, 2 cm of girth at the upper arm, 2.5 at the wrist."""
import numpy as np
ss=lambda x:np.clip(x,0,1)**2*(3-2*np.clip(x,0,1)); unit=lambda v:v/np.maximum(np.linalg.norm(v,axis=1),1e-12)[:,None]
def normals(X,F,at): # (points in one place share one)
    n=np.zeros_like(X); f=np.cross(X[F[:,1]]-X[F[:,0]],X[F[:,2]]-X[F[:,0]]); [np.add.at(n,F[:,k],f) for k in range(3)]; q=np.stack([np.bincount(at,n[:,k]) for k in range(3)],1)[at]; return unit(q)
def lie(z,m,b):
    V,T=b["V"].astype(float),b["tri"]; J={k:np.array(v,float) for k,v in m["J"].items()}; arm=[i for i,(n,_) in enumerate(m["bones"]) if n.split("_")[0] in ("upperarm","forearm","hand","elbow","thumb","index","middle","ring","pinky")]
    aw=sum(np.isin(b["ji"][:,k],arm)*b["jw"][:,k]/255. for k in range(4)); r=np.random.default_rng(1); u=r.dirichlet((1,1,1),24)
    def dense(t): return np.einsum("ij,njk->nik",u,V[t]).reshape(-1,3)
    ZC=.03; tr=T[(aw[T]<.3).all(1)&(V[T][:,:,1]>.78).all(1)&(V[T][:,:,1]<1.12).all(1)]; Q=dense(tr); NA=72; y0,dy=.80,.006; R=np.zeros((50,NA))
    a=((np.arctan2(Q[:,0],Q[:,2]-ZC)/(2*np.pi)*NA).round().astype(int))%NA; k=((Q[:,1]-y0)/dy).round().astype(int); ok=(k>=0)&(k<50); np.maximum.at(R,(k[ok],a[ok]),np.hypot(Q[:,0],Q[:,2]-ZC)[ok]); assert (R>0).mean()>.97
    for _ in range(3): R=np.where(R>0,R,np.maximum.reduce([np.roll(R,1,1),np.roll(R,-1,1)]))
    R=np.maximum(R,(np.roll(R,1,1)+np.roll(R,-1,1)+2*R)/4)
    def skin(P): f=((np.arctan2(P[:,0],P[:,2]-ZC)/(2*np.pi)*NA)%NA); g=np.clip((P[:,1]-y0)/dy,0,48.99); i,j=g.astype(int),f.astype(int)%NA; s,t=g%1,f%1; return (R[i,j]*(1-t)+R[i,(j+1)%NA]*t)*(1-s)+(R[i+1,j]*(1-t)+R[i+1,(j+1)%NA]*t)*s
    # the trousers
    X=z["silk_X"].astype(float).copy(); top=X[:,1].max(); X[:,1]+=.028*ss((X[:,1]-(top-.075))/.075); top=X[:,1].max(); w=ss((X[:,1]-(top-.085))/.055); l=np.hypot(X[:,0],X[:,2]-ZC); to=skin(X)+np.where(z["silk_inside"]>0,.0012,.0036); to=np.minimum(to,l+.004); f=(l+(to-l)*w)/l
    print("trousers' waist at",top.round(3),"stood off the skin mm",((l-skin(X))[X[:,1]>top-.012]*1000).mean().round(1),"now",((l*f-skin(X))[X[:,1]>top-.012]*1000).mean().round(1)); X[:,0]*=f; X[:,2]=ZC+(X[:,2]-ZC)*f; _,at=np.unique(z["silk_X"].round(6),axis=0,return_inverse=True); at=at.ravel()
    n0=z["silk_N"].astype(float); g0,g1=normals(z["silk_X"].astype(float),z["silk_F"],at),normals(X,z["silk_F"],at); z["silk_N"]=unit(n0+(g1-g0)).astype("f4"); z["silk_X"]=X.astype("f4")
    # the ao dai
    X=z["tunic_X"].astype(float).copy(); N=z["tunic_N"].astype(float); pc=z["tunic_pc"]; _,at=np.unique(X.round(6),axis=0,return_inverse=True); at=at.ravel(); g0=normals(X,z["tunic_F"],at); body=(pc<2)&(X[:,1]<1.10)
    k=ss((1.070-X[:,1])/.075)*body; l=np.maximum(np.hypot(X[:,0],X[:,2]-ZC),1e-6); X[:,[0,2]]+=np.c_[X[:,0],X[:,2]-ZC]/l[:,None]*(.0075*k)[:,None]
    slv=(pc==2)|(pc==3); far=lambda p,A:np.sqrt(((p[:,None]-A[None])**2).sum(2))
    for sg,s in ((1,"L"),(-1,"R")):
        S,E,Hn=J["upperarm_"+s],J["forearm_"+s],J["hand_"+s]; L1,L2=np.linalg.norm(E-S),np.linalg.norm(Hn-E); x1,x2=(E-S)/L1,(Hn-E)/L2; q=dense(T[(np.abs(V[T][:,:,0])>.12).all(1)&(V[T][:,:,0]*sg>0).all(1)&(V[T][:,:,1]>.85).all(1)&(V[T][:,:,1]<1.36).all(1)])
        qn=np.repeat(unit(np.cross(V[T][:,1]-V[T][:,0],V[T][:,2]-V[T][:,0]))[(np.abs(V[T][:,:,0])>.12).all(1)&(V[T][:,:,0]*sg>0).all(1)&(V[T][:,:,1]>.85).all(1)&(V[T][:,:,1]<1.36).all(1)],24,0)
        i_=np.where((X[:,0]*sg>.125)&(slv|((pc<2)&(X[:,1]>1.19)))&(z["tunic_inside"]==0))[0]; d=np.zeros(len(i_)); dn=np.zeros((len(i_),3))
        for c in range(0,len(i_),400): D=far(X[i_[c:c+400]],q); e=np.argpartition(D,6,1)[:,:6]; o=X[i_[c:c+400]][:,None]-q[e]; h=(o*qn[e]).sum(2); d[c:c+400]=h.mean(1); dn[c:c+400]=qn[e].mean(1)
        dn=unit(dn); p=X[i_]; t=np.where((p-E)@x2>0,L1+(p-E)@x2,(p-S)@x1); cap=np.interp(t,[-.05,.05,L1,L1+L2],[.0020,.0022,.0028,.0036]); on=ss((np.abs(p[:,0])-.125)/.03); D=np.zeros(len(X)); D[i_]=np.maximum(0,d-cap)*on*(d<.03); M=np.zeros_like(X); M[i_]=dn
        e=np.r_[z["tunic_F"][:,:2],z["tunic_F"][:,1:]]; e=at[e]; n_=np.bincount(e.ravel(),minlength=at.max()+1).clip(1); c_=np.bincount(at).clip(1); G=np.stack([np.bincount(at,-(M*D[:,None])[:,k_]) for k_ in range(3)],1)/c_[:,None]
        for _ in range(6): Q_=np.zeros_like(G); np.add.at(Q_,e[:,0],G[e[:,1]]); np.add.at(Q_,e[:,1],G[e[:,0]]); G=G*.5+Q_/n_[:,None]*.5
        X+=G[at]*.95; print("sleeve",s,"stood off mm",(d[(t>0)]*1000).mean().round(1),"drawn in mean",(np.linalg.norm(G[at][i_],axis=1)*1000).mean().round(1),"most",(np.linalg.norm(G[at][i_],axis=1)*1000).max().round(1))
    # the turned-in edge of a cuff goes in with its sleeve: a millimetre under the cloth, never out over it
    u=np.where(slv&(z["tunic_inside"]>0))[0]; o=np.where(slv&(z["tunic_inside"]==0))[0]; on_=normals(X,z["tunic_F"],at)[o]
    for c in range(0,len(u),400): e=far(X[u[c:c+400]],X[o]).argmin(1); h=((X[u[c:c+400]]-X[o[e]])*on_[e]).sum(1); X[u[c:c+400]]-=on_[e]*np.maximum(0,h+.0009)[:,None]*(h<.02)[:,None]
    g1=normals(X,z["tunic_F"],at); N=unit(N+(g1-g0)); k=ss((1.065-X[:,1])/.065)*body; k=np.where(z["tunic_inside"]>0,0,k); N[:,1]*=1-k; N=unit(N) # (at the slit it looks straight out, and the panels go on from there: js panels.js edge)
    z["tunic_N"]=N.astype("f4"); z["tunic_X"]=X.astype("f4"); return z
