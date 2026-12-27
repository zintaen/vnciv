"""clean picture -> layers of flat colour. python vec.py [codes..] -> vec/<code>.json, sheet
Classes by the gazette's own greys: black 0-30, red 54, blue 119-137, 164 (a fourth tint), yellow 229-237, white 255."""
import sys,json,os,re
import numpy as np
from PIL import Image
from scipy import ndimage as nd
from potrace import Bitmap
K=[('black',0),('black',27),('red',54),('red',75),('blue',128),('tint',164),('yellow',235),('white',255)]; TOL={'yellow':7,'white':5,'tint':9,'blue':11,'red':9,'black':14}; N=3
def labels(a):
    g=nd.maximum_filter(a,3)-nd.minimum_filter(a,3); cs=list(dict.fromkeys(k for k,_ in K)); lab=np.full(a.shape,-1); cost=np.full(a.shape,1e9); ok=[]
    for i,c in enumerate(cs):
        d=np.min([abs(a-v) for k,v in K if k==c],0); pure=(d<=TOL[c])&(g<=14); pure=nd.binary_opening(pure,np.ones((2,2))); ok.append(pure.sum()>(12 if c=='tint' else 30)); pure&=ok[-1]; near=nd.distance_transform_edt(~pure)<3.2 if pure.any() else pure
        m=near&(d<cost)&(d<105); lab[m]=i; cost[m]=d[m]
    if (lab<0).any(): # (hairlines: no pure place near: the nearest of black, white and what is there)
        d=np.stack([np.min([abs(a-v) for k,v in K if k==c],0) if ok[i] else np.full(a.shape,999.) for i,c in enumerate(cs)]); lab=np.where(lab<0,d.argmin(0),lab)
    return lab,cs
def up(a): return np.clip(nd.zoom(np.pad(a.astype(float),4,mode='edge'),N,order=3,mode='nearest',grid_mode=True),0,255)[4*N:-4*N,4*N:-4*N]
def num(v): return str(int(round(v)))
def path(m,k,off,eps=2):
    kx,ky=k if isinstance(k,tuple) else (k,k); fx=lambda q:(round((q.x-1-off[0])*kx),round((q.y-1-off[1])*ky))
    p=Bitmap(np.asarray(~np.pad(m,1))).trace(turdsize=int(eps*N*N),alphamax=.9,opticurve=True,opttolerance=.35); out=[]
    for c in p:
        x0,y0=fx(c.start_point); s=f'M{x0} {y0}'; x,y=x0,y0; last=''
        def rel(pts):
            nonlocal x,y; r=[]; 
            for q in pts: u,v=fx(q); r+=[u-x,v-y]
            x+=r[-2]; y+=r[-1]; return r
        for g in c.segments:
            if g.is_corner: L=[('l',rel([g.c])),('l',rel([g.end_point]))]
            else: L=[('c',rel([g.c1,g.c2,g.end_point]))]
            for cmd,r in L:
                if not any(r): continue
                if cmd=='c': # (a curve that is a straight line at this size)
                    ax,ay=r[4],r[5]; h=max((ax*ax+ay*ay)**.5,1e-9)
                    if max(abs(r[0]*ay-r[1]*ax),abs(r[2]*ay-r[3]*ax))/h<.8 and h>2: cmd,r='l',[ax,ay]
                s+=(cmd if cmd!=last else ' ')+' '.join(map(str,r)); last=cmd
        out.append(s.replace(' -','-')+'z')
    return ''.join(out)
def shape(c):
    n=int(re.search(r'\d+',c)[0]) if re.search(r'\.\d',c) else 0
    if c in('P.127a','P.127b','P.127c') or c.startswith('DP.127'): return 'rect'
    if c[0] in 'PD' or c.startswith('R.30'): return 'disc'
    if c=='R.122': return 'oct'
    if c=='W.208': return 'tri2'
    if c.startswith('W.242'): return 'cross'
    if c.startswith('W.243'): return 'rect'
    if c=='W.245b': return 'free'
    if c[0]=='W': return 'tri'
    if c in('I.401','I.402'): return 'diamond'
    if c.startswith('I.444'): return 'left'
    if c=='I.415' or c.startswith(('S.G,7','S.G,8','S.G,9')): return 'right'
    if c.startswith('R.310'): return 'rect'
    return 'rect'
NAME=[(30,'black'),(95,'red'),(146,'blue'),(200,'tint'),(245,'yellow'),(256,'white')]
def runs(p):
    "light and dark runs of a profile from the edge inward: [colour, from, to], edges at half level"
    t=(255+p.min())/2; l=p>t; at=[0.]+[i+(p[i]-t)/(p[i]-p[i+1])+.5 for i in range(len(p)-1) if l[i]!=l[i+1]]+[float(len(p))]; R=[]
    for u,v in zip(at,at[1:]): q=p[int(u):max(int(np.ceil(v)),int(u)+1)]; R.append(['white' if l[min(int((u+v)/2),len(p)-1)] else next(n for x,n in NAME if q.min()<x),u,v])
    return R
def rim(a):
    "rect signs: where the plate begins on each side (px) and its rim line [colour, from, to] in px from there"
    h,w=a.shape; X,Y=np.median(a[h//4:h*3//4,:],0),np.median(a[:,w//4:w*3//4],1); e=[];r=[]; big=max(h,w)
    for p in (X[:w//4],Y[:h//4],X[::-1][:w//4],Y[::-1][:h//4]):
        R=runs(p); i=1 if R[0][0]=='white' and len(R)>1 and R[0][2]<14 else 0
        if R[i][0]=='white': e.append(0.); continue
        o=R[i][1]; wd=R[i][2]-o; nx=R[i+1] if i+1<len(R) else None
        if nx and wd<2.2 and R[i][0]!='blue' and nx[2]-nx[1]>.03*big: e.append(R[i][2]); continue # (a hairline round a white sign: only the drawing's edge)
        e.append(o)
        if not nx: continue
        if wd<.06*big and nx[2]-nx[1]>.04*big and i+2>=len(R) or (wd<.06*big and nx[2]-nx[1]>.04*big and R[i][0]=='black'): r.append([R[i][0],0.,wd])
        elif i+2<len(R) and wd<.05*big and nx[2]-nx[1]<.04*big: r.append(['white',wd,nx[2]-o])
    if len(r)<2: return e,None
    c=[x[0] for x in r]; n=max(set(c),key=c.count); r=[x for x in r if x[0]==n]; return e,[n,float(np.median([x[1] for x in r])),float(np.median([x[2] for x in r]))]
def outside(a,sh):
    "mask of what is not plate; the plate's box in px"
    h,w=a.shape; dark=nd.binary_opening(np.pad(a<200,3),np.ones((3,3)))[3:-3,3:-3]; ys,xs=np.where(dark.any(1))[0],np.where(dark.any(0))[0]
    def edge(p,i,s): # sub-pixel edge at half level on the profile p, from outside inward
        while 0<=i<len(p) and p[i]>(255+54)/2: i+=s
        j=i-s; 
        if not 0<=j<len(p): return i+.5-.5*s
        return (j+(p[j]-154)/(p[j]-p[i])*s)+.5
    lo=lambda m:np.sort(m,0)[2]
    x0,x1=edge(np.sort(a,0)[4],0,1),edge(np.sort(a,0)[4],w-1,-1); y0,y1=edge(np.sort(a,1)[:,4],0,1),edge(np.sort(a,1)[:,4],h-1,-1)
    Y,X=np.mgrid[0:h,0:w]+.5
    if sh=='disc': m=np.hypot((X-(x0+x1)/2)/((x1-x0)/2),(Y-(y0+y1)/2)/((y1-y0)/2))>1-3/(x1-x0)*2
    else:
        l,_=nd.label(np.pad(a>200,1,constant_values=True)); m=nd.binary_dilation((l==l[0,0])[1:-1,1:-1],iterations=1 if sh in('left','right') else 2)
    return m,(x0,y0,x1,y1)
def fix(c,L,cs):
    "colours the grey cannot tell, by the wording (page in brackets) or by what the thing is"
    n={k:i for i,k in enumerate(cs)}; h,w=L.shape; Y,X=np.mgrid[0:h,0:w]; X=X/w; Y=Y/h
    if c=='DP.135': L[L==n['red']]=n['black'] # (hairlines: thinner than the print's grey; DP.133 and DP.134 show the same five black lines)
    if c=='W.209': L[(L!=n['red'])&(L!=n['black'])&(((X-.5)*w)**2+((Y-.79)*h)**2<(.056*w)**2)]=cs.index('tint') # (the lowest of the three lamps)
    if c=='S.510b': L[(L==n['red'])&(X>.585)&(X<.81)&(Y>.12)&(Y<.9)]=n['black'] # (p. 170: red ground, white letters and rim, black figure)
    if c.startswith('R.E,11'): # (the vault's joints are black hairlines)
        for k in ('blue','red'):
            l,q=nd.label((L==n[k])&(X>.1)&(X<.9)&(Y>.05)&(Y<.62)) if k in n else (None,0)
            if q: z=nd.sum(np.ones_like(L),l,range(1,q+1)); L[np.isin(l,1+np.where(z<.012*h*w)[0])]=n['black']
def vec(c,size=None,a=None):
    a=np.asarray(Image.open(f'pic/{c}.png')).astype(float) if a is None else a; sh=shape(c); rm=None; h,w=a.shape
    if c=='R.122': # (white rim, then a hairline: the octagon of the drawing's red field, the rim is the plate's)
        pass
    lab,cs=labels(a)
    if sh=='rect':
        e,rm=rim(a); x0,y0,x1,y1=e[0],e[1],w-e[2],h-e[3]; q=(rm[2] if rm else 0)+1.6; Y,X=np.mgrid[0:h,0:w]+.5; out=(X<x0+q)|(X>x1-q)|(Y<y0+q)|(Y>y1-q)
    elif sh in('free','diamond','cross'): out=np.zeros_like(a,bool); x0,y0,x1,y1=outside(a,sh)[1]
    else: out,(x0,y0,x1,y1)=outside(a,sh)
    W,H=x1-x0,y1-y0; k=(size[0]*100/W/N,size[1]*100/H/N) if size else 1000/max(W,H)/N
    A=up(a); d=np.stack([np.where(nd.zoom((nd.binary_dilation(lab==i,iterations=2)).astype(np.uint8),N,order=0)>0,np.min([abs(A-v) for q,v in K if q==cs[i]],0),1e9) for i in range(len(cs))]); L=d.argmin(0)
    for i in range(len(cs)): # a rim of a third colour one pixel wide between two others is the mixing of the two: gone
        m=L==i
        if not m.any(): continue
        core=nd.binary_opening(m,nd.generate_binary_structure(2,1),iterations=2); core=nd.binary_dilation(core,iterations=4)&m; lost=m&~core
        if cs[i] in('red','blue','tint','yellow') and lost.any(): o=np.where(np.arange(len(cs))[:,None,None]==i,1e9,d); L=np.where(lost,o.argmin(0),L)
    if out.any(): i=nd.distance_transform_edt(np.repeat(np.repeat(out,N,0),N,1),return_distances=False,return_indices=True); L=L[tuple(i)]
    fix(c,L,cs)
    res=[]; order=sorted(range(len(cs)),key=lambda i:{'black':9,'red':7,'tint':5,'blue':3,'yellow':4,'white':2}[cs[i]]); have=[i for i in order if (L==i).mean()>.0008]
    ground=max(have,key=lambda i:(L==i).sum()) if sh!='cross' else cs.index('white'); have=[ground]+[i for i in have if i!=ground]; off=(x0*N,y0*N)
    for n,i in enumerate(have):
        if n==0: res.append([cs[i],'*']); continue
        m=L==i; above=np.isin(L,have[n+1:]); m=m|(nd.binary_dilation(m,iterations=4)&above); p=path(m,k,off)
        if p: res.append([cs[i],p])
    f=size[1]*100/H if size else 1000/max(W,H)
    if sh in('left','right'): v=~out; j=np.where(v[int(y0)+3])[0]; tip=(j.min()-x0) if sh=='left' else x1-j.max()-1
    r={'code':c,'crop':[round(float(q),4) for q in (x0/w,y0/h,x1/w,y1/h)],'shape':sh,'w':round(size[0]*100) if size else round(W*f),'h':round(size[1]*100) if size else round(H*f),'layers':res}
    r['_px']=(x0,y0,W,H)
    if sh in('left','right'): r['tip']=round(tip*f)
    if rm: u,v=round(rm[1]*f),round(rm[2]*f); r['layers'].append([rm[0],f"M{u} {u}h{r['w']-2*u}v{r['h']-2*u}h{2*u-r['w']}zM{v} {v}h{r['w']-2*v}v{r['h']-2*v}h{2*v-r['w']}z"]); r['rim']=[rm[0],u,v]
    return r,L,cs
if __name__=='__main__':
    os.makedirs('vec',exist_ok=True)
    from multiprocessing import Pool
    P=json.load(open('pics.json')); C=sys.argv[1:] or list(P)
    def one(c):
        r,_,_=vec(c); r.pop('_px'); json.dump(r,open(f'vec/{c}.json','w')); return c,sum(len(l[1]) for l in r['layers']),[l[0] for l in r['layers']]
    import multiprocessing as mp; mp.set_start_method('fork')
    with Pool(6) as p:
        T=0
        for c,b,l in p.imap(one,C): T+=b; print(c,b,l,json.load(open(f'vec/{c}.json')).get('rim'),flush=True)
    print('total',T)
