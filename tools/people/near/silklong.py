"""The silk trousers down to the shoe: python silklong.py IN.npz OUT.npz. Under an ao dai they end a finger above the ground with heeled clogs on (guoc.py: she stands 38 mm higher); in front the cloth breaks over the foot instead of going through it."""
import sys,numpy as np,common
d=dict(np.load(sys.argv[1],allow_pickle=True)); X=d["X0"].astype(float).copy(); R=d["R"].astype(float).copy(); HEM,TOP=-.024,.62; lo=X[:,1].min(); ss=lambda x:np.clip(x,0,1)**2*(3-2*np.clip(x,0,1)); m,b=common.body(); V=b["V"].astype(float); t=np.fromfile("g/tilt.bin","<f4").reshape(2,-1,3)[1].astype(float); S=np.load("g/shoe.npz"); C=np.load("g/guoc.npz"); k=(V[:,0]>.05)&(V[:,1]<.13)
down=lambda y,a,o,z:np.where(y<TOP,z+(np.minimum(y,TOP)-a)*(TOP-z)/(TOP-a),y)
X[:,1]=down(X[:,1],lo,0,HEM); R[:,1]=down(R[:,1],R[:,1].min(),0,R[:,1].min()+HEM-lo)
F0=np.r_[V[k],t[k],S["X0"][(S["X0"][:,0]>0)&(S["part"]<2)],C["X0"][C["X0"][:,0]>0]]; g=np.arange(0,.32,.005),np.arange(-.12,.28,.005); H=np.full((64,80),-1.)
for x,y,z in F0:
    i,j=int(x/.005),int((z+.12)/.005)
    for a in range(-2,3):
        for c in range(-2,3):
            if 0<=i+a<64 and 0<=j+c<80: H[i+a,j+c]=max(H[i+a,j+c],y)
H[H<-.5]=-.06
for _ in range(3): Q=np.pad(H,1,mode="edge"); H=np.maximum(H,(Q[:-2,1:-1]+Q[2:,1:-1]+Q[1:-1,:-2]+Q[1:-1,2:])/4)
i=np.clip(np.abs(X[:,0])/.005,0,62.99); j=np.clip((X[:,2]+.12)/.005,0,78.99); a,c=i.astype(int),j.astype(int); u,w=i%1,j%1; h=(H[a,c]*(1-u)+H[a+1,c]*u)*(1-w)+(H[a,c+1]*(1-u)+H[a+1,c+1]*u)*w; leg=X[:,1]<.30; q=h+.004+ (X[:,1]-HEM)*.35; y=np.where(leg&(h>-.05),np.maximum(X[:,1],q),X[:,1]); lift=y-X[:,1]
F=d["F"]; e=np.r_[F[:,:2],F[:,1:]]; n=np.bincount(e.ravel(),minlength=len(X))[:,None].clip(1); g_=d["group"]; L=lift[:,None]
for _ in range(10): Z=np.zeros_like(L); np.add.at(Z,e[:,0],L[e[:,1]]); np.add.at(Z,e[:,1],L[e[:,0]]); L=np.maximum(lift[:,None],L*.5+Z/n*.5); L=(np.bincount(g_,L[:,0],minlength=len(X))/np.bincount(g_,minlength=len(X)).clip(1))[g_][:,None]
X[:,1]+=L[:,0]; print("hem",X[:,1].min().round(3),"broken over the foot mm",(L.max()*1000).round(1)); assert X[:,1].min()<-.015; d["X0"],d["R"]=X,R; np.savez(sys.argv[2],**d)
