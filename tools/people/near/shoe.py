"""Plain white trainers over her feet: upper, laces, rubber sole. python shoe.py g/shoe.npz"""
import sys,numpy as np,common
m,b=common.body(); V=b["V"].astype(float); J={k:np.array(v,float) for k,v in m["J"].items()}; nm=[n for n,_ in m["bones"]]; ss=lambda x:np.clip(x,0,1)**2*(3-2*np.clip(x,0,1)); A=J["foot_L"]; T=J["toes_L"]; fw=(T-A)*[1,0,1]; fw/=np.linalg.norm(fw); rt=np.array([fw[2],0,-fw[0]]) # (to her outer side)
k=(V[:,0]>.05)&(V[:,1]<.13); Q=V[k]-A; z=Q@fw; x=Q@rt; y=V[k][:,1]; low=y<.05; z0,z1=z[low].min()-.006,z[low].max()+.012; L=z1-z0; NU,NP=64,41; U=(1-np.cos(np.linspace(0,np.pi,NU)))/2*.7+np.linspace(0,1,NU)*.3
def ext(f,sel,fall): # the foot's own reach at every station
    o=np.array([f(np.where(sel&(np.abs((z-z0)/L-u)<.035))[0]) if (sel&(np.abs((z-z0)/L-u)<.035)).any() else np.nan for u in U]); g=~np.isnan(o); o=np.interp(U,U[g],o[g]); 
    for _ in range(4): o[1:-1]=.25*o[:-2]+.5*o[1:-1]+.25*o[2:]
    return o
ou=ext(lambda i:x[i].max(),low,0)+.0045; inn=ext(lambda i:x[i].min(),low,0)-.0045; top=ext(lambda i:y[i].max(),y<.125,0)+.006
end=lambda u,a,b_:np.clip(np.minimum((u/a),1),0,1) # rounding of the outline at heel and toe
rd=(1-(1-np.clip(U/.13,0,1))**2.3)**(1/2.3)*(1-(1-np.clip((1-U)/.24,0,1))**2.2)**(1/2.2); cx=(ou+inn)/2; cx=np.where(U>.75,cx-(U-.75)*.018,cx); hw=(ou-inn)/2
for _ in range(14): cx[1:-1]=.25*cx[:-2]+.5*cx[1:-1]+.25*cx[2:]; hw[1:-1]=.25*hw[:-2]+.5*hw[1:-1]+.25*hw[2:]
hw=np.maximum(hw,np.interp(U,[0,.2,.45,.7,.85,1],[.031,.034,.035,.046,.045,.040]))*rd
toe=np.interp(U,[0,.50,.62,.75,.90,1],[.095,.095,.072,.056,.046,.034]); h=np.where(U<.5,.092,np.minimum(np.maximum(top,toe*.92),.098)); 
for _ in range(3): h[1:-1]=.25*h[:-2]+.5*h[1:-1]+.25*h[2:]
h=h*np.where(U>.86,(1-np.clip((U-.86)/.14,0,1)**2.6)**.5*.72+.28,1); collar=np.interp(U,[0,.06,.2,.36,.46,.55],[.080,.078,.062,.066,.088,.2])
ph=np.linspace(0,np.pi,NP); P=np.zeros((NU,NP,3)); 
for i,u in enumerate(U):
    n=np.interp(u,[0,.3,.6,1],[2.7,2.7,2.35,2.3]); c,s=np.cos(ph),np.sin(ph); X=-np.sign(c)*np.abs(c)**(2/n)*hw[i]; Y=s**(2/n)*h[i]; lean=np.interp(u,[0,.45,.65],[.32,.22,0]); X=X*(1-lean*np.clip(Y/.09,0,1)); X=X+(.004*ss((u-.4)/.2))*np.sin(ph)**2; Yc=np.minimum(Y,collar[i]); zz=u*L+z0+(.010*np.clip(Y/.08,0,1)*np.clip(1-u/.12,0,1)); P[i]=A*[1,0,1]+np.outer(cx[i]+X,rt)+np.outer(zz,fw)+np.c_[0*X,.001+Yc,0*X]
pts=[P.reshape(-1,3)]; uv=[np.stack(np.meshgrid(U,ph/np.pi,indexing="ij"),-1).reshape(-1,2)]; F=[]; 
def grid(a,b_,o,flip=False):
    i,j=np.meshgrid(np.arange(a-1),np.arange(b_-1),indexing="ij"); q=o+i.ravel()*b_+j.ravel(); f=np.r_[np.c_[q,q+b_,q+1],np.c_[q+1,q+b_,q+b_+1]]; return f[:,::-1] if flip else f
F.append(grid(NU,NP,0)); part=[np.zeros(NU*NP)]; n=NU*NP
# laces: flat bands across the throat, then a bow
def band(C,Nn,w,t=.0014,tag=2):
    global n
    C=np.array(C); D=np.gradient(C,axis=0); D/=np.linalg.norm(D,axis=1)[:,None]; Nn=np.array(Nn); S=np.cross(D,Nn); S/=np.linalg.norm(S,axis=1)[:,None]; Nn=np.cross(S,D); m_=len(C); R=[]
    for a in np.linspace(0,2*np.pi,9): R.append(C+S*(np.cos(a)*w/2)+Nn*(np.sign(np.sin(a))*np.abs(np.sin(a))**.7*t))
    pts.append(np.stack(R,1).reshape(-1,3)); l=np.r_[0,np.cumsum(np.linalg.norm(np.diff(C,axis=0),axis=1))]; uv.append(np.stack(np.meshgrid(l*60,np.linspace(0,1,9),indexing="ij"),-1).reshape(-1,2)); F.append(grid(m_,9,n)); part.append(np.full(m_*9,tag)); n+=m_*9
up=lambda i,j:(lambda q:q/np.linalg.norm(q))(np.cross(P[i,min(j+1,NP-1)]-P[i,j-1],P[min(i+1,NU-1),j]-P[i-1,j]))
def on(u,v,hgt): i=np.interp(u,U,np.arange(NU)); j=v*(NP-1); i0,j0=int(min(i,NU-2)),int(min(j,NP-2)); a,c=i-i0,j-j0; p=(P[i0,j0]*(1-a)+P[i0+1,j0]*a)*(1-c)+(P[i0,j0+1]*(1-a)+P[i0+1,j0+1]*a)*c; nn=up(max(1,i0),max(1,j0)); nn=nn if nn[1]>0 else -nn; return p+nn*hgt,nn
TH=[(.49+.044*i) for i in range(6)]
for q,u in enumerate(TH):
    s=np.linspace(-1,1,13); hv=.105+.012*q*.4; a=[on(u+(.010*x_),.5+hv*x_,.0016+.0016*(1-x_**2)) for x_ in s]; band([p for p,_ in a],[g for _,g in a],.0062)
    if q<5: a=[on(u+.022+.020*x_,.5+hv*x_,.0010) for x_ in s]; band([p for p,_ in a],[g for _,g in a],.0055)
kn,kk=on(TH[0],.5,.004)
for sg in (1,-1):
    t=np.linspace(0,1,22); lp=[kn+rt*sg*(.034*np.sin(np.pi*x_)**.8*1.0+.004)+fw*(.020*np.sin(2*np.pi*x_)*.6+.012*np.sin(np.pi*x_))+np.array([0,1,0])*(.004*np.sin(np.pi*x_)-.019*np.sin(np.pi*x_)**2+.002) for x_ in t]; band(lp,[np.array([sg*.2,1,.2])]*22,.0055)
    t=np.linspace(0,1,14); en=[kn+rt*sg*(.030*x_)+fw*(.040*x_)+np.array([0,1,0])*(.003-.026*x_**1.6) for x_ in t]; band(en,[np.array([sg*.3,1,.3])]*14,.0055)
band([kn-rt*.005,kn,kn+rt*.005],[kk]*3,.011,.004)
# the rubber sole: outline of the upper, a little wider, thick at the heel
o0=[(X_,z_) for X_,z_ in zip(cx+hw,U)]; W_=[]; levels=[(-.0215,-.006),(-.0200,-.001),(-.012,.0025),(-.002,.0035),(.0065,.0033),(.0085,.0017),(.0088,-.004)]
ring=np.r_[np.c_[cx+hw,U],np.c_[(cx-hw)[::-1],U[::-1]]]; C_=np.c_[ring[:,0],ring[:,1]*L+z0]; cc=np.r_[C_[1:],C_[:1]]-np.r_[C_[-1:],C_[:-1]]; nr=np.c_[cc[:,1],-cc[:,0]]; nr/=np.linalg.norm(nr,axis=1)[:,None]+1e-9; mid=C_.mean(0); nr*=np.sign((nr*(C_-mid)).sum(1).mean()); 
for _ in range(6): nr=(np.roll(nr,1,0)+2*nr+np.roll(nr,-1,0))/4
nr/=np.linalg.norm(nr,axis=1)[:,None]; K=len(C_); spring=lambda zz:.009*np.clip(((zz-z0)/L-.78)/.22,0,1)**2
for lv,(yy,of) in enumerate(levels): q=C_+nr*of; up_=spring(q[:,1])*np.clip((.0-yy)/.02,0,1); W_.append(A*[1,0,1]+np.outer(q[:,0],rt)+np.outer(q[:,1],fw)+np.c_[0*q[:,0],yy+up_,0*q[:,0]])
W_=np.array(W_); W_=np.concatenate([W_,W_[:,:1]],1); pts.append(W_.reshape(-1,3)); per=np.linspace(0,1,K+1); uv.append(np.stack(np.meshgrid(np.array([l[0] for l in levels])*20,per,indexing="ij"),-1)[...,::-1].reshape(-1,2)); F.append(grid(len(levels),K+1,n)); part.append(np.full(len(levels)*(K+1),1)); 
bt=n; f=[[bt,bt+j+1,bt+j] for j in range(1,K-1)]; F.append(np.array(f)); n+=len(levels)*(K+1)
X=np.concatenate(pts); F=np.concatenate(F); uv=np.concatenate(uv); part=np.concatenate(part)
N=common.vnormals(X,F); 
# faces look out
for t in (0,1,2):
    s=part[F[:,0]]==t; c=X[part==t].mean(0)*[1,.6,1]; fn=np.cross(X[F[:,1]]-X[F[:,0]],X[F[:,2]]-X[F[:,0]]); 
    if t<2 and ((X[F].mean(1)-c)*fn)[s].sum()<0: F[s]=F[s][:,::-1]
N=common.vnormals(X,F); to=ss(((X-A)@fw-((T-A)@fw)+.006)/.03+.5); fi,ti=nm.index("foot_L"),nm.index("toes_L"); tw=np.round(to*255).astype(int); n=len(X); mir=lambda i:nm.index(nm[i].replace("_L","_R"))
Z=lambda q:q*[-1,1,1]; out=dict(X0=np.r_[X,Z(X)],N=np.r_[N,Z(N)],F=np.r_[F,F[:,::-1]+n],uv=np.r_[uv,uv],part=np.r_[part,part],ji=np.r_[np.tile([fi,ti,0,0],(n,1)),np.tile([mir(fi),mir(ti),0,0],(n,1))],jw=np.tile(np.c_[255-tw,tw,0*tw,0*tw],(2,1))); np.savez(sys.argv[1],**out,X=out["X0"]); print("trainer",n*2,len(out["F"]),"length",L,X.min(0),X.max(0))
