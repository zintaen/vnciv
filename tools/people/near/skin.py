"""The skin's picture: five pictures of the head (drawn over renders of this very head by FLUX.2 klein 4B, Apache 2.0: nobody's photograph) laid on its own unwrapped skin, light taken out."""
import sys, numpy as np, cv2, os
from scipy.interpolate import RBFInterpolator
from lm import marks
d=np.load("g/head.npz",allow_pickle=True); cam=np.load("g/cams.npz"); X,N,F,uv=d["X"],d["N"],d["F"],d["uv"]; ih=np.load("g/inhair.npy"); S=2048; c0=cam["c"]; R=float(cam["R"]); half=float(cam["half"])
def raster(P,F2,attrs,w,h,z=None):
    """P: per triangle 3x2 pixels; attrs: per triangle 3xk → images; nearest z wins"""
    k=attrs.shape[2]; out=np.zeros((h,w,k),"f4"); zb=np.full((h,w),1e9,"f4"); lo=np.floor(P.min(1)).astype(int); hi=np.ceil(P.max(1)).astype(int)
    for t in range(len(P)):
        x0,y0=max(lo[t,0],0),max(lo[t,1],0); x1,y1=min(hi[t,0]+1,w),min(hi[t,1]+1,h)
        if x1<=x0 or y1<=y0: continue
        a,b,c=P[t]; de=(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
        if abs(de)<1e-9: continue
        gx,gy=np.meshgrid(np.arange(x0,x1)+.5,np.arange(y0,y1)+.5); u=((gx-a[0])*(c[1]-a[1])-(gy-a[1])*(c[0]-a[0]))/de; v=((b[0]-a[0])*(gy-a[1])-(b[1]-a[1])*(gx-a[0]))/de; e=1e-3 if z is not None else 0.02; m=(u>=-e)&(v>=-e)&(u+v<=1+e)
        if not m.any(): continue
        bary=np.stack([1-u-v,u,v],-1); 
        if z is not None: zz=bary@z[t]; m&=zz<zb[y0:y1,x0:x1]; zb[y0:y1,x0:x1][m]=zz[m]
        out[y0:y1,x0:x1][m]=(bary@attrs[t])[m]
        if z is None: zb[y0:y1,x0:x1][m]=0
    return out,zb
if not os.path.exists("g/uvpos.npy") or "--geo" in sys.argv:
    A=np.concatenate([X[F],N[F],ih[F][...,None],d["ao"][F][...,None]],-1); im,zb=raster(np.stack([uv[...,0]*S,(1-uv[...,1])*S],-1),F,A,S,S); np.save("g/uvpos.npy",np.concatenate([im,(zb<1)[...,None]],-1).astype("f4"))
G=np.load("g/uvpos.npy"); pos,nor,hair,ao,ok=G[...,:3],G[...,3:6],G[...,6],G[...,7],G[...,8]>0
nor=nor/np.maximum(np.linalg.norm(nor,axis=-1,keepdims=True),1e-6)
VIEWS=dict(f=0,l=42,r=-42,pl=88,pr=-88); f=1/(half/R) # (focal in half pictures)
def project(p,a):
    a=np.radians(a); e=c0+R*np.array([np.sin(a),0,np.cos(a)]); fw=-np.array([np.sin(a),0,np.cos(a)]); rt=np.array([np.cos(a),0,-np.sin(a)]); q=p-e; z=q@fw; return np.stack([(q@rt)/z*f*512+512,512-(q[...,1])/z*f*512],-1),z
lin=lambda x:np.where(x<=.04045,x/12.92,((x+.055)/1.055)**2.4); enc=lambda x:np.where(x<=.0031308,x*12.92,1.055*np.maximum(x,0)**(1/2.4)-.055)
stack=[]; L=d["land"]
for n,a in VIEWS.items():
    img=cv2.imread(f"g/p_{'f1' if n=='f' else n}.png")[:,:,::-1].astype("f4")/255; m0=marks(f"g/c_{n}.png"); m1=marks(f"g/p_{'f1' if n=='f' else n}.png")
    pr,z=project(X,a); im,zb=raster(pr[F],F,np.ones((len(F),3,1)),1024,1024,z[F])
    if m0 is not None and m1 is not None and abs(a)<60:
        edge=np.array([[0,0],[512,0],[1023,0],[0,512],[1023,512],[0,1023],[512,1023],[1023,1023]],float); src=np.r_[m0,edge]; dst=np.r_[m1,edge+np.median(m1-m0,0)]; _,k=np.unique(src.round(1),axis=0,return_index=True); r_=RBFInterpolator(src[k],dst[k]-src[k],kernel="thin_plate_spline",smoothing=20); gy,gx=np.mgrid[0:1024:16,0:1024:16]; fl=r_(np.c_[gx.ravel(),gy.ravel()].astype(float)).reshape(64,64,2).astype("f4"); fl=cv2.resize(fl,(1024,1024),interpolation=cv2.INTER_CUBIC); print(n,"moved px",np.abs(m1-m0).mean().round(1))
    else: fl=np.zeros((1024,1024,2),"f4"); print(n,"no marks")
    p,zz=project(pos,a); p=p.astype("f4"); fx=cv2.remap(fl,p[...,0],p[...,1],cv2.INTER_LINEAR); c=cv2.remap(img,p[...,0]+fx[...,0],p[...,1]+fx[...,1],cv2.INTER_CUBIC); zs=cv2.remap(zb,p[...,0],p[...,1],cv2.INTER_NEAREST); see=(zs>zz-0.004)&ok
    an=np.radians(a); e=c0+R*np.array([np.sin(an),0,np.cos(an)]); vd=e-pos; vd/=np.linalg.norm(vd,axis=-1,keepdims=True); co=(vd*nor).sum(-1)
    w=np.clip((co-0.15)/0.75,0,1)**2*see; w=cv2.erode(w.astype("f4"),np.ones((9,9)));
    lum=cv2.GaussianBlur(c@np.array([.3,.6,.1],"f4"),(0,0),2.0); skinny=(hair<-3); eyes=(np.abs(np.abs(pos[...,0])-0.032)<0.024)&(pos[...,1]>L[27,1]-0.012)&(pos[...,1]<L[27,1]+0.026)&(pos[...,2]>0.07); nost=(np.abs(pos[...,0])<0.02)&(pos[...,1]<L[33,1]+0.012)&(pos[...,1]>L[33,1]-0.008); lipz=(np.abs(pos[...,0])<0.035)&(np.abs(pos[...,1]-L[62,1])<0.02)&(pos[...,2]>0.08)
    dark=(lum<0.42)&skinny&~eyes&~nost&~lipz; bg=(c.max(-1)-c.min(-1)<0.06)&(lum>0.6); bad=cv2.dilate((dark|bg).astype("u1"),np.ones((11,11))); w=w*(1-cv2.GaussianBlur(bad.astype("f4"),(0,0),4)); 
    stack.append([n,lin(np.clip(c,0,1)),w,co]); cv2.imwrite(f"g/u_{n}.jpg",(np.clip(c*(w>0)[...,None],0,1)*255)[:,:,::-1])
# colours of the side pictures to the front one's
base=stack[0]; low=lambda I,w,s:(cv2.GaussianBlur(I*w[...,None],(0,0),s)/np.maximum(cv2.GaussianBlur(w,(0,0),s),1e-4)[...,None])
for q in stack[1:]:
    o=(base[2]>.05)&(q[2]>.05)&(hair<-6)
    if o.sum()<500: o=(stack[1 if q[0]=='pl' else 2][2]>.05)&(q[2]>.05)&(hair<-6); ref=stack[1 if q[0]=='pl' else 2][1]
    else: ref=base[1]
    g=np.median(ref[o],0)/np.median(q[1][o],0); q[1]=q[1]*g; print(q[0],"gain",g.round(2),o.sum())
def isfeat():
    p=pos; e=[(-0.033,L[27,1]+0.004,0.027,0.026),(0.033,L[27,1]+0.004,0.027,0.026),(0,L[62,1],0.034,0.017),(0,L[33,1],0.017,0.008)]; m=np.zeros(ok.shape,bool)
    for x,y,a,b in e: m|=(((p[...,0]-x)/a)**2+((p[...,1]-y)/b)**2<1)&(p[...,2]>0.06)
    return m
ft=isfeat(); ref=np.median(base[1][(base[2]>.3)&(hair<-10)&~ft],0)
for q in stack: # every picture loses its own light before they meet
    w=q[2]*(hair<-3)*~ft; l1=low(q[1].astype("f4"),w.astype("f4"),45); h1=cv2.GaussianBlur(w.astype("f4"),(0,0),45); t=np.clip(h1*8,0,1)[...,None]; g=np.median(q[1][w>.05],0); l1=l1*t+g*(1-t); q[1]=q[1]/np.maximum(l1,.02)*ref
    # and its middling shadows (jaw, cheek), away from what belongs to a face
    w2=w; l2=low(q[1].astype("f4"),w2.astype("f4"),14); h2=cv2.GaussianBlur(w2.astype("f4"),(0,0),14); t2=(np.clip(h2*8,0,1)*.65*(1-cv2.GaussianBlur((np.abs(pos[...,0])<.05).astype("f4")*(pos[...,1]>L[8,1]+.004)*(pos[...,2]>.05),(0,0),12)*.8))[...,None]; q[1]=q[1]*(1+t2*(ref/np.maximum(l2,.02)-1))
W0=np.stack([q[2]*(6 if q[0]=="f" else 1) for q in stack]); W0[0]*=np.where(np.abs(pos[...,0])<0.058,8,1); 
sharp=W0**6/np.maximum((W0**6).sum(0),1e-20); sharp=np.stack([cv2.GaussianBlur(x.astype("f4"),(0,0),5) for x in sharp])*(W0>0); sharp/=np.maximum(sharp.sum(0),1e-9); have=(W0.sum(0)>1e-4)&~cv2.dilate(((W0.sum(0)<=1e-4)&(np.abs(np.abs(pos[...,0])-.033)<.024)&(pos[...,2]>.06)).astype('u1'),np.ones((13,13))).astype(bool)
C=(np.stack([q[1] for q in stack])*sharp[...,None]).sum(0)
# even light: the wide change of brightness goes, colour and everything small stays
feature=(hair>-4)|~have|~ok
m=((~feature)&(~ft)).astype("f4"); Y=C@np.array([.2126,.7152,.0722]); s=30
lowC=C.astype("f4").copy(); lw=np.zeros_like(lowC); ww=np.zeros(ok.shape,"f4")
for s_ in (24,60,160,500): # wide holes are filled from further off
    b=low(C.astype("f4"),m,s_); q=cv2.GaussianBlur(m,(0,0),s_); t=np.clip(q*4,0,1)*(1-ww); lw+=b*t[...,None]; ww+=t
lw/=np.maximum(ww,1e-5)[...,None]; tone=np.median(C[m>0],0); print("tone",(enc(tone)*255).round()); target=lin(np.array([0xc8,0x9f,0x84])/255.)
lY=lw@np.array([.2126,.7152,.0722]); ch=lw/np.maximum(lY[...,None],1e-4); ch=.5*ch+.5*tone/(tone@np.array([.2126,.7152,.0722])); flat=ch*(tone@np.array([.2126,.7152,.0722])); keep=0.12; gain=(lw*keep+flat*(1-keep))/np.maximum(lw,1e-4); A=C*gain; A=A*(target/tone)
# shine that is left: brighter and paler than the skin round it
Yl=A@np.array([.2126,.7152,.0722]); ex=np.clip(Yl/np.maximum(low(A.astype("f4"),np.maximum(m,1e-3),12)@np.array([.2126,.7152,.0722]),1e-4)-1.03,0,1); A=A/(1+ex*0.8*(~ft))[...,None]
lowA=(lw*gain)*(target/tone)
# single dark spots and the stubble of the pictures' short hair go: she is nobody, and her own hair stands there
sm=cv2.GaussianBlur(Yl.astype("f4"),(0,0),2.2); md=low(A.astype("f4"),np.maximum(m,1e-3),14)@np.array([.2126,.7152,.0722]); brow=(np.abs(np.abs(pos[...,0])-0.034)<0.0205)&(pos[...,1]>L[27,1]+0.004)&(pos[...,1]<L[27,1]+0.036)&(pos[...,2]>0.05)
spot=((sm<md*.9)&~cv2.dilate((ft|brow).astype("u1"),np.ones((25,25))).astype(bool)&ok).astype("u1"); back=(pos[...,2]<0.045)
spot=cv2.GaussianBlur(cv2.dilate(spot,np.ones((9,9))).astype("f4"),(0,0),3); stub=np.clip((hair+np.where(np.abs(pos[...,0])>0.045,24,9))/6,0,1)*~brow; ear=(np.abs(pos[...,0])>0.064)&(pos[...,1]<L[27,1]+0.02)&(pos[...,1]>L[33,1]-0.02); side=cv2.GaussianBlur((((np.abs(pos[...,0])>.043)&(pos[...,1]>L[27,1]+.010)&(pos[...,2]>.02)|((pos[...,2]<.028)&(pos[...,1]<L[27,1]-.055)|(np.abs(pos[...,0])>.040)&(pos[...,1]<L[33,1]+.004)&(np.abs(pos[...,0])<.066))|(ok&(sm<md*.6)&(np.abs(pos[...,0])>.055)))&~cv2.dilate(brow.astype('u1'),np.ones((5,5))).astype(bool)).astype('f4'),(0,0),4); go=np.clip(side+np.maximum(spot*(~ear),stub*(~ear)+stub*ear*(sm<md*.8)),0,1)[...,None]
ym=target@np.array([.2126,.7152,.0722]); yy_=A@np.array([.2126,.7152,.0722]); ov=np.clip((yy_/ym-.99)/.07,0,1)[...,None]; A=A*(1-ov)+ov*(target*.35+A*np.minimum(1,ym/np.maximum(yy_,1e-4))[...,None]*.65)*1.02
fine=(A/np.maximum(low(A.astype("f4"),np.maximum(m,1e-3),5),1e-3)); A=A*(1-go)+lowA*go
fillc=lowA.copy(); X0=np.abs(pos[...,0]); inm=(X0<.035)&(np.abs(pos[...,1]-L[62,1])<.02); inn=(X0<.02)&(np.abs(pos[...,1]-L[33,1])<.014); ine=(np.abs(X0-.033)<.024)&(np.abs(pos[...,1]-L[27,1])<.026)
fillc[inm]=lin(np.array([.62,.36,.33])); fillc[inn]=lin(np.array([.42,.23,.18])); fillc[ine]=lin(np.array([.76,.56,.47]))
he=cv2.erode((have&ok).astype('u1'),np.ones((9,9))).astype('f4'); hv=cv2.GaussianBlur(he,(0,0),4)[...,None]*have[...,None]; A=np.where(have[...,None],A,0)*hv+fillc*(1-hv)
g=np.random.default_rng(1); grain=cv2.GaussianBlur(g.normal(size=(S,S)).astype('f4'),(0,0),.9); grain/=grain.std(); root=np.clip((hair-3+grain*3.0)/9,0,1)[...,None]; nz=cv2.GaussianBlur(g.normal(size=(S,S)).astype("f4"),(0,0),1.2)[...,None]*2; A=A*(1-root)+np.array([.030,.021,.016])*(1+.25*nz)*root
A[~ok]=0; o=ok.astype("f4")
for _ in range(24): # colour runs over the edges of the pieces
    b=cv2.blur(A.astype("f4")*o[...,None],(3,3)); q=cv2.blur(o,(3,3)); n_=(o==0)&(q>0); A[n_]=(b/np.maximum(q,1e-6)[...,None])[n_]; o[n_]=1
A[o==0]=target; out=(enc(np.clip(A,0,1))*255).round().astype("u1"); cv2.imwrite(sys.argv[1],out[:,:,::-1],[cv2.IMWRITE_JPEG_QUALITY,93]); print("have",have[ok].mean())
