"""look.py OUT.jpg NAME.npz..: the sewn cloth as it fell, front, side and back, plainly shaded (no browser)"""
import sys,numpy as np; from PIL import Image
im=[]
for ang in (0,90,180):
    W,H=420,860; z=np.full((H,W),-9.); C=np.full((H,W,3),235,"u1"); a=np.radians(ang); R=np.array([[np.cos(a),0,-np.sin(a)],[0,1,0],[np.sin(a),0,np.cos(a)]])
    for q,p in enumerate(sys.argv[2:]):
        d=np.load(p); X=d["X"]@R.T; F=d["F"]; f=X[F]; n=np.cross(f[:,1]-f[:,0],f[:,2]-f[:,0]); n/=np.linalg.norm(n,axis=1)[:,None]+1e-12; s=np.abs(n@np.array([.4,.5,.77])); col=np.array([[200,200,205],[225,190,170],[170,200,220]][q%3])
        w=np.random.default_rng(0).dirichlet([1,1,1],14)
        for b in w: P=(f*b[None,:,None]).sum(1); x=(P[:,0]*520+W/2).astype(int); y=(H-20-P[:,1]*560).astype(int); k=(x>=0)&(x<W)&(y>=0)&(y<H); o=np.argsort(P[:,2]); o=o[k[o]]; o=o[P[o,2]>z[y[o],x[o]]]; z[y[o],x[o]]=P[o,2]; C[y[o],x[o]]=(col*(.35+.65*s[o])[:,None]).astype("u1")
    im.append(C)
Image.fromarray(np.concatenate(im,1)).save(sys.argv[1],quality=90)
