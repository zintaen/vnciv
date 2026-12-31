"""Wooden clogs with a heel and one wide strap (guốc), and her feet as they stand in them: python guoc.py g/guoc.npz PICTURE.jpg
Her foot bends at the ankle and the toe joint in the mesh itself (tilt), so any walk works with them; the figure stands SOLE higher. pack.mjs bends the skin's own feet with g/tilt.bin."""
import sys,numpy as np,common
m,b=common.body(); V=b["V"].astype(float); J={k:np.array(v,float) for k,v in m["J"].items()}; nm=[n for n,_ in m["bones"]]; ss=lambda x:np.clip(x,0,1)**2*(3-2*np.clip(x,0,1)); A,T=J["foot_L"],J["toes_L"]; fw=(T-A)*[1,0,1]; fw/=np.linalg.norm(fw); rt=np.array([fw[2],0,-fw[0]]); UPV=np.array([0,1.,0]); TH=np.radians(13.5); SOLE=.0385
def turn(p,o,a): # about the axis across the foot, toes down
    d=p-o; s,y,x=d@fw,d[:,1],d@rt; c,q=np.cos(a),np.sin(a); return o+np.outer(x,rt)+np.outer(s*c+y*q,fw)+np.outer(y*c-s*q,UPV)
def tilt(P):
    P=np.asarray(P,float); s=(P-A)@fw; w=1-ss((P[:,1]-.058)/.065); T1=turn(T[None],A,np.full(1,TH))[0]; a=turn(P,A,TH*w); t=TH*(1-ss((s-(T-A)@fw+.012)/.026)); c=turn(P-T+T1,T1,t); k=ss((s-(T-A)@fw+.030)/.022)[:,None]; return a*(1-k)+c*k
F=b["tri"]; k=(V[:,0]>.05)&(V[:,1]<.135); Q=tilt(V[k]); s,x,y=(Q-A)@fw,(Q-A)@rt,Q[:,1]; low=V[k][:,1]<.035; s0,s1=s[low].min(),s[low].max(); print("foot",round(s1-s0,3),"lowest in front",y[s>.1].min().round(4),"heel",y[s<0].min().round(4),"ground",-SOLE)
NU=56; U=(1-np.cos(np.linspace(0,np.pi,NU)))/2; Z0,Z1=s0-.004,s1+.007; zz=Z0+U*(Z1-Z0)
def ext(f,w=.012):
    o=np.array([f(np.where(low&(np.abs(s-q)<w))[0]) if (low&(np.abs(s-q)<w)).any() else np.nan for q in zz]); g=~np.isnan(o); o=np.interp(zz,zz[g],o[g])
    for _ in range(12): o[1:-1]=.25*o[:-2]+.5*o[1:-1]+.25*o[2:]
    return o
ou,inn,bot=ext(lambda i:np.percentile(x[i],97))+.003,ext(lambda i:np.percentile(x[i],3))-.003,ext(lambda i:np.percentile(y[i],4))
cx,hw=(ou+inn)/2,(ou-inn)/2; hw=np.maximum(hw,np.interp(U,[0,.2,.45,.72,1],[.029,.030,.028,.040,.036])); hw*=(1-(1-np.clip(U/.12,0,1))**2.3)**(1/2.3)*(1-(1-np.clip((1-U)/.22,0,1))**2.2)**(1/2.2); hw=np.maximum(hw,.0015)
top=np.minimum(bot,np.interp(U,[0,1],[1,1])); G=-SOLE; toe=.006*np.clip((U-.80)/.2,0,1)**2; arch=top-.017; dn=np.where(U<.27,G,np.where(U<.36,G+(arch-G)*ss((U-.27)/.09),np.where(U<.66,np.maximum(arch*(1-ss((U-.40)/.26))+G*ss((U-.40)/.26),G),G)))+toe; dn=np.minimum(dn,top-.010)
K=20; ph=np.linspace(0,2*np.pi,K+1); R=[]
for i in range(NU): # rounded rectangles, the heel narrower towards the ground
    c,q=np.cos(ph),np.sin(ph); X=np.sign(c)*np.abs(c)**.28*hw[i]; Y=np.sign(q)*np.abs(q)**.28; yy=(top[i]+dn[i])/2+Y*(top[i]-dn[i])/2+.0012*(1-(X/hw[i])**2)*(Y>0)*-1; nar=1-.16*np.clip((top[i]-yy)/.05,0,1)*(U[i]<.4); R.append(A*[1,0,1]+np.outer(cx[i]+X*nar,rt)+np.outer(np.full(K+1,zz[i]),fw)+np.outer(yy,UPV))
P=[np.concatenate(R)]; uv=[np.stack(np.meshgrid(U*.95+.02,ph/(2*np.pi)*.46+.02,indexing="ij"),-1).reshape(-1,2)]
def grid(a,b_,o): i,j=np.meshgrid(np.arange(a-1),np.arange(b_-1),indexing="ij"); q=o+i.ravel()*b_+j.ravel(); return np.r_[np.c_[q,q+1,q+b_],np.c_[q+1,q+b_+1,q+b_]]
Fs=[grid(NU,K+1,0)]; n=NU*(K+1)
# the strap: over the ball of the foot from edge to edge of the wood
ST=np.linspace(.595,.795,9); NA=29; an=np.linspace(-.02,np.pi+.02,NA); S_=[]
for u in ST:
    q=np.interp(u,U,zz); c0,h0,y0=np.interp(u,U,cx),np.interp(u,U,hw),np.interp(u,U,top); w=np.abs(s-q)<.010; a=np.arctan2(y[w]-y0,x[w]-c0); r=np.hypot(y[w]-y0,x[w]-c0); f=np.array([max([r[k_] for k_ in np.where(np.abs(a-t)<.16)[0]] or [0]) for t in an]); f=np.maximum(f,h0*np.interp(np.abs(np.cos(an)),[0,1],[.55,1.0])); f[0]=f[-1]=h0*1.005
    for _ in range(6): f[1:-1]=np.maximum(f[1:-1],.25*f[:-2]+.5*f[1:-1]+.25*f[2:])
    S_.append((c0,y0-.004,q,f))
fm=np.array([q[3] for q in S_]);
for _ in range(3): fm[1:-1]=np.maximum(fm[1:-1],.25*fm[:-2]+.5*fm[1:-1]+.25*fm[2:])
for o_,flip in ((.0034,1),(.0014,0)):
    W=np.array([A*[1,0,1]+np.outer(c0+np.cos(an)*(f+o_),rt)+np.outer(np.full(NA,q)+.006*np.sin(an)*(u-.695)/.1,fw)+np.outer(y0+np.sin(an)*(f+o_),UPV) for (c0,y0,q,_),f,u in zip(S_,fm,ST)]); g=grid(len(ST),NA,n); Fs.append(g[:,::-1] if flip else g); P.append(W.reshape(-1,3)); uv.append(np.stack(np.meshgrid(np.linspace(.55,.95,len(ST)),an/np.pi*.9+.05,indexing="ij"),-1)[...,::-1].reshape(-1,2)); n+=len(ST)*NA
a0=NU*(K+1); a1=a0+len(ST)*NA
for r_ in (0,len(ST)-1): j=np.arange(NA-1)+r_*NA; q=np.r_[np.c_[a0+j,a0+j+1,a1+j],np.c_[a0+j+1,a1+j+1,a1+j]]; Fs.append(q if r_==0 else q[:,::-1])
P=np.concatenate(P); uv=np.concatenate(uv); Fs=np.concatenate(Fs)
# outward: the wood by its own middle, the strap from the foot's middle
c=P[Fs].mean(1); fn=np.cross(P[Fs[:,1]]-P[Fs[:,0]],P[Fs[:,2]]-P[Fs[:,0]]); wd=Fs[:,0]<a0; mid=A*[1,0,1]+np.outer(np.interp((c-A)@fw,zz,cx),rt)+np.outer((c-A)@fw,fw)+np.outer(np.interp((c-A)@fw,zz,(top+dn)/2),UPV)
if (((c-mid)*fn).sum(1)[wd]).sum()<0: Fs[wd]=Fs[wd][:,::-1]
N=common.vnormals(P,Fs); to=ss(((P-A)@fw-(T-A)@fw+.012)/.026); to[:a0]=0 # (wood does not bend: it goes with the foot)
to[a0:]*=0; f_=lambda s_:nm.index("foot_"+s_); L=len(P); Z=lambda q:q*[-1,1,1]
np.savez(sys.argv[1],X0=np.r_[P,Z(P)],N=np.r_[N,Z(N)],F=np.r_[Fs,Fs[:,::-1]+L],uv=np.r_[uv,uv],ji=np.r_[np.tile([f_("L"),0,0,0],(L,1)),np.tile([f_("R"),0,0,0],(L,1))],jw=np.tile([255,0,0,0],(2*L,1))); print("clogs",2*L,2*len(Fs),P.min(0).round(3),P.max(0).round(3))
np.r_[V.astype("f4"),np.r_[tilt(V*[1,1,1])].astype("f4")].tofile("g/tilt.bin") # (left foot; pack.mjs mirrors)
import cv2; r=np.random.default_rng(3); H=512; yy,xx=np.mgrid[0:H,0:H]/H; g=cv2.GaussianBlur(r.normal(size=(H,H)).astype("f4"),(0,0),sigmaX=30,sigmaY=1.2); g/=g.std(); ring=np.sin((yy*46+.35*g+.5*np.sin(xx*5))*2*np.pi); wood=np.array([150,92,52])/255*(1+.10*ring[...,None]+.05*g[...,None]); s_=np.array([232,222,205])/255*(1+.0*g[...,None])*(1-.25*np.exp(-((np.minimum(np.abs(yy-.565),np.abs(yy-.935))-.0)/.006)**2))[...,None]; C=np.where(yy[...,None]<.5,wood,s_); cv2.imwrite(sys.argv[2],(np.clip(C,0,1)*255).astype("u1")[::-1,:,::-1],[cv2.IMWRITE_JPEG_QUALITY,85])
cv2.imwrite(sys.argv[2].replace(".jpg","-h.jpg"),np.clip(110+(yy<.5)*(6*ring+3*g),0,255).astype("u1")[::-1],[cv2.IMWRITE_JPEG_QUALITY,85])
