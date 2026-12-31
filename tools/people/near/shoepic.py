"""The trainers' picture: upper (above), sole (middle), laces (below)."""
import sys,numpy as np,cv2
W,H=1536,1536; r=np.random.default_rng(1); C=np.full((H,W,3),[214,211,203],"f4")/255; h=np.zeros((H,W),"f4"); nz=lambda s:(lambda q:q/q.std())(cv2.GaussianBlur(r.normal(size=(H,W)).astype("f4"),(0,0),s))
n=H//2; u,v=np.meshgrid((np.arange(W)+.5)/W,(np.arange(n)+.5)/n); d=np.abs(v-.5) # upper: u heel to toe, d from the middle line; ~240 mm long, ~200 mm round
mm=lambda f,k:f*k
def seam(f,mm_per,two=True): # f=0 along the seam
    e=f*mm_per; g=np.exp(-(e/.9)**2); s=np.exp(-((e-2.2)/.45)**2)+(np.exp(-((e-4.4)/.45)**2) if two else 0); run=(np.mod((u*240+v*200),2.6)<1.8); return g,s*run,1/(1+np.exp(-e*3))
hh=np.zeros((n,W),"f4"); col=np.ones((n,W),"f4"); A=C[:n].copy()
S=[((.105+.03*np.cos(np.pi*np.clip(d/.5,0,1)))-u,240,False)]                          # heel tab
S+=[(u-(.775+.10*(d/.5)**2*1.2-.02),240,True)]                                        # toe cap
S+=[((d-(.135+.05*np.clip((u-.46)/.3,0,1)))*np.where((u>.44)&(u<.80),1,-9),200,True)] # lace stay's edge outwards
q=.33+.10*np.sin((u-.12)*5.2); S+=[(np.where((u>.12)&(u<.62),(d-q),-9),200,True)]     # side panel
for f,k,t in S: g,s,o=seam(f,k,t); hh+=.55*o-.7*g+.35*s; col*=1-.28*g-.16*s
tg=((.75*(u<.62)*(u>.445)*(d<.055)))>0; # tongue lies deeper, soft
in_=np.clip((.118-d)/.006,0,1)*np.clip((u-.44)/.01,0,1)*np.clip((.745-u-.6*d**1.4)/.01,0,1); hh-=1.6*in_; col*=1-.30*in_*np.clip((d-.085)/.03,0,1)-.06*in_
for i in range(6):
    uu=.49+.044*i
    for s in (-1,1): e=np.hypot((u-uu)*240,((v-.5)-s*(.127+.0012*i))*200); hh-=1.4*np.exp(-(e/1.6)**2); col*=1-.7*np.clip((1.8-e)/.6,0,1)
for i in range(5):
    for j in range(-3,4): e=np.hypot((u-(.83+.022*i))*240,((v-.5)-j*.026)*200); hh-=.8*np.exp(-(e/.9)**2); col*=1-.45*np.clip((1.0-e)/.4,0,1)
A*=col[...,None]; tab=1/(1+np.exp(-S[0][0]*240*3)); A=A*(1-tab[...,None])+np.array([.36,.44,.42])*col[...,None]*tab[...,None]; A*=(1+.012*nz(2)[:n]-.05*np.clip((d-.40)/.1,0,1)*(1+.6*nz(14)[:n]))[...,None]; crease=sum(np.exp(-((u-.735-.02*i-.004*nz(9)[:n])*240/1.1)**2)*(d<.33) for i in range(3)); hh-=.35*crease; A*=(1-.05*crease)[...,None]; hh+=.05*nz(1.2)[:n]
C[:n]=A; h[:n]=hh
a,b_=n,n+n//2; y=(np.arange(b_-a)+.5)/(b_-a); rub=np.ones((b_-a,W)); vv=y[:,None]*np.ones(W); # sole: v = height
for yy in (.30,.86): rub*=1-.22*np.exp(-((vv-yy)/.012)**2); h[a:b_]-=1.0*np.exp(-((vv-yy)/.012)**2)
C[a:b_]=np.array([.80,.785,.74])*rub[...,None]*(1-.16*np.clip((.45-vv)/.45,0,1)[...,None]*(1+.5*nz(10)[a:b_,:,None]*.5)); h[a:b_]+=.04*nz(1)[a:b_]
yy,xx=np.mgrid[0:H-b_,0:W]; wv=.5+.5*np.sin(xx*.55)*np.sin(yy*.55); C[b_:]=np.array([.88,.87,.84])*(.86+.14*wv[...,None]); h[b_:]=.5*wv
# worn a few months: grey at the sole's lower edge and the toe, scuffs, dust in the creases
dirt=lin_=np.clip((.60-vv)/.6,0,1)**1.5*np.clip(.6+.5*nz(18)[a:b_],0,1.5)+.35*np.clip(nz(5)[a:b_]-1.0,0,1); C[a:b_]*=(1-np.clip(dirt,0,1)[...,None]*np.array([.34,.40,.50])); st=np.exp(-((vv-.62)/.035)**2); C[a:b_]=C[a:b_]*(1-.8*st[...,None])+np.array([.30,.34,.37])*.8*st[...,None]; h[a:b_]+=.6*st; tr=(np.mod(np.arange(W),14)<8)*(vv<.22); h[a:b_]+=.9*tr; C[a:b_]*=(1-.25*((vv<.22)&~tr))[...,None]
gr=np.clip((d-.36)/.14,0,1)**2*np.clip(.55+.5*nz(16)[:n],0,1.4)+np.clip((u-.90)/.1,0,1)*.45*np.clip(.6+.5*nz(8)[:n],0,1.4)+.18*np.clip(nz(4)[:n]-1.4,0,1); C[:n]*=(1-np.clip(gr,0,1)[...,None]*np.array([.22,.27,.36]))
cv2.imwrite(sys.argv[1],(np.clip(C,0,1)*255).astype("u1")[::-1,:,::-1],[cv2.IMWRITE_JPEG_QUALITY,88]); cv2.imwrite(sys.argv[2],np.clip(120+h*45,0,255).astype("u1")[::-1],[cv2.IMWRITE_JPEG_QUALITY,88])
