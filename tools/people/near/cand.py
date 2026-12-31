import numpy as np, gnm
L=np.array([[float(q) for q in l.split()] for l in open(gnm.G+"head_sparse_68.txt")]); ix=L[:,0::2].astype(int); w=L[:,1::2]
r=np.random.default_rng(24); z=r.normal(size=(600,64)).clip(-2,2)*0.85
idc=gnm.decode(z,0); idc[:,:170]=idc[:,:170].clip(-2.2,2.2); idc[:,170:173]*=0.5; 
V=gnm.verts(idc); T=(V[:,ix]*w[None,...,None]).sum(2)*1000
skin=gnm.M["vertex_groups"][list(gnm.M["vertex_group_names"]).index("skin")]>0.5
d=lambda a,b:np.linalg.norm(T[:,a]-T[:,b],axis=1)
zyg=(T[:,16,0]-T[:,0,0]).__abs__(); go=np.abs(T[:,12,0]-T[:,4,0]); fh=d(27,8); nose=d(31,35); nh=d(27,33); mouth=d(48,54); inter=d(39,42); eyeL=d(36,39); eyeo=(d(37,41)+d(38,40))/2; lips=d(51,57); low=d(33,8); chin=d(6,10)
m=np.c_[zyg,go,fh,nose,nh,mouth,inter,eyeL,eyeo,lips,low,chin]; n="zyg go fh nose nh mouth inter eyeL eyeo lips low chin".split()
print(dict(zip(n,m.mean(0).round(1)))); print(dict(zip(n,m.std(0).round(1)))); print("fh/zyg",(fh/zyg).mean().round(3),(fh/zyg).std().round(3),"nose idx",(nose/nh).mean().round(3))
A=idc[:,:170]; X=A-A.mean(0); Y=np.c_[m,(fh/zyg)*100]; Y0=Y.mean(0); K=X.T@(Y-Y0)/len(X); C=X.T@X/len(X)
sd=Y.std(0)
def push(a,want): # least change (in the faces' own spread) that brings the measures (sd) there
    ks=list(want); ix=[(n+["fi"]).index(k) for k in ks]; Kk=K[:,ix]/sd[ix]; Q=np.linalg.pinv(np.linalg.pinv(C,rcond=1e-3)@Kk) ; B=C@np.linalg.pinv(C,rcond=1e-3)@Kk; G=np.linalg.lstsq((np.linalg.pinv(C,rcond=1e-3)@Kk).T@B if False else (Kk.T@np.linalg.pinv(C,rcond=1e-3)@Kk),np.array([want[k] for k in ks]),rcond=None)[0]; return a+Kk@G
if __name__=="__main__":
    out=[]
    for j in (510,573,107,45,175,407,437,249):
        a=idc[j].copy(); a[:170]=push(a[:170],dict(go=-1.1,zyg=-0.5,eyeo=0.5,lips=0.4,nose=-0.2)); out.append(a)
    # and mixtures of three of them, faces of nobody
    out=np.array(out); mix=[out[[i,(i+3)%8,(i+5)%8]].mean(0)*1.25-out.mean(0)*0.25 for i in range(8)]; out=np.r_[out,mix]
    np.savez("g/cand2.npz",V=gnm.verts(out),id=out,F=gnm.M["triangles"],skin=skin)
