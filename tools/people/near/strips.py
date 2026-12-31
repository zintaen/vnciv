"""The strands every hair card draws from: 8 strips side by side (root above, tip below). red: each strand's own light and dark, green: its number (where it begins, the shine's shift), blue: how deep it lies, alpha: cover. strips.py OUT.png"""
import numpy as np, sys
from PIL import Image
r=np.random.default_rng(5); S=3; W,H=2048,512; w=W//8*S; h=H; v=np.linspace(0,1,h); xs=np.arange(w)+.5
KIND=[(950,.90,0),(950,.90,0),(560,.80,1),(480,.78,1),(260,.72,1),(130,.62,2),(46,.55,2),(2,.70,3)] # strands, where the first ends, kind
out=np.zeros((h,W*S,4),"f4")
for s,(n,e,k) in enumerate(KIND):
    a=np.zeros((h,w),"f4"); c=np.zeros((h,w,3),"f4"); nl=max(3,n//14); lx=r.uniform(.05,.95,nl); lb=r.normal(0,.05,nl)
    for j in range(n):
        l=r.integers(nl); x0=r.beta(1.12,1.12) if k==0 else r.beta(1.35,1.35) if k<3 else (j+.5)/n; x0=.02+.96*x0; pull=[.10,.22,.35,0][k]; to=x0*(1-pull)+lx[l]*pull
        x=(x0+(to-x0)*v**1.6+[.006,.010,.022,.05][k]*np.sin(v*r.uniform(2,8)+r.uniform(0,6.3))*(.2+v))*w
        end=e+(1.0-e)*r.random()**.8; th=r.uniform(.75,1.30)*(2.6 if k==3 else 1)*S/2*np.clip((end-v)/.16,0,1)**.8 # (each hair thins to nothing over its last sixth)
        lo=max(0,int(x.min()-4*S)); hi=min(w,int(x.max()+4*S)+1)
        if hi<=lo: continue
        dd=np.abs(xs[None,lo:hi]-x[:,None]); m=np.clip(th[:,None]-dd+.5,0,1)*(v<end)[:,None]; br=np.clip(.55+lb[l]+r.normal()*.15,.2,1)
        col=np.stack([np.full_like(dd,br),np.full_like(dd,r.random()),np.full_like(dd,.45+.55*j/n)],-1); c[:,lo:hi]=c[:,lo:hi]*(1-m[...,None])+col*m[...,None]; a[:,lo:hi]+=(1-a[:,lo:hi])*m
    ok=a>.02; mean=(c*a[...,None]).sum(1,keepdims=True)/np.maximum(a.sum(1)[:,None,None],1e-3); c=np.where(ok[...,None],c/np.maximum(a[...,None],.02),mean); out[:,s*w:(s+1)*w]=np.concatenate([c,a[...,None]],-1)
q=out.reshape(h,W,S,4); al=q[...,3].mean(2); col=(q[...,:3]*q[...,3:]).sum(2)/np.maximum(q[...,3:].sum(2),1e-3); col=np.where(al[...,None]>.004,col,q[...,:3].mean(2)); z=(np.dstack([col,al]).clip(0,1)*255).round().astype("u1"); Image.fromarray(z).save(sys.argv[1]); print(np.round(z[...,3].reshape(H,8,256).mean((0,2))/255,2))
z=z.astype(float); Image.fromarray((z[...,:3]*(z[...,3:]/255)+230*(1-z[...,3:]/255)).astype("u1")).save("g/strips.jpg",quality=92)
z=np.asarray(Image.open(sys.argv[1])).astype(int); Image.fromarray(np.minimum(np.round(z/8)*8.22,255).astype("u1")).save("../../../web/assets/game/people/near-strands.webp",lossless=True,quality=100,exact=True,method=6) # (32 steps a channel and no loss: lossy blocks showed as rows of dark spots along the hair)
