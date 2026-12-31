"""The head of a near person out of GNM Head's space of faces (Google, Apache 2.0), set on a body of ours: blender -b -P head.py -- ID.npy OUT.npz
Vertices, the four moving shapes (lids shut, their way round the eyeball, a smile, raised brows), bones' weights, thickness (ears let light through) and how much sky a point sees."""
import sys, os, json, numpy as np
sys.path.insert(0,os.getcwd()); import common, gnm
from mathutils.bvhtree import BVHTree
from mathutils import Vector
a=sys.argv[sys.argv.index("--")+1:]; idc=np.load(a[0]).astype(float); M=gnm.M; names=list(M["vertex_group_names"]); grp=lambda n:M["vertex_groups"][names.index(n)]
m,b=common.body(); BV=b["V"].astype(float); BF=b["tri"]; J=m["J"]; H=m["H"]
V=gnm.verts(idc).astype(float); F=M["triangles"].astype(int); skin=grp("skin")>0.5; ext=grp("skin_exterior")>0.5; sock=grp("mouth_sock")>0.5
EB=M["expression_basis"]; E=lambda c:np.tensordot(c,EB,1)
D=np.load(gnm.G+"expression_decoder_model.npz")
def mood(label,n=64):
    r=np.random.default_rng(3); x=np.concatenate([r.normal(size=(n,int(D["latent_dim"])))*0.6,np.eye(int(D["condition_dim"]))[[label]*n]],1)
    for i,f in enumerate(D["activations"]): x=x@D[f"kernel_{i}"]+D[f"bias_{i}"]; x=np.maximum(x,0) if f=="relu" else x
    return x.mean(0)
def even(d): # the same on both sides
    mi=M["mirror_indices"]; return (d+d[mi]*[-1,1,1])/2
LM=np.array([[float(q) for q in l.split()] for l in open(gnm.G+"head_sparse_68.txt")]); land=lambda X:(X[LM[:,0::2].astype(int)]*LM[:,1::2][...,None]).sum(1)
# --- a rested face: hardly a smile, lids a little more open than the scans' (they looked into lamps)
smile=mood(5); surprise=mood(0); up=np.zeros(383); up[:200]=surprise[:200]; happy=smile.copy(); happy[:200]*=0.35; happy[350:]=0; happy[200:350]*=0.55
dS=even(E(happy)); 
T=M["template_vertex_positions"]
# --- the lids' rims: where the outer skin turns into the socket
adj={}; 
for t in F[skin[F].all(1)]:
    for i in range(3): adj.setdefault(t[i],set()).update(t)
soc=grp("eye_sockets")>0.5
def rim(side):
    s=[v for v in range(len(V)) if ext[v] and not soc[v] and any(soc[u] for u in adj.get(v,())) and T[v,0]*side>0]; c=T[s].mean(0); an=np.arctan2(T[s][:,1]-c[1],T[s][:,0]-c[0]); return np.array(s)[np.argsort(an)]
rims=[rim(1),rim(-1)]; 
land0=land(T)
def split(r,side):
    x=T[r][:,0]*side; i,o=r[np.argmin(x)],r[np.argmax(x)]; line=lambda v:T[i,1]+(T[o,1]-T[i,1])*(T[v,0]-T[i,0])/(T[o,0]-T[i,0]); u=[v for v in r if T[v,1]>=line(v) or v in(i,o)]; l=[v for v in r if T[v,1]<line(v) or v in(i,o)]; k=lambda v:T[v,0]*side; return sorted(u,key=k),sorted(l,key=k)
lids=[split(r,s) for r,s in zip(rims,(1,-1))]
print("rims",[len(r) for r in rims],[(len(u),len(l)) for u,l in lids])
dB=np.zeros_like(V); 
for e,(side,(u,l)) in enumerate(zip((1,-1),lids)):
    B=EB[e*100:e*100+100]; U,L=V[u],V[l]; xs=U[:,0]*side; lo=np.stack([np.interp(xs,L[:,0]*side,L[:,k]) for k in range(3)],1); want=np.zeros((len(u),3)); want[:,1]=lo[:,1]-U[:,1]+0.0003; want[:,2]=(lo[:,2]-U[:,2])*0.8
    ce=V[u+l].mean(0); far=np.linalg.norm((V-ce)*[0.8,1,0.6],axis=1); quiet=np.where(skin&(far>0.017)&(far<0.09))[0][::3]; # (a blink moves the lids; brow and cheek stay)
    A=np.r_[B[:,u].reshape(100,-1).T,0.6*B[:,l].reshape(100,-1).T,0.35*B[:,quiet].reshape(100,-1).T]; y=np.r_[want.ravel(),np.zeros(3*len(l)+3*len(quiet))]; c=np.linalg.solve(A.T@A+3e-6*np.eye(100)*np.trace(A.T@A),A.T@y); print("lid err mm",np.abs((B[:,u].reshape(100,-1).T@c)-want.ravel()).max()*1000,"c",np.abs(c).max()); dB+=np.tensordot(c,B,1)
dU=even(E(up))*0.8; fore=np.clip((T[:,1]-0.318)/0.012,0,1)[:,None]; dU*=fore
REST=0.12*dS-0.10*dB; V=V+REST; dB*=1.06
# --- size and place on the body
L=land(V)
for c_,s_ in ((L[48],-1),(L[54],1)): s_=np.sign(c_[0]-L[8,0]); g_=np.exp(-((V-c_)**2).sum(1)/(2*(.0075*np.ptp(V[skin][:,1])/.30)**2)); V=V+g_[:,None]*np.array([s_*.0006,.0019,-.0004])*np.ptp(V[skin][:,1])/.30 # (a mouth at ease: its corners a little up, not down)
L=land(V); hgt=V[skin][:,1].max()-L[8,1]; k=float(a[2]) if len(a)>2 else 0.1345*H/hgt; print("head",hgt*1000,"scale",k)
t=np.array([0,1.325+0.012-0.16*k,J["head"][2]-0.013]) 
X=V*k+t; dB,dS,dU=dB*k,dS*k,dU*k; eyec=(M["template_joint_positions"]+np.tensordot(idc,M["joint_identity_basis"],1))[2:]*k+t
body=BVHTree.FromPolygons([Vector(v) for v in BV],BF.tolist()); BN=common.vnormals(BV,BF)
y=(X[:,1]-t[1])/k; near=np.zeros_like(X); nn=np.zeros((len(X),3)); fi=np.zeros(len(X),int); wb=np.zeros((len(X),3))
for i in np.where(skin)[0]:
    p,n,f,d=body.find_nearest(Vector(X[i])); near[i]=p; fi[i]=f; A,Bq,C=BV[BF[f]]; v0,v1,v2=Bq-A,C-A,np.array(p)-A; d00,d01,d11,d20,d21=v0@v0,v0@v1,v1@v1,v2@v0,v2@v1; q=d00*d11-d01*d01; v=(d11*d20-d01*d21)/q; w=(d00*d21-d01*d20)/q; wb[i]=1-v-w,v,w; nn[i]=(BN[BF[f]]*wb[i][:,None]).sum(0)
# from the middle of the neck down it lies on the body
ss=lambda x:np.clip(x,0,1)**2*(3-2*np.clip(x,0,1)); front=np.clip((X[:,2]-J["neck"][2])/0.05,0,1); down=ss((0.182+0.004*front-y)/0.034)*skin*(sock==0)
S=F[skin[F].all(1)]; src=np.r_[S[:,0],S[:,1],S[:,2],S[:,1],S[:,2],S[:,0]]; dst=np.r_[S[:,1],S[:,2],S[:,0],S[:,0],S[:,1],S[:,2]]; deg=np.bincount(src,minlength=len(X)).clip(1)[:,None]
def smooth(Q,n,w=None):
    for _ in range(n):
        Z=np.zeros_like(Q); np.add.at(Z,src,Q[dst]); Z/=deg; Q=Z if w is None else Q+(Z-Q)*w[:,None]
    return Q
off=(near+nn*0.0004-X)*down[:,None]; off=smooth(off,6,skin*(down>0)*(down<1)*1.0); X=X+off
# --- bones: the body's at the same place, evened out
nb=len(m["bones"]); hb=[i for i,(n,_) in enumerate(m["bones"]) if n=="head"][0]; WW=np.zeros((len(X),nb)); 
for i in range(3):
    for j in range(4): np.add.at(WW,(np.arange(len(X)),b["ji"][BF[fi][:,i],j]),wb[:,i]*b["jw"][BF[fi][:,i],j]/255.)
top=ss((y-0.150)/0.045); WW=WW*(1-top)[:,None]; WW[:,hb]+=top; WW=smooth(WW,12); own=down>0.98
WW[~skin]=0; WW[~skin,hb]=1; o=np.argsort(-WW,1)[:,:4]; w4=np.take_along_axis(WW,o,1); w4/=w4.sum(1,keepdims=True); jw=np.round(w4*255).astype(int); jw[:,0]+=255-jw.sum(1)
# --- the body's corrective shapes where it lies on it
fx=np.zeros((len(X),12)); fj=np.full(len(X),8); fb=np.full(len(X),hb); best=BF[fi][np.arange(len(X)),wb.argmax(1)]; low=(y<0.172)&skin; fx[low]=b["fix"].reshape(-1,12)[best[low]]*down[low][:,None]; fj[low]=b["fixj"][best[low]]; fb[low]=b["fixb"][best[low]]
unit=(H/1.6)*2e-5; half=np.zeros_like(X)
for c in eyec: # a lid on its way down stays off the eyeball
    r=np.linalg.norm(X[grp("scleras")>0.5]-c,axis=1); r=np.median(r[r<0.02]); mid=X+dB/2; d=np.linalg.norm(mid-c,axis=1); s=(np.abs(dB).max(1)>1e-5)&ext&~soc&(d<r+0.0006)&(mid[:,2]>c[2]); half[s]+=((mid-c)/d[:,None]*(r+0.0006-d)[:,None])[s]; print("eye",c,"r mm",r*1000,s.sum())
for h,d in enumerate((dB,half,dS,dU)): fx[~low,h*3:h*3+3]=d[~low]/unit
# --- light: how much of the sky a point sees, and how thick the flesh behind it is (mm)
keep=skin&~sock; f=F[keep[F].all(1)]; N=common.vnormals(X,F[skin[F].all(1)]); tree=BVHTree.FromPolygons([Vector(v) for v in np.r_[X,BV]],np.r_[F[(skin|(grp("eye_interiors")>0.5))[F].all(1)],BF[(b["headw"][BF]<20).all(1)]+len(X)].tolist()); r=np.random.default_rng(1); q=r.normal(size=(56,3)); q/=np.linalg.norm(q,axis=1)[:,None]; ao=np.ones(len(X)); th=np.full(len(X),40.)
for i in np.where(keep)[0]:
    s=0; w=0; p=Vector(X[i]+N[i]*0.0002)
    for d in q:
        c=d@N[i]; dd=d if c>0 else -d; c=abs(c); w+=c; hit=tree.ray_cast(p,Vector(dd),0.12); s+=c*(0 if hit[0] is None else max(0,1-hit[3]/0.12))
    ao[i]=1-s/w; e=[]
    for d in q[:12]:
        dd=-N[i]+0.5*d; h=tree.ray_cast(Vector(X[i]-N[i]*0.0003),Vector(dd),0.04); e.append(40 if h[0] is None else h[3]*1000)
    th[i]=np.median(e)
ao=smooth(ao[:,None],1)[:,0]; th=smooth(th[:,None],2)[:,0]
np.savez(a[1],X=X,N=N,F=f,ji=o,jw=jw,fix=np.clip(np.round(fx),-32767,32767).astype("i2"),fj=fj,fb=fb,ao=ao,th=th,uv=M["triangle_uvs"][keep[F].all(1)],down=down,eye=eyec,k=k,lids=np.array([np.array(u) for u in lids[0]]+[np.array(u) for u in lids[1]],dtype=object),FE=F[(grp("eye_exteriors")>0.5)[F].all(1)],FI=F[(grp("eye_interiors")>0.5)[F].all(1)],land=land(X),iris=grp("irises")>0.5,y=y,t=t)
print("ok",X[keep].min(0),X[keep].max(0),"tris",len(f))
