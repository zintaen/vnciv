"""The sewn clothes made ready to wear, inner ones first: nothing through anything, hems turned in, how much sky a point sees. blender -b -P wear.py -- g/wear.npz jeans=g/jeans0.npz slacks=.. silk=.. tee=.. shirt=.. tunic=.. jacket=..: every outer thing is laid over all that may be under it, so they mix"""
import bpy, sys,os; sys.path.insert(0,os.getcwd()); import numpy as np, common
from mathutils.bvhtree import BVHTree
from mathutils import Vector
a=sys.argv[sys.argv.index("--")+1:]; m,b=common.body(); RAW=b["V"].astype(float); BF=b["tri"]; BV=common.even(b,RAW); vec=lambda P:[Vector(p) for p in P]; SH=np.load('g/shoe.npz'); SF=SH['F'][(SH['part']<2)[SH['F'][:,0]]]; under=[(BV,BF,.0018),(SH['X0'],SF,.0015)]; out={}; r=np.random.default_rng(2); Q=r.normal(size=(40,3)); Q/=np.linalg.norm(Q,axis=1)[:,None]; G={}
def ring(F): # directed edges on the rim
    e=np.r_[F[:,[0,1]],F[:,[1,2]],F[:,[2,0]]]; k=e.min(1).astype(np.int64)*10**7+e.max(1); u,i,c=np.unique(k,return_index=True,return_counts=True); return e[i[c==1]]
LAYER=dict(jeans=0,slacks=0,silk=0,tee=1,shirt=1,tunic=1,jacket=2); BIT=dict(tee=1,shirt=2,tunic=4,jacket=8,jeans=16,slacks=32,silk=64,trainers=128); skinny=under; ss_=lambda x:np.clip(x,0,1)**2*(3-2*np.clip(x,0,1))
for it in a[1:]:
    n,p=it.split("="); under=skinny+[(q_["X"],q_["F"],.0040 if LAYER[n]==1 else .0055) for k_,q_ in G.items() if LAYER[k_]<LAYER[n]]; d=np.load(p,allow_pickle=True); SL_=np.array(['sleeve' in str(d['names'][k_]) for k_ in d['pc']]); ON=[None]*len(under)
    if LAYER[n]==2: # over a shirt: sleeve over sleeve and body over body, not one against the other (at the armpit both are near)
        under,ON=[],[]
        for k_,q_ in G.items():
            if LAYER[k_]==2: continue
            s_=np.array(['sleeve' in str(q_['d']['names'][j_]) for j_ in q_['d']['pc']])
            for on_ in (True,False):
                f_=q_['F'][(s_[q_['F']]==on_).all(1)]
                if len(f_): under.append((q_['X'],f_,.0045)); ON.append(on_)
    X,F,g=d["X0"].astype(float),d["F"].astype(int),d["group"]
    if "ready" in d.files: # (cut and draped on her already: aodai.py, daibake.py)
        N=common.vnormals(X,F); N=np.stack([np.bincount(g,N[:,k],minlength=len(X)) for k in range(3)],1)[g]; N/=np.linalg.norm(N,axis=1)[:,None]; e=np.sort(np.r_[F[:,[0,1]],F[:,[1,2]],F[:,[2,0]]],1); _,i,c=np.unique(np.sort(g[e],1),axis=0,return_index=True,return_counts=True); hem=e[i[c==1]]; hem=hem[~((X[hem][:,:,1]>1.27)&(np.abs(X[hem][:,:,0])<.10)).all(1)]; G[n]=dict(X=X,F=F,N=N,hem=hem,d=d,R=d["R"][:,:2],rim=ring(F),g=g); print(n,"ready, hem edges",len(hem)); continue
    e=np.r_[F[:,[0,1]],F[:,[1,2]],F[:,[2,0]]]; dg=np.bincount(e.ravel(),minlength=len(X))[:,None]
    def soft(D,k,w=1):
        for _ in range(k): Z=np.zeros_like(D); np.add.at(Z,e[:,0],D[e[:,1]]); np.add.at(Z,e[:,1],D[e[:,0]]); D=D+(Z/dg-D)*w; D=np.stack([np.bincount(g,D[:,k_],minlength=len(X))/np.maximum(np.bincount(g,minlength=len(X)),1) for k_ in range(D.shape[1])],1)[g]
        return D
    def norm(X): N=common.vnormals(X,F); N=np.stack([np.bincount(g,N[:,k],minlength=len(X)) for k in range(3)],1)[g]; return N/np.maximum(np.linalg.norm(N,axis=1),1e-9)[:,None]
    N=norm(X); c=(X-X.mean(0)); s=np.sign((N[:,[0,2]]*c[:,[0,2]]).sum()); 
    if n=="tunic": # cut to her (darts): what stands off the waist and the back is taken in
        tb=BVHTree.FromPolygons(vec(BV),BF.tolist()); D=np.zeros_like(X)
        for i,x in enumerate(X):
            if "sleeve" in str(d["names"][d["pc"][i]]): continue
            k=ss_((1.20-x[1])/.07); q_,n_,_,g_=tb.find_nearest(Vector(x)); D[i]=-(x-np.array(q_))/max(g_,1e-6)*max(0,g_-(.005+.010*(1-np.exp(-g_/.03))))*k
        print("tunic taken in by mm",(np.linalg.norm(D,axis=1).max()*1000).round(1)); X=X+soft(D,10,.6); X=X+(soft(X,12,.6)-X)*ss_((1.20-X[:,1])/.07)[:,None]*(np.array(["sleeve" not in str(d["names"][k]) for k in d["pc"]]))[:,None]
    if n in ("tee","shirt","jacket"): # it hangs by its weight, near the hips, not like a bell: the lower it is, the less it stands off what is under it
        V_=np.r_[BV]; F_=BF
        for V2,F2,_h in (under[2:] if LAYER[n]<2 else under): F_=np.r_[F_,F2+len(V_)]; V_=np.r_[V_,V2]
        tb=BVHTree.FromPolygons(vec(V_),F_.tolist()); D=np.zeros_like(X); lo=np.percentile(X[:,1],2); k_=np.clip((1.17-X[:,1])/(1.17-lo),0,1.1)*(np.abs(X[:,0])<.21); c_=np.c_[X[:,0]*.35,X[:,1],0*X[:,0]]; dr=(X-c_)*[1,0,1]; l_=np.linalg.norm(dr,axis=1); dr/=l_[:,None]; an=np.arctan2(X[:,0],X[:,2]); A_=[]
        for i in np.where(k_>.86)[0]: # how far the hem stands off the hips, all round
            h=tb.ray_cast(Vector(c_[i]+dr[i]*.45),Vector(-dr[i]),.45)
            if h[0] is not None: A_.append((an[i],l_[i]-.45+h[3]))
        A_=np.array(A_); ex=np.array([(lambda w_:max(0,(w_*A_[:,1]).sum()/w_.sum()-(.017 if n=='tee' else .026)))(np.exp((np.cos(q-A_[:,0])-1)/.03)) for q in np.linspace(-np.pi,np.pi,73)]); D=-dr*(np.interp(an,np.linspace(-np.pi,np.pi,73),ex)*(.97 if n=='tee' else .8)*k_)[:,None]
        print("tee drawn in by mm",(np.linalg.norm(D,axis=1).max()*1000).round(1)); X=X+soft(D,6,.6)
    X=soft(X,2,.5) # the small teeth of the reckoning go
    tb=BVHTree.FromPolygons(vec(BV),BF.tolist()) # (first what the reckoning left deep inside her, up to 6 cm: the passes below look only 14 mm far)
    X_=X.copy()
    for go in range(12):
        D=np.zeros_like(X)
        for i,x in enumerate(X):
            q,nn,_,_=tb.find_nearest(Vector(x),.06)
            if q is not None: D[i]=np.array(nn)*max(0,.003-(x-np.array(q))@np.array(nn))
        m_=np.linalg.norm(D,axis=1); print(n,"deep",go,int((m_>.007).sum()),(m_.max()*1000).round(1)) if go in (0,11) else None
        S=soft(D,6); X=X+np.where(np.linalg.norm(S,axis=1)[:,None]>m_[:,None],S,D)
    far_=np.linalg.norm(X-X_,axis=1)>.006
    if far_.any(): # (what came from deep inside is evened with its neighbours, then once more laid outside her)
        w_=np.clip(soft(far_[:,None]*1.,8)*2.5,0,1)*ss_((X[:,1]-1.24)/.04)[:,None]; X=X*(1-w_)+soft(X,25)*w_
    if LAYER[n]>0:
        w_=(ss_((X[:,1]-1.02)/.06)*(1-ss_((X[:,1]-1.24)/.05))*ss_((X[:,2]-.05)/.03)*(1-ss_((np.abs(X[:,0])-.14)/.03)))[:,None]
        for _ in range(4): N_=norm(X); q_=soft(X,40)-X; o_=(q_*N_).sum(1,keepdims=True); X=X+N_*np.clip(o_,0,None)*w_
        X=X+(soft(X,8)-X)*w_*.7
    for go in range(9):
        if len(under)>1: tb=BVHTree.FromPolygons(vec(BV),BF.tolist()); NB=np.array([np.array(tb.find_nearest(Vector(x))[1]) for x in X])
        D=np.zeros_like(X); bad=0
        for (V2,F2,h),on_ in zip(under,ON):
            t=BVHTree.FromPolygons(vec(V2),F2.tolist())
            for i,x in enumerate(X):
                if on_ is not None and SL_[i]!=on_: continue
                q,nn,f,dist=t.find_nearest(Vector(x),.014)
                if q is None: continue
                z=(x-np.array(q))@np.array(nn)
                if z<h:
                    if h-z>np.linalg.norm(D[i]): D[i]=np.array(nn)*(h-z) # (the farthest push, not their sum: three tops lie at nearly one place)
                    bad+=z<0
            if len(V2)==len(BV) or len(V2)==len(SH['X0']): continue
            FX=F if on_ is None else F[(SL_[F]==on_).all(1)]
            if not len(FX): continue
            tt=BVHTree.FromPolygons(vec(X),FX.tolist()); # and what lies under it may not look out between its points
            for p in V2[np.unique(F2)]:
                q,nn,f,dist=tt.find_nearest(Vector(p),.012)
                if q is None: continue
                nn=np.array(nn); nn=nn if nn@NB[FX[f]].mean(0)>0 else -nn; z=(p-np.array(q))@nn
                if z>-h*.6: D[FX[f]]=np.where(np.abs(D[FX[f]]).sum(1)[:,None]>np.linalg.norm(nn*(z+h*.6)),D[FX[f]],nn*(z+h*.6))
        print(n,"pass",go,"inside",bad,"push mm",(np.linalg.norm(D,axis=1).max()*1000).round(2)); 
        if go<8: S=soft(D,3 if LAYER[n]<2 else 12); X=X if LAYER[n]<2 else soft(X,2,.5); X=X+np.where(np.linalg.norm(S,axis=1)[:,None]>np.linalg.norm(D,axis=1)[:,None],S,D)
        else: X=X+D*np.minimum(1,.003/np.maximum(np.linalg.norm(D,axis=1),1e-9))[:,None]
    # which way is out: the pieces may be wound either way
    N=norm(X); t=BVHTree.FromPolygons(vec(BV),BF.tolist()); v=np.array([(x-np.array(t.find_nearest(Vector(x))[0])) for x in X[::7]]); 
    pc=d["pc"]
    for k in range(pc.max()+1):
        w=pc[::7]==k
        if ((v*N[::7])[w].sum(1)>0).mean()<.5: T=pc[F[:,0]]==k; F[T]=F[T][:,::-1]
    N=norm(X); rim=ring(F); sewn=np.unique(d["sew"]); hem=rim[~np.isin(rim,sewn).all(1)]; R=d["R"][:,:2]
    G[n]=dict(X=X,F=F,N=N,hem=hem,d=d,R=R,rim=rim,g=g)
    print(n,"hem edges",len(hem))
# sky seen, with everything she wears (arms held out as the mesh has them)
for n,q in G.items():
    bf_=BF[~((np.abs(BV[BF][:,:,0])<.16)&(BV[BF][:,:,1]>1.03)&(BV[BF][:,:,1]<1.24)&(BV[BF][:,:,2]>.03)).any(1)] if LAYER[n]>0 else BF # (over the chest a top has its own form, flatter than hers: what stands through it there is not drawn, parts.py, and shades nothing)
    T=BVHTree.FromPolygons(vec(np.r_[BV,q["X"]]),np.r_[bf_,q["F"]+len(BV)].tolist())
    X,F,N=q["X"],q["F"],q["N"]; ao=np.ones(len(X))
    for i in range(len(X)):
        s=w=0; p=Vector(X[i]+N[i]*.0012)
        for d in Q: c=d@N[i]; dd=d if c>0 else -d; c=abs(c); w+=c; h=T.ray_cast(p,Vector(dd),.10); s+=c*(0 if h[0] is None else 1-h[3]/.10)
        ao[i]=1-s/w
    d=q["d"]; g=q["g"]; e=q["hem"]; rib=None
    if "ready" in d.files: b_=d["rib"].item(); pk_=len(d["names"]); rib=dict(X=b_["X"],N=b_["N"],F=b_["F"],R=np.c_[b_["u"]+pk_*2.,b_["v"]],pc=np.full(len(b_["X"]),pk_),ao=b_["ao"],src=b_["src"]); e=e[(np.abs(X[e][:,:,0])>.24).all(1)|((n=='jacket')&(X[e][:,:,1]<.95).all(1))] # (its lower edge is no hem: the panels go on from there)
    elif LAYER[n]>0: # the neck: its edge drawn as one even curve, and on it a ribbed band, a shirt's collar (stand and leaf), an ao dai's stand, a hood that lies on the back
        H_={"shirt":.029,"tunic":.034,"jacket":.040}.get(n,0); open_={"shirt":.10,"jacket":.05}.get(n,0)
        def prof_(a_):
            f=min(abs(a_),2*np.pi-abs(a_)); b=ss_((f-1.0)/1.3)
            if n=="tee": return [(-.0030,.0004),(-.0022,.0016),(.004,.0019),(.010,.0019),(.0150,.0017),(.0172,.0002),(.0160,-.0014),(.008,-.0016),(-.004,-.0020)]
            if n=="tunic": return [(-.003,.0012),(.012,.0014),(H_-.002,.0014),(H_,.0004),(H_-.001,-.0008),(.012,-.0010),(-.003,-.0012)]
            if n=="shirt": l=.041+.026*np.exp(-(f/.30)**2); return [(-.003,.0010),(.008,.0012),(H_-.002,.0030),(H_-.5*l,.0072),(H_-l+.001,.0112),(H_-l,.0127),(H_-.5*l,.0090),(H_+.0005,.0050),(H_+.0035,.0012),(H_,-.0008),(.012,-.0012),(-.003,-.0014)]
            return [(-.003,.0012),(.010,.002),(-.010-.09*b,.004+.004*b),(-.022-.135*b,.010+.016*b),(-.018-.10*b,.012+.042*b),(H_*.3-.03*b,.011+.044*b),(H_-.002,.008+.020*b),(H_+.004,.003+.006*b),(H_,-.0010),(.012,-.0014),(-.003,-.0016)]
        nk=(X[e][:,:,1]>1.25).all(1)&(np.abs(X[e][:,:,0])<.10).all(1); un=np.unique(e[nk]); e=e[~nk]; c0=X[un].mean(0); an=np.arctan2(X[un][:,0]-c0[0],X[un][:,2]-c0[2]); base=lambda a_:np.stack([np.ones_like(a_)]+[f_(h_*a_) for h_ in range(1,5) for f_ in (np.cos,np.sin)],1); four=lambda Y:np.linalg.lstsq(base(an),Y,rcond=None)[0]
        nn_={v:[] for v in un}
        for t in F:
            for i in range(3):
                if t[i] in nn_: nn_[t[i]]+=[t[(i+1)%3],t[(i+2)%3]]
        inn=np.array([np.mean([X[j]-X[v] for j in nn_[v] if j not in nn_] or [[0,-1e-3,0]],0) for v in un]); inn/=np.linalg.norm(inn,axis=1)[:,None]; cX,cN,cI=four(X[un]),four(N[un]),four(inn); print("neck edge uneven by mm",(np.linalg.norm(base(an)@cX-X[un],axis=1).max()*1000).round(1)); X[un]=base(an)@cX; C_=80; aa=np.linspace(-np.pi,np.pi,C_+1) if not open_ else np.linspace(open_,2*np.pi-open_,C_+1); L_=base(aa)@cX; Nn=base(aa)@cN; Nn/=np.linalg.norm(Nn,axis=1)[:,None]; U_=-(base(aa)@cI); U_/=np.linalg.norm(U_,axis=1)[:,None]; hz=(c0-L_)*[1,0,1]; hz/=np.linalg.norm(hz,axis=1)[:,None]; U_=U_*.75+hz*.75 if n=='tee' else np.array([0,1.,0])+hz*({'jacket':.05,'tunic':.70}.get(n,.30)); U_/=np.linalg.norm(U_,axis=1)[:,None]; Nn=Nn if n=='tee' else np.array([0,.12,0])-hz; Nn=Nn-U_*(Nn*U_).sum(1)[:,None]; Nn/=np.linalg.norm(Nn,axis=1)[:,None]
        PR=np.array([prof_(x) for x in aa]); prof=PR.mean(0); lr=np.r_[0,np.cumsum(np.linalg.norm(np.diff(L_,axis=0),axis=1))]; hd_=np.load("g/head.npz",allow_pickle=True); own_=BVHTree.FromPolygons(vec(X),F.tolist()); sk=[BVHTree.FromPolygons(vec(BV),BF.tolist()),BVHTree.FromPolygons(vec(hd_["X"].astype(float)),hd_["F"].astype(int).tolist())]; W_=np.array([L_+U_*PR[:,k_,:1]+Nn*PR[:,k_,1:] for k_ in range(len(prof))]); push=np.zeros((C_+1,3))
        for j in range(C_+1):
            for go in range(4):
                for k_ in range(len(prof)):
                    for t_ in sk:
                        q_,n_,_,ds_=t_.find_nearest(Vector(W_[k_,j]+push[j]),.02)
                        if q_ is not None: z_=(W_[k_,j]+push[j]-np.array(q_))@np.array(n_); push[j]+=np.array(n_)*max(0,.0022-z_)
        for _ in range(6): push[:-1]=np.maximum(np.abs(push[:-1]),0)*np.sign(push[:-1])*.5+.25*(np.roll(push[:-1],1,0)+np.roll(push[:-1],-1,0)); push[-1]=push[0] if not open_ else push[-1]
        W_=W_+push*np.clip((np.array([t_ for t_,_ in prof])+.004)/.012,0,1)[:,None,None]; 
        if n in ("shirt","jacket"): # the leaf and the hood lie on the cloth, not in it
            for k_ in range(len(prof)):
                if prof[k_,0]>-.004 and prof[k_,1]<.004: continue
                D_=np.zeros((C_+1,3))
                for j in range(C_+1):
                    for t_,h_ in ((own_,.0022+max(0,prof[k_,1]-.004)*.5),(sk[0],.006)):
                        q_,n_,_,_=t_.find_nearest(Vector(W_[k_,j]+D_[j]),.06)
                        if q_ is None: continue
                        n_=np.array(n_); n_=n_ if n_@(-hz[j]+np.array([0,.8,0]))>0 else -n_; z_=(W_[k_,j]+D_[j]-np.array(q_))@n_; D_[j]+=n_*max(0,h_-z_)
                for _ in range(4): D_[1:-1]=np.where(np.linalg.norm(D_[1:-1],axis=1)[:,None]>np.linalg.norm((D_[:-2]+D_[2:])/2,axis=1)[:,None],D_[1:-1],(D_[:-2]+D_[2:])/2)
                W_[k_]+=D_
        if n=="jacket": # (the hood's round is one soft curve, no horns where the push ends)
            for _ in range(40): W_[2:-2,1:-1]=W_[2:-2,1:-1]*.5+(W_[2:-2,:-2]+W_[2:-2,2:])*.25
        near_=[un[np.argmin(((X[un]-L_[j])**2).sum(1))] for j in range(C_+1)]; near_[-1]=near_[0] if not open_ else near_[-1]; print("band pushed mm",(np.abs(push).max()*1000).round(1))
        T1=np.gradient(W_,axis=0); T2=np.gradient(W_,axis=1); T2[:,0],T2[:,-1]=((W_[:,1]-W_[:,-2])/2,)*2 if not open_ else (T2[:,0],T2[:,-1]); Nb=np.cross(T2,T1); Nb/=np.linalg.norm(Nb,axis=2)[:,:,None]; Nb*=np.sign((Nb[1]*Nn).sum()); i_,j_=np.meshgrid(np.arange(len(prof)-1),np.arange(C_),indexing="ij"); a_=(i_*(C_+1)+j_).ravel(); Fb=np.r_[np.c_[a_,a_+C_+1,a_+1],np.c_[a_+1,a_+C_+1,a_+C_+2]]; Wf=W_.reshape(-1,3); fn_=np.cross(Wf[Fb[:,1]]-Wf[Fb[:,0]],Wf[Fb[:,2]]-Wf[Fb[:,0]]); Fb=Fb[:,::-1] if (fn_*Nb.reshape(-1,3)[Fb[:,0]]).sum()<0 else Fb
        pk_=len(d["names"]); acr=np.r_[0,np.cumsum(np.linalg.norm(np.diff(np.array(prof),axis=0),axis=1))]; rib=dict(X=Wf,N=Nb.reshape(-1,3),F=Fb,R=np.stack(np.meshgrid(acr,lr,indexing="ij"),-1)[...,::-1].reshape(-1,2)+[pk_*2.,0],pc=np.full(len(Wf),pk_),ao=np.repeat([.75,.85,.95,1,1,.9,.6,.4,.3] if n=='tee' else np.clip(.35+(prof[:,1]-prof[:,1].min())/.006,.4,1),C_+1),src=np.tile(near_,len(prof)))
    rng_=q["hem"]; fix=d["fixv"] if "ready" in d.files else b["fix"].reshape(-1,12)[d["best"]].astype(float); fj,fb=b["fixj"][d["best"]],b["fixb"][d["best"]]
    # a hem: down over the edge and 14 mm up on the inside
    u=np.unique(e); rk={v:i for i,v in enumerate(u)}; nb={v:[] for v in u}; 
    for t in F: 
        for i in range(3):
            if t[i] in nb: nb[t[i]]+=[t[(i+1)%3],t[(i+2)%3]]
    inn=np.array([np.mean([X[j]-X[v] for j in nb[v] if j not in rk] or [[0,0,0]],0) for v in u]); inn/=np.linalg.norm(inn,axis=1)[:,None]+1e-9; k=len(u); n0=len(X); th=dict(jeans=.0022,silk=.0010,tunic=.0010,shirt=.0014,slacks=.0016).get(n,.0026)
    P1=X[u]-N[u]*th; ts=BVHTree.FromPolygons(vec(X),F.tolist()); P2=[]
    for i_ in range(k): q_,n_,_,_=ts.find_nearest(Vector(X[u[i_]]+inn[i_]*.014)); n_=np.array(n_); n_=n_ if n_@N[u[i_]]>0 else -n_; P2.append(np.array(q_)-n_*th*1.1)
    P2=np.array(P2); src=np.r_[np.arange(n0),u,u,u]; X=np.r_[X,X[u]-inn*.0003,P1-inn*.0003,P2]; e2=np.array([[rk[x],rk[y]] for x,y in e]); a0,a1,a2=n0,n0+k,n0+2*k; st=[]
    for p,q_ in ((a0,a1),(a1,a2)): st+=[np.c_[e2[:,0]+p,e2[:,0]+q_,e2[:,1]+p],np.c_[e2[:,1]+p,e2[:,0]+q_,e2[:,1]+q_]]
    F=np.r_[F]; F=np.r_[F,*st]; dn=-inn; N=np.r_[N,(dn+N[u]*.5),(dn-N[u]*.5),-N[u]]; N/=np.linalg.norm(N,axis=1)[:,None]+1e-9
    # distance to the rim on the flat cloth, mm: seams, hems
    R=q["R"]; pc=d["pc"]
    if rib:
        nr=len(X); src2=np.r_[src,rib["src"]]; X=np.r_[X,rib["X"]]; N=np.r_[N,rib["N"]]; F=np.r_[F,rib["F"]+nr]; m2=len(rib["X"]); hid=np.zeros(len(X))
        out.update({f"{n}_{x}":y for x,y in dict(X=X,N=N,F=F,R=np.r_[R[src],rib["R"]],pc=np.r_[pc[src],rib["pc"]],ao=np.r_[ao,ao[u],ao[u]*.6,ao[u]*.3,rib["ao"]],ji=d["ji"][src2],jw=d["jw"][src2],fix=fix[src2],fj=fj[src2],fb=fb[src2],inside=np.r_[np.zeros(n0+k),np.ones(2*k),np.zeros(m2)],rim=q["rim"],hem=q["hem"],**(dict(uv=np.r_[d["uv"][src],b_["uv"]]) if "ready" in d.files else {}),sew=d["sew"],g=np.r_[g,u,u,u,np.arange(m2)+g.max()+1],names=np.r_[d["names"],["rib" if n=="tee" else "collar"]]).items()})
        if "ready" in d.files: [out[f"{n}_{x}"].__setitem__(slice(-m2,None),b_[x]) for x in ("ji","jw","fix")]
        continue
    out.update({f"{n}_{x}":y for x,y in dict(X=X,N=N,F=F,R=R[src],pc=pc[src],ao=np.r_[ao,ao[u],ao[u]*.6,ao[u]*.3],ji=d["ji"][src],jw=d["jw"][src],fix=fix[src],fj=fj[src],fb=fb[src],inside=np.r_[np.zeros(n0+k),np.ones(2*k)],rim=q["rim"],hem=e,sew=d["sew"],g=np.r_[g,u,u,u],names=d["names"]).items()})
# what is hidden by what, a bit for each garment (near.js leaves out what is under what she wears): deeper than `gap` inside its hems and, straight out or by the nearest cloth, behind it
tree_={n:BVHTree.FromPolygons(vec(q["X"]),q["F"].tolist()) for n,q in G.items()}; hems_={n:q["X"][np.unique(q["hem"])] for n,q in G.items()}
def under_(P,N,n,gap,pit=lambda p:False):
    T=tree_[n]; o=np.zeros(len(P),bool)
    for i,x in enumerate(P):
        if np.linalg.norm(hems_[n]-x,axis=1).min()<(.010 if pit(x) else gap): continue
        p=Vector(x-N[i]*.002); h=T.ray_cast(p,Vector(N[i]),.12)
        if h[0] is not None: o[i]=True; continue
        h=T.find_nearest(Vector(x),.03); o[i]=h[0] is not None and (x-np.array(h[0]))@np.array(h[1])<0
    return o
for n in G:
    X,N=out[n+"_X"],out[n+"_N"]; X=np.asarray(X,float); u=np.zeros(len(X),int)
    for o_ in G:
        if LAYER[o_]>LAYER[n]: u|=BIT[o_]*under_(X,N,o_,.030)
    if n in ("tee","shirt") and "jacket" in G: # (under a jacket the shirt is tucked in: nothing of it hangs out below)
        h_=hems_["jacket"]; h_=h_[(h_[:,1]<1)&(np.abs(h_[:,0])<.22)&(h_[:,2]<.24)]; u|=BIT["jacket"]*((X[:,1]<h_[:,1].max()+.06)&(np.abs(X[:,0])<.21))
    out[n+"_under"]=u; print(n,"hidden by",{k:round(float((u&v>0).mean()),2) for k,v in BIT.items() if (u&v).any()})
SX=SH["X0"].astype(float); SN=np.zeros_like(SX); SN[:,1]=.0; c_=np.array([(SX[(SX[:,0]>0)==(x>0)]).mean(0) for x in SX[:,0]]); SN=(SX-c_)*[1,0,1]; SN/=np.maximum(np.linalg.norm(SN,axis=1),1e-9)[:,None]; hs_=np.zeros(len(SX),int)
for n in G:
    if LAYER[n]>0: continue
    o=np.zeros(len(SX),bool); hm_=hems_[n]; hm_=hm_[hm_[:,1]<.3]
    for s_ in (1,-1):
        q_=hm_[hm_[:,0]*s_>0]; w_=SX[:,0]*s_>0; c=q_.mean(0); an_=lambda Q:np.arctan2(Q[:,0]-c[0],Q[:,2]-c[2]); h=an_(q_); k=np.argsort(h); o[w_]=SX[w_][:,1]>np.interp(an_(SX[w_]),h[k],q_[k,1],period=2*np.pi)+.012
    for s_ in (1,-1): # (a lace that lies mostly up the trouser leg goes as a whole)
        fl=SH["F"][(SH["part"][SH["F"][:,0]]==2)&(SX[SH["F"][:,0],0]*s_>0)]; lab=np.arange(len(o))
        for _ in range(60): mn=lab[fl].min(1); [np.minimum.at(lab,fl[:,k],mn) for k in range(3)]
        for l in np.unique(lab[np.unique(fl)]): w_=lab==l; o[w_]=o[w_].mean()>.25 if w_.sum()>3 else o[w_]
    hs_|=BIT[n]*o; print("shoes under",n,o.mean().round(3))
out["shoe_under"]=hs_
N=common.vnormals(BV,BF); cov=np.zeros(len(BV),int)
for n in G: cov|=BIT[n]*under_(BV,N,n,.028,lambda p:1.10<p[1]<1.30 and .09<abs(p[0])<.22)
hd=np.load("g/head.npz",allow_pickle=True); HF=hd["F"].astype(int); HX=hd["X"].astype(float); th_=BVHTree.FromPolygons(vec(HX),HF.tolist()); lowr=np.unique(ring(HF)); lowr=HX[lowr]; lowr=lowr[lowr[:,1]<1.36]
for i in np.where((RAW[:,1]>1.2)&(RAW[:,1]<1.40)&(np.abs(RAW[:,0])<.16))[0]:
    q_=th_.find_nearest(Vector(RAW[i]),.004)
    if q_[0] is not None and np.linalg.norm(lowr-RAW[i],axis=1).min()>.010: cov[i]=255
out["covered"]=np.c_[RAW,cov]; print("skin hidden by",{k:round(float((cov&v>0).mean()),2) for k,v in BIT.items()}); np.savez(a[0],**out)
