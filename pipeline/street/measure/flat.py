# straightened pictures at true scale out of many photos: a wall seen square-on, or the ground from above. mode "best" = the nearest photo for each place, "median" = middle colour of the K nearest (cars, trunks and people fade)
import sys,os; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
import json,math,functools,numpy as np
from PIL import Image,ImageDraw,ImageFont
from geo import cams,xy,bil,ao
C=None
def allcams(new=False):
    global C
    if C is None:
        C=list(cams(new).values()); q=np.array([c.C for c in C]); a,o=ao(q[:,0],q[:,1])
        for c,x,y in zip(C,a,o): c.a,c.o=float(x),float(y)
    return C
@functools.lru_cache(140)
def photo(n): return np.asarray(Image.open(cfg.DIR/"joint/im"/n).convert("RGB"))
def paint(X,cost,use,k=1):  # X: h,w,3 world points; cost(c)->h,w lower is better (inf = no); returns picture and which camera won
    h,w=X.shape[:2]; K=max(1,k); best=np.full((K,h,w),np.inf,np.float32); pic=np.zeros((K,h,w,3),np.uint8); who=np.full((h,w),-1,np.int32)
    for n,c in enumerate(use):
        s=np.broadcast_to(cost(c),(h,w)).astype(np.float32); m=s<best[-1]
        if not m.any(): continue
        ys,xs=np.nonzero(m); x,y,ok=c.px(X[ys,xs]); ok=ok&(y<c.h*(.80 if c.pano else .78)); ys,xs,x,y=ys[ok],xs[ok],x[ok],y[ok]
        if not len(ys): continue
        v=bil(photo(c.name),x,y,c.pano); s=s[ys,xs]
        for j in range(K-1): 
            pass
        j=(best[:,ys,xs]<=s).sum(0)  # rank of this photo here
        for r in range(K-1,0,-1):
            t=j<r; best[r,ys[t],xs[t]]=best[r-1,ys[t],xs[t]]; pic[r,ys[t],xs[t]]=pic[r-1,ys[t],xs[t]]
        t=j<K; best[j[t],ys[t],xs[t]]=s[t]; pic[j[t],ys[t],xs[t]]=v[t]; who[ys[j==0],xs[j==0]]=n
    if K==1: return pic[0],who
    p=pic.astype(np.float32); p[~np.isfinite(best)]=np.nan
    with np.errstate(all="ignore"):
        import warnings; warnings.simplefilter("ignore"); return np.nan_to_num(np.nanmedian(p,0)).astype(np.uint8),who
def pickcams(pano=None,dates=("0","9"),drive=None):  # a street without any round photo works with its flat ones
    if pano and not any(c.pano for c in allcams()): pano,dates=None,("0","9")  # (all days together: one day has too few)
    return [c for c in allcams() if (pano is None or c.pano==pano) and dates[0]<=c.date<=dates[1] and (drive is None or drive[0]<c.o<drive[1])]
def wall(a0,a1,o,z0,z1,px=.02,k=1,use=None,reach=9,slant=1.):  # o: number or function of a; the street side it faces follows from o's sign against the road's middle (cfg.mid)
    aa=np.arange(a0,a1,px); zz=np.arange(z1,z0,-px); oo=np.interp(aa,*zip(*o)) if isinstance(o,(list,tuple)) else np.full(len(aa),float(o)); p=xy(aa,oo); X=np.empty((len(zz),len(aa),3)); X[...,:2]=p[None]; X[...,2]=zz[:,None]; left=oo.mean()>cfg.mid()
    if left: pass
    else: X=X[:,::-1]; aa=aa[::-1]  # as seen from the road: right side runs from large a to small a, left to right
    use=[c for c in (use or pickcams(pano=True)) if a0-reach<c.a<a1+reach]
    wall.use=use; return *paint(X,lambda c:(lambda d:np.where(d<reach,d,np.inf))(abs(aa-c.a)*slant+(0 if abs(c.o-oo.mean())>4 else 1.5))[None],use,k),aa,zz
def ground(a0,a1,o0,o1,px=.03,k=1,use=None,reach=8,z=None):
    aa=np.arange(a0,a1,px); oo=np.arange(o1,o0,-px); AA,OO=np.meshgrid(aa,oo); p=xy(AA.ravel(),OO.ravel()).reshape(*AA.shape,2); Z=(z or (lambda a,o:np.zeros_like(a)))(AA,OO); X=np.dstack([p,Z]); use=[c for c in (use or pickcams(pano=True)) if a0-reach<c.a<a1+reach and abs(c.o+2.5)<14]
    def cost(c): d=np.hypot(X[...,0]-c.C[0],X[...,1]-c.C[1]); return np.where(d>reach,np.inf,np.where(d<1.7,60-d,d))
    ground.use=use; return *paint(X,cost,use,k),aa,oo
def shot(w,use):  # the photo that gave most of this patch of the picture: its id, None if nothing was seen there (w = the cameras that won, out of wall() or ground(); use = theirs)
    v=np.asarray(w).ravel(); v=v[v>=0]; return Path(use[int(np.bincount(v).argmax())].name).stem if len(v) else None
def sees(c,X):  # does this photo show the point (its own car, the lowest part, does not count)
    x,y,ok=c.px(np.asarray(X,float)[None]); return c.pano or bool(ok[0] and y[0]<.76*c.h)
def grey_at(c,G,X):  # grey values of the photo G at world points X, or None where a flat photo does not hold them all
    x,y,ok=c.px(X); h,w=G.shape
    if c.pano: x=(x-.5)%w
    else:
        if not ok.all() or (y>.78*h).any(): return None
        x=np.clip(x-.5,0,w-1.01)
    y=np.clip(y-.5,0,h-1.01); x0=x.astype(int); y0=y.astype(int); fx=x-x0; fy=y-y0; x1=(x0+1)%w; x0%=w; return (G[y0,x0]*(1-fx)+G[y0,x1]*fx)*(1-fy)+(G[y0+1,x0]*(1-fx)+G[y0+1,x1]*fx)*fy
F=lambda s:ImageFont.load_default(s)
def grid(pic,h,v,step=(1,1),lab=None,col=(255,230,0),scale=1.,faint=True):  # metre lines and numbers on a picture whose columns are h and rows v
    im=Image.fromarray(pic); im=im.resize((round(im.width*scale),round(im.height*scale)),Image.LANCZOS) if scale!=1 else im; g=ImageDraw.Draw(im,"RGBA")
    for q,n,ax in ((h,step[0],0),(v,step[1],1)):
        lo,hi=min(q[0],q[-1]),max(q[0],q[-1])
        for t in np.arange(math.ceil(lo/n)*n,hi,n):
            i=float(np.interp(t,q if q[0]<q[-1] else q[::-1],np.arange(len(q)) if q[0]<q[-1] else np.arange(len(q))[::-1]))*scale; L=[(i,0),(i,im.height)] if ax==0 else [(0,i),(im.width,i)]
            if faint: g.line(L,fill=(*col,70),width=1)
            g.text((i+2,1) if ax==0 else (1,i-14),f"{t:g}",fill=(*col,255),font=F(13),stroke_width=2,stroke_fill=(0,0,0,255))
    return im
