"""Long straight hair with a parting, as cards. Every hair of a side lies on one smooth sheet: way w (from the temple along the hairline to the parting's front, along the parting, round the crown) by t (root to tip). A card is a strip of that sheet at its own height, so neighbours never cross and the shine runs through. blender -b -P hair.py -- OUT.npz"""
import bpy, sys,os; sys.path.insert(0,os.getcwd()); import numpy as np, common
from mathutils.bvhtree import BVHTree
from mathutils import Vector
out=sys.argv[sys.argv.index("--")+1]; rg=np.random.default_rng(24); ss=lambda x:np.clip(x,0,1)**2*(3-2*np.clip(x,0,1)); unit_=lambda v:v/np.maximum(np.linalg.norm(v,axis=-1,keepdims=True),1e-9)
m,b=common.body(); d=np.load("g/head.npz",allow_pickle=True); X=d["X"]; F=d["F"]; N=d["N"]; ih=np.load("g/inhair.npy"); az_=np.degrees(np.arctan2(X[:,0],X[:,2]-.032)); wob=.8*np.sin(np.abs(az_)*.13+.6)+.6*np.sin(az_*.27+2.); ih=ih+np.interp(np.abs(az_),[0,30,55,72,84],[11,11.5,13,10,5])+(wob*1.7+1.1*np.sin(az_*.61+1.)+.7*np.sin(az_*1.13))*np.clip((X[:,2]-.02)/.03,0,1); np.save("g/inhair2.npy",ih) # (the line lies 55 mm over the brows' root, a little uneven)
H=m["H"]; hw=b["headw"]; BF=b["tri"]; BF=BF[(hw[BF]<60).all(1)&(np.abs(b['V'][BF][:,:,0])<0.150).all(1)]; bodyV=b["V"].astype(float); bodyV=bodyV+common.vnormals(bodyV,b["tri"])*.007*(hw<60)[:,None]
tree=lambda v,f:BVHTree.FromPolygons([Vector(x) for x in v],f.tolist()); head=tree(X,F); trunk=tree(bodyV,BF)
if os.path.exists('g/wear.npz'):
    z=np.load('g/wear.npz',allow_pickle=True); tx,tf=z['tee_X'].astype(float),z['tee_F'].astype(int); tf=tf[(~(z['tee_inside'][tf]>0).any(1))&(np.abs(tx[tf][:,:,0])<.17).all(1)]; tx=tx+z['tee_N']*.003; trunk=tree(np.r_[bodyV,tx],np.r_[BF[(bodyV[BF][:,:,1]>1.24).any(1)],tf+len(bodyV)])
def off(tr,p,h,reach=.09): # out of the surface, h over it
    q,n,i,_=tr.find_nearest(Vector(p),reach)
    if q is None: return p
    q=np.array(q); n=np.array(n); s=(p-q)@n; return p+n*(h-s) if -.03<s<h else p
def offs(tr,P,h): return np.array([off(tr,p,k) for p,k in zip(P.reshape(-1,3),np.broadcast_to(h,P.shape[:-1]).ravel())]).reshape(P.shape)
PART=.013; C0=np.array([0,1.497,.040])
# the hairline, by its angle round the head
E=np.unique(np.sort(np.r_[F[:,:2],F[:,1:],F[:,[2,0]]],1),axis=0); a,c=E.T; iv=ih+4.; k=(iv[a]>0)!=(iv[c]>0); a,c=a[k],c[k]; t=(iv[a]/(iv[a]-iv[c]))[:,None]; L=X[a]*(1-t)+X[c]*t; L=L[(L[:,2]>.04)&(L[:,1]>1.47)]; la=np.degrees(np.arctan2(L[:,0],L[:,2]-.032))
def line(az): w=np.exp(-((la-az)/2.5)**2); return (L*w[:,None]).sum(0)/w.sum()
fwd=lambda q:.013*ss((abs(q)-26)/20) # (at the temple the hair begins 13 mm further forward than the head's own line)
def ahead(p,d): q=head.find_nearest(Vector(p+np.array([0,-.25*d,d])))[0]; return np.array(q)
def top(x,z): return np.array(head.ray_cast(Vector((x,1.7,z)),Vector((0,-1,0)))[0])
wave=lambda z:PART*ss((z+.050)/.05)+.0011*np.sin(z*95+.4)+.0006*np.sin(z*230+1.)*ss((z+.03)/.03) # the parting: a line that wavers a little
CROWN=-.030; NT0,NT1=34,56; NT=NT0+NT1; YE=1.462
def side_(A,k,cut): # evened from way to way; not across the shoulder
    a,c=np.r_[A[:1],A[:-1]].copy(),np.r_[A[1:],A[-1:]].copy()
    if cut: a[cut,NT0+3:]=A[cut,NT0+3:]; c[cut-1,NT0+3:]=A[cut-1,NT0+3:]
    B=A*(1-2*k)+(a+c)*k; B[0],B[-1]=A[0],A[-1]; return B
def sheet(s):
    """one side's sheet: P[w,t], root ways in order: temple, hairline, parting, crown"""
    az=np.linspace(63,7.7 if s>0 else -6.7,26)*s; A=np.array([ahead(line(q),fwd(q)) for q in az]); zs=np.linspace(A[-1][2]-.004,CROWN,30); B=np.array([top(wave(z),z) for z in zs]); th=np.linspace(0,1,12)[1:]; cr=B[-1]
    Cr=np.array([top(cr[0]*(1-q)-s*.003*q,cr[2]-.010*q) for q in th]); S=np.r_[A,B,Cr]; S[1:-1]=S[1:-1]*.5+(S[:-2]+S[2:])*.25
    la_=np.r_[np.linspace(74,90,26) if s>0 else np.linspace(112,121,26),np.linspace(90 if s>0 else 121,160,31)[1:],np.linspace(160,190,12)[1:]]; k=np.ones(5)/5; la_=np.convolve(np.pad(la_,2,mode='edge'),k,'valid') # where each way leaves the head: over the ear on one side, behind it on the other
    cut=int(np.searchsorted(la_,108)) if s>0 else 0 # (what leaves the head before that falls in front of the shoulder, the rest behind it)
    P=np.zeros((len(S),NT,3));
    for i,(p,l) in enumerate(zip(S,la_)):
        l=np.radians(l); dr=np.array([s*np.sin(l),0,np.cos(l)]); o=np.array([0,YE,.030]); hit=head.ray_cast(Vector(o+dr*.2),Vector(-dr)); r=np.linalg.norm(np.array(hit[0])-o) if hit[0] is not None else .075; e=o+dr*(r+.004)
        u0,u2=unit_(p-C0),unit_(e-C0); side=np.array([s*1.,.0,-.55])*(1-ss((i-40)/20)); lift=ss((i-6)/20); u1=unit_(unit_(u0+u2)+side*.10+np.array([0,.30*(1-lift),0])) # (from the hairline the hair goes back first, never down over the face)
        q=np.linspace(0,1,NT0)[:,None]; b_=max(ss((i-21)/10),1-ss(i/7)); tu=np.array([s*.10*ss(i/14),.62,-.78]); tu=unit_(tu-u0*(tu@u0)); ts=u1-u0; ts=ts-u0*(ts@u0); T=(tu*(1-b_)+unit_(ts)*b_); U=unit_(u0*(1-q)**3+(u0+T*(.26+.24*(1-b_)))*3*q*(1-q)**2+u1*3*q**2*(1-q)+u2*q**3) # (at the hairline up and back, then over with the rest)
        for j,u in enumerate(U):
            h=head.ray_cast(Vector(C0+u*.2),Vector(-u)); P[i,j]=np.array(h[0]) if h[0] is not None else C0+u*(np.linalg.norm(p-C0)*(1-q[j,0])+np.linalg.norm(e-C0)*q[j,0])
        P[i,0]=p
        # below: by its weight, gathered behind the shoulder
        tip=1.150; ys=np.linspace(e[1],tip,NT1+1)[1:]; g=ss((e[1]-ys)/(.16 if s>0 else .10)); xb=s*np.interp(l,np.radians([108,130,160,190]),[.080,.058,.030,-.016]); x=e[0]*(1-g)+xb*g; zz=np.full(NT1,e[2])
        if i<cut: # over the front of the shoulder
            g=ss((e[1]-ys)/.20); x=e[0]*(1-g)+s*np.interp(l,np.radians([74,108]),[.066,.078])*g; f_=[h[0][2]+.005 if (h:=trunk.ray_cast(Vector((x_,y,.5)),Vector((0,0,-1))))[0] is not None else -1 for x_,y in zip(x,ys)]; P[i,NT0:]=np.c_[x,ys,np.maximum.accumulate(np.maximum(f_,e[2]-.006*g))]; continue
        back=[]; 
        for x_,y in zip(x,ys):
            h=trunk.ray_cast(Vector((x_,y,-.4)),Vector((0,0,1))); back.append(h[0][2]-.004 if h[0] is not None and h[0][2]<.05 else np.nan)
        back=np.where(np.isnan(back),9.,back); P[i,NT0:]=np.c_[x,ys,np.minimum.accumulate(np.minimum(back,e[2]-.003*g))] # (straight down till it lies on her)
    # height over the skin: nothing at the root, more over the crown
    u=np.r_[0,np.linspace(.006,1,NT-1)]; P[:,0]+=unit_(P[:,0]-C0)*(.0015*ss((np.arange(len(P))-46)/14))[:,None]; roots=P[:,0].copy(); D0=np.linalg.norm(P-roots[:,None],axis=2)
    for it in range(60):
        Q=P.copy(); Q[:,1:-1]=P[:,1:-1]*.4+(P[:,:-2]+P[:,2:])*.3; Q=side_(Q,.2,cut)
        g=ss((np.linspace(0,1,NT)-.02)/.05)[None,:,None]; P=np.where(np.arange(NT)[None,:,None]==0,P,Q)
        if it%6==5 or it>56:
            lift=.0012+.0095*ss((D0-.022)/.125)*ss((P[...,1]-1.495)/.06)*ss((.115-P[...,2])/.07); hh=np.minimum(lift,.0003+D0*.10); P[:,1:]=offs(head,P[:,1:],hh[:,1:]); ears(P,s); P[:,1:]=offs(trunk,P[:,1:],.004)
    Z=np.cross(np.gradient(P,axis=0),np.gradient(P,axis=1)); Z=unit_(Z)*(1 if s<0 else -1)
    if (Z[10:50,20]*(P[10:50,20]-C0)).sum()<0: Z=-Z
    Z[:,:3]=Z[:,3:4]
    for _ in range(80): Z[:,0]=Z[:,1]; Z[0]=Z[1]; Z=side_(Z,.25,cut); Z[:,1:-1]=Z[:,1:-1]*.5+(Z[:,:-2]+Z[:,2:])*.25
    Y=unit_(np.gradient(P,axis=1)) # the way the hair runs, evened like the outside: the light goes by these two, and lies in one band
    Y[:,:3]=Y[:,3:4]
    for _ in range(80): Y[:,0]=Y[:,1]; Y[0]=Y[1]; Y=side_(Y,.25,cut); Y[:,1:-1]=Y[:,1:-1]*.5+(Y[:,:-2]+Y[:,2:])*.25
    ww=np.r_[0,np.cumsum(np.linalg.norm(np.diff(P[:,NT0//2+4],axis=0),axis=1))]; al=np.concatenate([np.zeros((len(P),1)),np.cumsum(np.linalg.norm(np.diff(P,axis=1),axis=2),axis=1)],1)
    return dict(P=P,Z=unit_(Z),Y=unit_(Y),w=ww,al=al,s=s,cut=cut)
def ears(P,s): # the side that hangs over the ear lies over all of it
    if s<0: return
    need=np.zeros(P.shape[:2])
    for i,j in np.argwhere((P[...,1]>1.42)&(P[...,1]<1.535)&(P[...,2]<.085)&(P[...,2]>-.03)&(P[...,0]>.05)):
        h=head.ray_cast(Vector((.2,P[i,j,1],P[i,j,2])),Vector((-1,0,0)))[0]
        if h is not None: need[i,j]=max(0,h[0]+.003-P[i,j,0])
    r=need.copy()
    for _ in range(80): q=np.pad(r,1,mode='edge'); r=np.maximum(need,(q[:-2,1:-1]+q[2:,1:-1]+q[1:-1,:-2]+q[1:-1,2:])/4*.999)
    for _ in range(12): q=np.pad(r,1,mode='edge'); r=np.maximum(need*.9,r*.4+(q[:-2,1:-1]+q[2:,1:-1]+q[1:-1,:-2]+q[1:-1,2:])*.15)
    r[:,0]=0; x0=P[...,0]+r; x1=x0.copy()
    for j in range(1,P.shape[1]):
        dy=np.clip(P[:,j-1,1]-P[:,j,1],0,None); k=(need.max(1)>0)&(P[:,j,1]<1.53)&(P[:,j,1]>1.33); x1[:,j]=np.where(k,np.maximum(x1[:,j],x1[:,j-1]-.24*dy),x1[:,j])
    e_=x1-x0
    for _ in range(20): q=np.pad(e_,1,mode='edge'); e_=e_*.4+(q[:-2,1:-1]+q[2:,1:-1]+q[1:-1,:-2]+q[1:-1,2:])*.15
    e_[:,0]=0; x2=x0+e_; ask=np.where(need>0,P[...,0]+need,-9); bell=ss((1.60-P[...,1])/.09)*ss((P[...,1]-1.33)/.12)*(need.max(1)>0)[:,None]*ss((P[...,0]-.045)/.03)
    for _ in range(12): bell[1:-1]=bell[1:-1]*.5+(bell[:-2]+bell[2:])*.25
    for _ in range(90): x2[:,1:-1]+=bell[:,1:-1]*(.25*(x2[:,:-2]+x2[:,2:])-.5*x2[:,1:-1])
    out_=np.clip(ask-x2,0,None).max(1)
    for _ in range(8): out_=np.maximum(out_,np.r_[out_[:1],(out_[:-2]+out_[2:])/2,out_[-1:]])
    P[...,0]=x2+bell*out_[:,None]
SH={s:sheet(s) for s in (1,-1)}
def join(): # behind the crown both sides are one: the same outside, the same way of running; at the parting the same outside
    n=[SH[s]["P"].shape for s in (1,-1)]; P,Z,Y=[np.concatenate([SH[s][k].reshape(-1,3) for s in (1,-1)]) for k in "PZY"]; back=ss((-.022-P[:,2])/.030)*(1-ss((np.abs(P[:,0])-.035)/.035)); up=ss((P[:,1]-1.585)/.02)*(1-ss((np.abs(P[:,0]-PART)-.012)/.03)); J=np.where((back>.01)|(up>.01))[0]
    for it in range(3):
        P1,Z1,Y1=P.copy(),Z.copy(),Y.copy()
        for q in np.array_split(J,40):
            w=np.exp(-((P[q][:,None]-P[None])**2).sum(2)/(2*.013**2)); w/=w.sum(1,keepdims=True); z=unit_(w@Z); m_=back[q][:,None]; Z1[q]=unit_(Z[q]*(1-np.maximum(m_,up[q][:,None]))+z*np.maximum(m_,up[q][:,None])); Y1[q]=unit_(Y[q]*(1-m_)+w@Y*m_); P1[q]=P[q]+z*(((w@P-P[q])*z).sum(1)[:,None]+.0009)*m_*(np.linalg.norm(P[q]-R0[q],axis=1)>.012)[:,None]
        P,Z,Y=P1,Z1,Y1
    o=0
    for s,k in zip((1,-1),n): e=o+k[0]*k[1]; Q=P[o:e].reshape(k); Q[:,1:]=offs(trunk,offs(head,Q[:,1:],.0012),.004); SH[s].update(P=Q,Z=Z[o:e].reshape(k),Y=Y[o:e].reshape(k)); o=e
R0=np.concatenate([np.repeat(SH[s]["P"][:,:1],NT,1).reshape(-1,3) for s in (1,-1)]); join()
# lower down the hair hangs in broad locks, each at its own depth and length
LK={}
for s in (1,-1):
    W=SH[s]["w"][-1]; c=SH[s]["cut"]; wc=SH[s]["w"][c] if c else 0; k=[0,*(wc*np.array([.42,1]) if c else []),*(wc+(W-wc)*np.cumsum([.33,.13,.35] if c else [.11,.27,.14,.30])),W]; LK[s]=dict(b=np.array(k),dep=rg.permutation(np.linspace(0,.020,len(k)-1)),tip=rg.permutation(np.linspace(0,.085,len(k)-1)))
def at(o,w,l):
    """the sheet at way w (m along its middle) and l (m from the root), arrays alike"""
    fi=np.interp(w,o["w"],np.arange(len(o["w"]))); i=np.minimum(fi.astype(int),len(o["w"])-2); f=(fi-i); R=[]
    for k_ in (i,i+1): fj=np.array([np.interp(x,o["al"][q],np.arange(NT)) for x,q in zip(l,k_)]); j=np.minimum(fj.astype(int),NT-2); g=(fj-j)[:,None]; R.append((o["P"][k_,j]*(1-g)+o["P"][k_,j+1]*g,o["Z"][k_,j]*(1-g)+o["Z"][k_,j+1]*g,o["Y"][k_,j]*(1-g)+o["Y"][k_,j+1]*g))
    f=f[:,None]; e=(np.minimum(w,0)*ss((l-.045)/.07))[:,None]*unit_(o["P"][3][np.clip(np.round(np.interp(l,o["al"][0],np.arange(NT))).astype(int),0,NT-1)]-o["P"][0][np.clip(np.round(np.interp(l,o["al"][0],np.arange(NT))).astype(int),0,NT-1)]); R=[(q[0]+e,q[1],q[2]) for q in R] # (w under nought: strands before the edge)
    return R[0][0]*(1-f)+R[1][0]*f, unit_(R[0][1]*(1-f)+R[1][1]*f), unit_(R[0][2]*(1-f)+R[1][2]*f)
FA=[]; Ps,Ns,UV,I,JI,JW,FX,SHd,TG=[],[],[],[],[],[],[],[],[]; count=0; bi={n:i for i,(n,_) in enumerate(m["bones"])}; unit=(H/1.6)*2e-5
def emit(G,Zn,u,strip,flip,shade,thin,far,Yn=None,st=None,dark=None):
    """G[col,row] points, Zn normals, u m from the root, thin: metres over which the hairs begin one by one"""
    global count
    nc,k,_=G.shape; n0=count; T=u[-1]
    for c in range(nc):
        p=G[c]; e=c/(nc-1); e=1-e if flip else e; Ps.append(p); Ns.append(Zn[c]); TG.append(unit_(np.gradient(p,axis=0)) if Yn is None else Yn[c]); UV.append(np.c_[np.full(k,(strip+.02+.96*e)/8),1-u/T*.999]); hang=1-.62*ss((1.47-p[:,1])/.07); SHd.append(np.c_[np.full(k,shade)*hang*(dark[c] if dark is not None else 1),u/T,np.clip((np.clip(u-(st[c] if st is not None else 0),0,None)/(thin[c] if np.ndim(thin) else thin))**1.5/4,0,1)])
        wh=np.where(p[:,1]>1.40,1,ss((p[:,1]-1.27)/0.13)); wn=(1-wh)*ss((p[:,1]-1.20)/0.12); ws=1-wh-wn; JI.append(np.tile([bi["head"],bi["neck"],bi["spine3"],0],(k,1))); q=np.round(np.c_[wh,wn,ws,0*ws]*255).astype(int); q[:,0]+=255-q.sum(1); q[:,2]+=np.minimum(q[:,0],0); q[:,0]=np.maximum(q[:,0],0); JW.append(q)
        a=0.030*np.clip((u-0.12)/0.35,0,1.2)**1.6; f=np.zeros((k,12)); inw=np.where(p[:,2]>0.02,0.15,1.0); out_=np.where(p[:,2]>0.02,1.0,0.15); f[:,0]=a*np.where(p[:,0]>0,1,.35); f[:,3]=-a*np.where(p[:,0]<0,1,.35); f[:,8]=a*out_; f[:,11]=-a*inw; FX.append(f/unit)
        if c: 
            for r in range(k-1): i=n0+(c-1)*k+r; I.extend([[i,i+1,i+k],[i+1,i+k+1,i+k]])
    if far: # the middle form: the same cards flat, with every second row
        r_=sorted({0,1,*range(2,k-1,2),k-1}); q=(nc-1)*k; FA.extend(t_ for a,b_ in zip(r_,r_[1:]) for t_ in ([n0+a,n0+b_,n0+q+a],[n0+b_,n0+q+b_,n0+q+a]))
    count+=nc*k
def rows(l0,l1,near=.013,wide=.045): # points along a card: close over the head's round, wide where it hangs; every layer's at the same places, so none stands through the next
    l=[0.]
    while l[-1]<l1: l.append(l[-1]+(.006 if l[-1]<.006 else near+(wide-near)*ss((l[-1]-.16)/.10)))
    l=np.array(l); l=l[(l>l0+.004)&(l<l1-.012)]; return np.r_[l0,l,l1]
def card(s,w,width,h,strips,shade,l0=0.,l1=None,thin=.004,nc=3,wander=.002,st=0.,far=False,near=.013,wide=.045,lift=None,tap=.55):
    o=SH[s]; full=np.interp(w,o["w"],o["al"][:,-1]); K=LK[s]; k_=int(np.clip(np.searchsorted(K['b'],w)-1,0,len(K['dep'])-1)); b0,b1=K['b'][k_:k_+2]; cn,hf=(b0+b1)/2,(b1-b0)/2; l1=l1 or full-K['tip'][k_]*rg.uniform(.7,1.3)-abs(rg.normal())*(.055 if o['cut'] and k_<2 else .024); l1=min(l1,full+.012)
    l=rows(l0,l1,near,wide); u=l-l0; ph=rg.uniform(0,6.3,2); sway=wander*(np.sin(l*rg.uniform(9,16)+ph[0])+.5*np.sin(l*29+ph[1]))*ss(u/.05)
    tap=1. if h<.002 and nc==3 and w>=0 else tap; wd=width*(1-(1-tap)*ss((u-.30)/.20)); hh=np.minimum(h*(1+.12*np.sin(l*14+ph[1])),.0006+u*.05) if lift is None else lift(u); hh=hh*(1-.35*ss((l-.30)/.2))
    G,Z_,Y_,SH_=[],[],[],[]; wc_=w+np.linspace(-1,1,nc)*width/2; i_=np.interp(wc_,o['w'],np.arange(len(o['w']))); f_=1-ss((i_-20)/9); st_=st*f_+.005*(1-ss(wc_/.010))*(nc==3); th_=thin if thin!=.004 else .0018+.0112*f_+.009*(1-ss((i_-23)/5))*(1-f_)
    o_k=.98 if h>.002 else 1.3 # (the whole layers beneath reach across into the next lock: no slit)
    for x in np.linspace(-1,1,nc): gk=ss((l-.17-.02*((k_*5)%4)-.01*(1+s))/.17); wy=np.clip(w+sway+x*wd/2,0 if w>0 else -.03,o["w"][-1]); r_=np.clip((wy-cn)/hf,-1.2,1.2); wl=cn+(np.clip(wy-cn,-hf*o_k,hf*o_k) if w>0 else wy-cn)*(1-(.13 if h>.002 else 0)*gk); wl=wl+(.007 if h>.002 else 0)*np.sin(l*(9+2*(k_%3))+k_*2.1)*gk; c_=o['cut']; wl=wl if not c_ else wl+((np.minimum(wl,o['w'][c_-1]) if k_<2 else np.maximum(wl,o['w'][c_]))-wl)*ss((l-.27)/.05); wy=wy*(1-ss((l-.17)/.05))+wl*ss((l-.17)/.05); ll=np.minimum(l,full+.02); p,z,y_=at(o,wy,ll); SH_.append(1-.75*gk*np.clip(np.abs(r_),0,1)**3); p2=at(o,np.clip(wy+.003,0,o["w"][-1]),ll)[0]-at(o,np.clip(wy-.003,0,o["w"][-1]),ll)[0]; z=unit_(z+unit_(p2)*(r_*1.6*gk)[:,None]); hq=hh*(1-.12*x*x if nc==3 else 1)+gk*(K['dep'][k_]+.010*(1-np.minimum(r_*r_,1)))*min(1,h/.004 if h else 1); hd=np.minimum(.0004+hh*.7,.0006+u*.05); G.append(np.array([q if q[1]<1.545 and abs(q[0])>.05 and q[2]<.050 or q[1]<1.44 else off(head,q,k) for q,k in zip(p+z*hq[:,None],hd)])); Z_.append(z); Y_.append(y_)
    emit(np.array(G),np.array(Z_),u,strips[rg.integers(len(strips))],rg.random()<.5,shade*rg.uniform(.88,1.06),th_,far,np.array(Y_) if nc==3 else None,st_,SH_)
jag=lambda w,s:.010*ss(w/.012)*(.5+.27*np.sin(w*420+s)+.23*np.sin(w*930+2.1*s)) # (all layers together, or the one that begins first draws the line)
def layer(step,width,h,strips,shade,st=0.,edge_=0.,to=9.,**k): # st: how far behind the hairline it begins (not at the parting)
    for s in (1,-1):
        W=SH[s]["w"][-1]
        wf=SH[s]['w'][32]; w0_=SH[s]['w'][23]; edge=np.r_[np.linspace(edge_,wf,int(wf/step/.6)+1)[:-1],np.linspace(wf,W,int((W-wf)/step)+1)] # (narrower at the hairline, where the head is rounder)
        for w in edge[edge<to]: w=np.clip(w+rg.uniform(-.25,.25)*step*.8,.0,W); card(s,w,width*(.62 if w<wf else 1)*rg.uniform(.9,1.1),h*rg.uniform(.85,1.15),strips,shade,l0=0.,st=st+rg.uniform(0,.002)+(jag(w,s)+rg.uniform(0,.004))*(1-ss((np.interp(w,SH[s]['w'],np.arange(len(SH[s]['w'])))-20)/8)),**k) # (over the forehead no two locks begin on one line)
# where the hair ends (temple, forehead) it thins out over a centimetre: the thick layers begin further in, single hairs reach the line
layer(.021,.034,.0006,[0,1],.60,far=True,st=.011,edge_=.016)
layer(.021,.036,.0009,[0,1],.55,st=.011,edge_=.026) # (a second whole one between the first's cards: nothing of the clothes looks through where two locks meet)
layer(.017,.030,.0022,[0,1],.74,st=.008,edge_=.013)
layer(.014,.024,.0038,[2,3],.88,far=True,st=.005,edge_=.010)
layer(.012,.019,.0052,[2,3,4],.95,st=.002,edge_=.007)
layer(.017,.015,.0064,[4,5],.97,edge_=.004)
layer(.0074,.012,.0030,[5,6,6],.92,st=.002,to=.055,wander=.0015)
def fly(n): # single hairs that stand off
    for _ in range(n):
        s=1 if rg.random()<.5 else -1; W=SH[s]["w"][-1]; top_=rg.uniform(.0005,.0025); a0=rg.uniform(0,.05); L_=rg.uniform(.05,.14); card(s,rg.uniform(.02,W),.012,0,[7],1.0,l0=a0,l1=a0+L_,thin=.001,nc=2,wander=.006,near=.014,wide=.05,lift=lambda u:.0008+(.0035+top_)*ss(u/.06)*(1-.5*ss((u-.2)/.2)))
fly(14)
def bridge(n): # over the forehead: loose groups of single hairs that begin before the locks and run up onto them, so that no edge is left
    for j in range(n): s=1 if rg.random()<.5 else -1; o=SH[s]; wm=np.interp(24,np.arange(len(o['w'])),o['w']); a0=rg.uniform(.000,.012)*rg.random(); card(s,rg.uniform(.004,wm),rg.uniform(.006,.011),0,[6,7,7],rg.uniform(.16,.24),l0=a0,l1=a0+rg.uniform(.06,.11),thin=.004,nc=2,wander=.0025,near=.012,wide=.03,lift=lambda u:np.minimum(.0050,.0007+.046*u)*(1-.5*ss((u-.06)/.04)))
bridge(230)
for s in (1,-1): # a few loose hairs where the hair ends beside the face
    for _ in range(0 if s>0 else 2): card(s,-rg.uniform(0,.017)*rg.uniform(.3,1) if s>0 else rg.uniform(.001,.012),.010,.0035,[6,6,7],.9,thin=.022,st=rg.uniform(.006,.030),wander=.004,tap=.5,l1=rg.uniform(.22,.44) if s>0 else None)
# the hairline: short single hairs before it, growing the way the locks go
def baby(n):
    ih=globals()['ih']+1000*np.array([fwd(q) for q in az_])*(X[:,1]>1.46); k=np.where((ih[F].min(1)>-9)&(ih[F].max(1)<6)&(np.abs(az_[F]).max(1)<78)&(X[F][:,:,1].min(1)>1.478)&(X[F][:,:,2].min(1)>.03))[0]; A=np.linalg.norm(np.cross(X[F[k,1]]-X[F[k,0]],X[F[k,2]]-X[F[k,0]]),axis=1)*np.exp(-np.clip(-ih[F[k]].mean(1)-1,0,14)/(1.6+1.6*(np.abs(az_[F[k]]).mean(1)<34)))*(1+1.3*(np.abs(az_[F[k]]).mean(1)<34))*ss((X[F[k]][:,:,1].mean(1)-1.476)/.02)*ss((79-np.abs(az_[F[k]]).mean(1))/8)*(1-.45*ss((np.abs(az_[F[k]]).mean(1)-30)/15)); roots0={s:SH[s]["P"][:26] for s in (1,-1)}
    for t in rg.choice(k,n,p=A/A.sum()):
        q=(X[F[t]]*rg.dirichlet([1,1,1])[:,None]).sum(0); z=unit_(N[F[t]].mean(0)); s=1 if q[0]>PART else -1; R=roots0[s]; i=np.argmin(((R[:,0]-q)**2).sum(1)); to=unit_(R[i,3]-R[i,0])+np.array([0,.45,-.35])*(q[1]>1.53)+rg.normal(size=3)*.16; to=unit_(to-z*(to@z)); l=rg.uniform(.014,.034); P=[q-z*.0004]; dd=to+z*.03
        for _ in range(2): x=P[-1]+unit_(dd)*l/2; dd=dd*.6+to*.4; P.append(off(head,x,.0007))
        P=np.array(P); D=unit_(np.gradient(P,axis=0)); S_=np.cross(D,z); u=np.linspace(0,l,3); G=np.array([P-S_*.0003,P+S_*.0003]); emit(G,np.repeat(np.tile(z,(3,1))[None],2,0),u,7 if rg.random()<.8 else 6,rg.random()<.5,.3,.003,False)
baby(620)
P=np.concatenate(Ps); d0=np.array([(lambda r:(Vector(p)-r[0]).dot(r[1]) if r[0] is not None else 1)(head.find_nearest(Vector(p),.05)) for p in P]); print("cards tris",len(I),"far",len(FA),"points",len(P),"under the skin more than 1 mm:",int((d0<-.001).sum()))
np.savez(out,P=P,N=np.concatenate(Ns),uv=np.concatenate(UV),I=np.array(I),far=np.array(FA),ji=np.concatenate(JI),jw=np.concatenate(JW),fix=np.clip(np.concatenate(FX),-32767,32767).astype("i2"),sh=np.concatenate(SHd),tg=np.concatenate(TG))

T=P[P[:,1]>1.5]; gx=np.arange(-.05,.0501,.0025); gy=np.array([np.percentile(T[(np.abs(T[:,0]-x)<.0025)&(T[:,2]>-.06),1],99.5) for x in gx]); hull=np.array([max(np.interp(x,[gx[i],gx[j]],[gy[i],gy[j]]) for i in range(len(gx)) for j in range(i,len(gx)) if gx[i]<=x<=gx[j] and i!=j) for x in gx]); i=(hull-gy).argmax(); print("at x",gx[i].round(4),gy.round(4).tolist()); print("valley in the outline from the front, mm:",((hull-gy).max()*1000).round(1))
