"faces.json: every face, units 0.01 z, on appendix M's plate"
import json,cv2,re,sys,math,numpy as np
from scipy import ndimage as nd
from PIL import Image
import vec as V
from faces import *
TX=json.load(open('texts.json')); BL={**json.load(open('b1.json')),**json.load(open('b2.json'))}; WARN=[]
def rimpath(W,H,a,b,tip=0,side=None):
    if side:
        # a pointed plate: the line runs parallel to every edge
        l=math.hypot(tip,H/2); 
        def ring(d): ex=d*l/(H/2); q=tip*(H/2-d)/(H/2); P=[(ex,H/2),(ex+q,d),(W-d,d),(W-d,H-d),(ex+q,H-d)]; return [(W-x,y) for x,y in P] if side=='right' else P
        return ''.join('M'+'L'.join(f'{round(x)} {round(y)}' for x,y in ring(d))+'z' for d in(a,b))
    return f"M{a} {a}h{W-2*a}v{H-2*a}h{2*a-W}zM{b} {b}h{W-2*b}v{H-2*b}h{2*b-W}z"
def rect(x0,y0,x1,y1): return f"M{round(x0)} {round(y0)}h{round(x1-x0)}v{round(y1-y0)}h{round(x0-x1)}z"
def pic(c): return np.asarray(Image.open(f'pic/{c}.png').convert('L')).astype(float)
def symbols(L,cs,src,dst,ground,only=None,wipe=None):
    "what stands in src (px of L) that is not the ground, laid on dst (0.01 z)"
    x0,y0,x1,y1=src; q=L[y0:y1,x0:x1]; out=[]; kx,ky=(dst[2]-dst[0])/(x1-x0),(dst[3]-dst[1])/(y1-y0)
    for i in sorted(range(len(cs)),key=lambda i:{'black':9,'red':7,'tint':5,'blue':3,'yellow':4,'white':2}[cs[i]]):
        if cs[i]==ground or (only and cs[i] not in only): continue
        m=q==i
        if m.sum()<60: continue
        above=np.zeros_like(m); 
        p=V.path(nd.binary_opening(m,np.ones((2,2))),(kx,ky),(-dst[0]/kx,-dst[1]/ky))
        if p: out.append([cs[i],p])
    return out
def bbox(m):
    ys,xs=np.where(m); return [int(xs.min()),int(ys.min()),int(xs.max())+1,int(ys.max())+1]
def big(m,least):
    l,n=nd.label(m,np.ones((3,3))); 
    if not n: return m
    s=nd.sum(m,l,range(1,n+1)); return np.isin(l,1+np.where(s>=least)[0])
def texts(c): return [dict(f,s=1. if .965<f['s']<1.04 else f['s'],x=round(f['x']+ink(f['t'],f['f'],f['h']/100,1,K)[0].shape[1]/K*50*(f['s']-1)) if .965<f['s']<1.04 else f['x']) if f else f for f in TX.get(c,[])]
def rowfit(L): return L
PANEL={**{c:(100,100,1100,1100) for c in ('I.429','I.430','I.431','I.432','I.433a','I.434a','I.434b','I.435','I.436')}}
SYM={'I.408a':[0,1],'I.414b':[5],'I.414c':[2,5,8],'I.414d':[0,10],'I.417a':[5],'I.417b':[2],'I.417c':[6],'I.448a':[0],'I.442':[]}
ROAD={'I.447a':(437,786,2360,1690),'I.447b':(405,786,2830,1690),'I.447c':(300,794,2920,1690),'I.447d':(310,794,3000,1690)}
PLAIN=['I.419a','I.419b','I.422a','I.422b','I.440','I.441a','I.441b','I.441c']
def composed(c):
    W,H=[round(100*v) for v in Z[c]]; pl=c.startswith(('I.444','I.445')); left=c.startswith('I.444'); r={'code':c,'shape':'left' if left else 'rect','w':W,'h':H,'layers':[['blue','*']],'text':texts(c)}
    if left: r['tip']=360
    rm=['white',rimpath(W,H,10,30,r.get('tip',0),'left' if left else None)]
    if c in PLAIN: r['layers'].append(rm); return r
    if c=='I.442': r['layers']+=[rm,['yellow','M700 100L1100 800L300 800z']]; return r
    _,L,cs=V.vec(c); h,w=L.shape; white=cs.index('white')
    if c in ROAD:
        q=(L==white); q[:int(.36*h)]=0; q[:,:int(.03*w)]=q[:,int(.97*w):]=0; q[int(.95*h):]=0
        l,n=nd.label(q); o=nd.find_objects(l); keep=[i+1 for i,s in enumerate(o) if (l[s]==i+1).sum()>200 and (s[0].stop/h>.60 or (s[0].stop-s[0].start)/h>.3) and s[0].stop/h>.58 and (l[s]==i+1).sum()>.0015*h*w]
        m=np.isin(l,keep); b=bbox(m); Lm=np.where(m,white,cs.index('blue')); r['layers']+=[rm]+symbols(Lm,cs,b,ROAD[c],'blue'); return r
    if c=='I.414d': r['layers']+=[['white',rect(30,740,W-30,800)],['white',rect(30,1240,W-30,1300)],['white','M75 1005L265 840V945H570V1070H265V1172z']]
    if c in SYM:
        q=(L==white)|(L==cs.index('yellow')); e=int(.035*w); q[:e]=q[-e:]=0; q[:,:e]=q[:,-e:]=0; q=nd.binary_opening(q,np.ones((3,3))); j=nd.binary_closing(np.pad(q,30),np.ones((9,9)))[30:-30,30:-30]; l,n=nd.label(j); o=nd.find_objects(l); r['layers'].append(rm)
        for i in SYM[c]:
            d=[100*v for v in BL[c][i]]
            if d[3]-d[1]<90 and d[2]-d[0]>.8*W: r['layers'].append(['white',rect(30,d[1],W-30,d[3])]); continue
            best=min(range(n),key=lambda t:(abs((o[t][1].start+o[t][1].stop)/2/w-(d[0]+d[2])/2/W)+abs((o[t][0].start+o[t][0].stop)/2/h-(d[1]+d[3])/2/H)*1.0+ (9 if (l[o[t]]==t+1).sum()<.25*(d[2]-d[0])*(d[3]-d[1])/W/H*w*h else 0)))
            s=o[best]; src=[s[1].start,s[0].start,s[1].stop,s[0].stop]; ra=(src[2]-src[0])/(src[3]-src[1])/((d[2]-d[0])/(d[3]-d[1])); 
            if abs(ra-1)>.04: WARN.append((c,i,'aspect',round(ra,3)))
            Lm=np.where((l==best+1)&(L==white),white,cs.index('blue')); r['layers']+=symbols(Lm,cs,src,d,'blue')
        return r
    # a white panel with a figure: one colour on white, cut at half level
    M=msheet(c)
    if c in PANEL: p=PANEL[c]
    else:
        row=np.median(M[int(.45*K):int(.9*K)],0)>200; row=nd.binary_closing(np.pad(row,9),np.ones(7))[9:-9]; l,n=nd.label(row); s=max(nd.find_objects(l),key=lambda s:s[0].stop-s[0].start)[0]; p=(100*s.start/K,30,100*s.stop/K,H-30)
        if c=='I.444e': pass
    r['panel']=[round(v) for v in p]; r['layers']+=[rm,['white',rect(*p)]]
    l,n=nd.label(nd.binary_closing(np.pad(L==white,20),np.ones((5,5)))[20:-20,20:-20]); s=max(nd.find_objects(l),key=lambda s:(l[s]>0).sum() if (s[0].stop-s[0].start)<.97*h and (s[1].stop-s[1].start)<.96*w or c.startswith(('I.444','I.445')) and (s[1].stop-s[1].start)<.8*w else 0)
    x0,y0,x1,y1=s[1].start+8,s[0].start+8,s[1].stop-8,s[0].stop-8
    if left: 
        # (the panel of the picture reaches the rim: its columns are those with a white row at the top)
        t=nd.binary_closing(np.pad(np.median(L[int(.07*h):int(.10*h)]==white,0),20),np.ones(9))[20:-20]; u,_=nd.label(t); z=max(nd.find_objects(u),key=lambda z:z[0].stop-z[0].start)[0]; x0,x1,y0,y1=z.start+8,z.stop-8,int(.06*h),int(.94*h)
    elif c.startswith('I.445'):
        t=nd.binary_closing(np.pad(np.median(L[int(.05*h):int(.08*h)]==white,0),20),np.ones(9))[20:-20]; u,_=nd.label(t); z=max(nd.find_objects(u),key=lambda z:z[0].stop-z[0].start)[0]; x0,x1,y0,y1=z.start+8,z.stop-8,int(.05*h),int(.95*h)
    if c=='I.436': return r
    if c=='I.445c': f=ink('ĐI CHẬM','gt2',2.4)[0].shape[1]/K*85; r['text'].append(dict(t='ĐI CHẬM',f='gt2',h=240,s=.85,x=round(700-f/2),y=745,c='blue',q=1)); return r
    if c!='I.444e': col='blue' if pl else 'black'; L=np.where(V.up(pic(c))>(192 if pl else 128),white,cs.index(col))
    q=big(L[y0:y1,x0:x1]!=white,150); b=bbox(q); src=[b[0]+x0,b[1]+y0,b[2]+x0,b[3]+y0]; t0=q[b[1]:b[3],b[0]:b[2]].astype(np.float32)
    X0,Y0,X1,Y1=[int(round(v*K/100)) for v in p]; g=(M[Y0:Y1,X0:X1]<165).astype(np.float32); base=(p[2]-p[0])/(x1-x0+16)*K/100; best=(-1,) # (the figure slid over M's panel at every size)
    for f in np.arange(.6,1.5,.02):
        t=cv2.resize(t0,None,fx=base*f,fy=base*f,interpolation=cv2.INTER_AREA)
        if t.shape[0]>g.shape[0] or t.shape[1]>g.shape[1]: continue
        _,v,_,u=cv2.minMaxLoc(cv2.matchTemplate(g,t,cv2.TM_CCOEFF_NORMED))
        if v>best[0]: best=(v,u[0]+X0,u[1]+Y0,t.shape[1],t.shape[0])
    d=[v*100/K for v in (best[1],best[2],best[1]+best[3],best[2]+best[4])]
    if best[0]<.8: WARN.append((c,'figure on M',round(best[0],2)))
    r['fig']=[round(v) for v in d]; r['layers']+=symbols(L,cs,src,d,'white'); return r
def wipe(q,g):
    "the black parts that lie wholly inside the window, gone; their box"
    l,n=nd.label(q<46); m=np.zeros(q.shape,bool)
    for i,s in enumerate(nd.find_objects(l)):
        if s[0].start>0 and s[1].start>0 and s[0].stop<q.shape[0] and s[1].stop<q.shape[1]: m[s]|=l[s]==i+1
    if m.any(): q[nd.binary_dilation(m,iterations=3)&(q<g)&~nd.binary_dilation(nd.binary_opening(abs(q-54)<12,np.ones((4,4)))&~nd.binary_dilation(m,iterations=1))]=g
    return m
WINDOW={'P.121':(.2,.12,.8,.42),'P.129':(.12,.5,.88,.85)}
def near(c,t,w,h):
    "where M has this row, a little wider"
    f=next((f for f in TX.get(c,[]) if f and f['t']==t and f['q']>.55 and not f.get('used')),None)
    if not f or t in('2 km','1 km'): return None
    f['used']=1; W=ink(t,f['f'],f['h']/100,f['s'])[0].shape[1]/K; x,y,g=f['x']/100,f['y']/100,f['h']/100; return (max((x-.7)/w,0),max((y-g*1.6-.5)/h,0),min((x+W+.7)/w,1),min((y+g*.45+.5)/h,1))
def erased(c):
    if c=='S.505c': return dict(code=c,shape='rect',w=1600,h=1600,layers=[['white','*'],['black',rimpath(1600,1600,0,20)]],text=texts(c))
    "the clean picture without its text rows, on M's plate"
    a=pic(c).copy(); r0,_,_=V.vec(c,Z[c],a.copy()); x0,y0,W,H=r0.pop('_px'); w,h=Z[c]; im=cv2.resize(a[max(int(round(y0)),0):int(round(y0+H)),max(int(round(x0)),0):int(round(x0+W))].astype(np.uint8),(int(w*K),int(h*K)),interpolation=cv2.INTER_CUBIC)
    for r in B[c]:
        t,col,key,*x=r
        if c in('W.219','W.220'): # (slanting figures: the box of M's parts gives place and size)
            q=a[int(.38*H+y0):int(.8*H+y0),int(x[0][0]*W+x0):int(x[0][2]*W+x0)]; m=wipe(q,np.median(q)); bb=bbox(m); u=ink(t,'gt1',1.,1.,K,x[2])[0]; k=(bb[2]-bb[0])/W*w/(u.shape[1]/K); cx,cy=((bb[0]+bb[2])/2+x[0][0]*W)/W*w,((bb[1]+bb[3])/2+.38*H)/H*h; u,ox,oy=ink(t,'gt1',k,1.,K,x[2]); TX[c]=[dict(t=t,f='gt1',h=round(k*100),s=1.,x=round((cx+(ox-u.shape[1]/2)/K)*100),y=round((cy+(oy-u.shape[0]/2)/K)*100),c='black',k='pct',r=x[2],q=1)]; continue
        if c in WINDOW: q=a[int(WINDOW[c][1]*H+y0):int(WINDOW[c][3]*H+y0),int(WINDOW[c][0]*W+x0):int(WINDOW[c][2]*W+x0)]; wipe(q,255); continue
        t={('I.448b','300 m'):'2 km',('I.448c','300 m'):'1 km',('I.448d','300 m'):'500 m'}.get((c,t),t); f=fit(im,t,col=='black',near(c,t,w,h) or (x[0] if x else None),x[1] if len(x)>1 and x[1] else (.8,min(h*.7,7.)),rot=x[2] if len(x)>2 else 0)
        if not f or f['q']<.4: WARN.append((c,t,'not found in the picture',f and f['q'])); continue
        ex=.4 if c in('I.439','I.448b','I.448c','I.448d') else .12
        m,ox,oy=ink(t,f['f'],f['h']/100,f['s'],K,x[2] if len(x)>2 else 0); X0,Y0=f['x']/100-ox/K,f['y']/100-oy/K; e=.12
        bx=[int(v) for v in ((X0-ex)*W/w+x0,(Y0-e)*H/h+y0,(X0+m.shape[1]/K+ex)*W/w+x0+1,(Y0+m.shape[0]/K+e)*H/h+y0+1)]
        q=a[max(bx[1],0):bx[3],max(bx[0],0):bx[2]]; v=np.concatenate([q[0],q[-1],q[:,0],q[:,-1]]); g=255 if col=='black' and np.median(v)>240 else np.median(v)
        if col=='black':
            Z0=[max(int(round(v)),0) for v in (bx[0]-(.15*W/w),bx[1]-.1*H/h,bx[2]+.15*W/w,bx[3]+.1*H/h)]; q=a[Z0[1]:Z0[3],Z0[0]:Z0[2]]; wipe(q,g); continue
        M=cv2.dilate(cv2.resize(m,(q.shape[1],q.shape[0])),np.ones((9,9)))>.05 if len(x)>2 else np.ones_like(q,bool)
        q[M]=g; [f.pop('used',0) for f in TX.get(c,[]) if f and 0]
    r,_,_=V.vec(c,Z[c],a); r.pop('_px'); r['text']=texts(c); return r
DISC=lambda x,y,d,c:dict(at=(x,y,d),of=c)
def moved(path,k,dx,dy):
    "a path (absolute M, else relative) scaled by k, set off by dx dy"
    import re
    out='';
    for cmd,a in re.findall(r'([a-zA-Z])([^a-zA-Z]*)',path):
        n=[float(v) for v in re.findall(r'-?\d+\.?\d*',a)]
        if cmd=='M': n=[v*k+(dx,dy)[i%2] for i,v in enumerate(n)]
        elif cmd!='z': n=[v*k for v in n]
        out+=cmd+' '.join(f'{v:.1f}'.rstrip('0').rstrip('.') for v in n)
    return out
def disc(x,y,r): return f"M{x-r} {y}a{r} {r} 0 1 1 {2*r} 0a{r} {r} 0 1 1 {-2*r} 0z"
def bars(W,H,x0,y1,x1,y0,n,w,gap):
    "n black lines from the lower left to the upper right, cut by the plate"
    l=math.hypot(x1-x0,y1-y0); nx,ny=(y1-y0)/l,(x1-x0)/l; P=''; T_=n*w+(n-1)*gap
    for i in range(n):
        a=-T_/2+i*(w+gap); q=[(x0+nx*a,y1+ny*a),(x1+nx*a,y0+ny*a),(x1+nx*(a+w),y0+ny*(a+w)),(x0+nx*(a+w),y1+ny*(a+w))]; P+='M'+'L'.join(f'{round(u)} {round(v)}' for u,v in q)+'z'
    return P
def zone(c):
    "R.E,9 and R.E,10: from the numbers printed on pages 310-313 (each its own: where the disc or the square stands, where the bars start)"
    W,H=1000,1429; r={'code':c,'shape':'rect','w':W,'h':H,'layers':[['white','*']],'text':[]}; end=c.startswith('R.E,10'); k=c[-1]; ti=ink('ZONE','gt1',2.15)[0].shape[1]/K*100
    cy={'a':858 if end else 829,'b':701 if end else 758,'d':858}.get(k); base=1372 if end else 1329; top=482 if end else 553
    t=dict(t='ZONE',f='gt1',h=215,s=1.,x=round(500-ti/2),y=301,c='black',q=1); r['text']=[t]
    if k in 'ab': r['layers']+=[['red',disc(500,cy,375)],['blue',disc(500,cy,268)],['red',bar45(500,cy,268+20,53)]]
    if k=='c': r['layers']+=[['blue',rect(125,top,875,top+750)]]; f=ink('P','gt2',5.71)[0].shape[1]/K*100; r['text'].append(dict(t='P',f='gt2',h=571,s=1.,x=round(500-f/2-10),y=top+665,c='white',q=1))
    if k=='d': r['layers']+=[['red',disc(500,cy,375)],['white',disc(500,cy,268)]]; f=ink('50','gt1',3.0)[0].shape[1]/K*100; r['text'].append(dict(t='50',f='gt1',h=300,s=1.,x=round(500-f/2-15),y=cy+150,c='black',q=1,k='speed'))
    if k=='b': f=ink('6:00 - 18:00','gt1',1.45)[0].shape[1]/K*100; s=min(1.,750/f); r['text'].append(dict(t='6:00 - 18:00',f='gt1',h=145,s=round(s,2),x=round(500-f*s/2),y=base,c='black',q=1,k='hours'))
    if end: y0={'a':1242,'b':1086,'c':1086,'d':1260}[k]; r['over']=[['black',''.join(f'M0 {y0+i*101}L{W} {round(y0+i*101-1155)}v40L0 {y0+i*101+40}z' for i in range(4))]] # (0,4 z and 0,61 z are measured along the plate's side)
    return r
def bar45(x,y,r,w): a=r*math.sqrt(.5); d=w*math.sqrt(.5); return f"M{round(x-a-d/1)} {round(y-a+d/1)}L{round(x-a+d)} {round(y-a-d)}L{round(x+a+d)} {round(y+a-d)}L{round(x+a-d)} {round(y+a+d)}z"
def mask(path,W,H,k=10):
    import pymupdf
    d=pymupdf.open(stream=f"<svg xmlns='http://www.w3.org/2000/svg' width='{W}' height='{H}'><path fill-rule='evenodd' d='{path}'/></svg>".encode(),filetype='svg')[0]; p=d.get_pixmap(matrix=pymupdf.Matrix(W*k/100/d.rect.width,H*k/100/d.rect.height),colorspace=pymupdf.csGRAY); return 1-np.frombuffer(p.samples,np.uint8).reshape(p.height,p.stride)[:,:p.width].astype(np.float32)/255
def slide(t,g,scales,near=None):
    best=(-1,)
    for s in scales:
        u=cv2.resize(t,None,fx=s,fy=s,interpolation=cv2.INTER_AREA)
        if u.shape[0]>g.shape[0] or u.shape[1]>g.shape[1] or min(u.shape)<4: continue
        R=cv2.matchTemplate(g,u,cv2.TM_CCOEFF_NORMED)
        if near: Y,X=np.mgrid[0:R.shape[0],0:R.shape[1]]; R=np.where((abs(X+u.shape[1]/2-near[0])<near[2])&(abs(Y+u.shape[0]/2-near[1])<near[2]),R,-1)
        _,v,_,p=cv2.minMaxLoc(R)
        if v>best[0]: best=(v,s,p[0],p[1])
    return best
MOVED={}
def align(c,r):
    "the figure at the size and place of appendix M (B-F draw some of them smaller): whole first, then part by part"
    if c in NOALIGN or c in PANEL or c in SYM or c in ROAD or c.startswith(('I.445','I.436','I.445','S.510','S.505','I.419')) or c.startswith(('R.E','W.242','W.243','W.245')) or r['shape'] not in('disc','tri','rect','oct'): return
    M=msheet(c); names=[l[0] for l in r['layers']]; col='black' if 'black' in names[1:] and r['shape']!='rect' else 'white' if r['layers'][0][0] in('blue','red') or names[:2]==['red','blue'] else 'black'
    i=next((j for j,l in enumerate(r['layers']) if l[0]==col and l[1]!='*' and not l[1].startswith(('M10 10h','M0 0h'))),None)
    if i is None or (r['shape']=='rect' and 'black' in names): return
    W,H=r['w'],r['h']; k=15; path=r['layers'][i][1]; t=mask(path,W,H,k); g0=cv2.resize(M,(t.shape[1],t.shape[0]),interpolation=cv2.INTER_AREA)
    g=(nd.binary_opening(g0<78,np.ones((3,3))) if col=='black' else nd.binary_opening(nd.binary_closing(np.pad(g0>188,9),np.ones((4,4)))[9:-9,9:-9],np.ones((2,2)))).astype(np.float32)
    if col=='white':
        e=int(.4*k)
        if r['shape']=='rect': g[:e]=g[-e:]=0; g[:,:e]=g[:,-e:]=0
        elif r['shape']=='disc': Y,X=np.mgrid[0:g.shape[0],0:g.shape[1]]; g[np.hypot(X-g.shape[1]/2,Y-g.shape[0]/2)>4.85*k]=0
    if t.sum()<30 or g.sum()<30: return
    b=bbox(t>.5); q=t[b[1]:b[3],b[0]:b[2]]; p0=float(np.corrcoef(t.ravel(),g.ravel())[0,1]); best=slide(q,g,np.arange(.8,1.3,.01))
    if len(best)<2: return
    s=best[1]; dx,dy=best[2]-b[0]*s,best[3]-b[1]*s; new=moved(path,s,dx*100/k,dy*100/k); p1=float(np.corrcoef(mask(new,W,H,k).ravel(),g.ravel())[0,1]); note=['whole',round(s,2)]
    if p1<.93: # the parts of the figure, each by itself
        j,n=nd.label(nd.binary_dilation(t>.5,iterations=2)); subs=re.findall(r'M[^M]*',path); 
        if 1<n<=8 and all((j==x+1).sum()>.6*k*k for x in range(n)):
            out='';
            own=[]
            for u in subs:
                m=mask(u,W,H,k)>.4; own.append(int(np.bincount(j[m]).argmax()) if m.any() else 0)
            ok=True
            for x in range(1,n+1):
                pp=''.join(u for u,o in zip(subs,own) if o==x)
                if not pp: continue
                m=mask(pp,W,H,k); bb=bbox(m>.4); z=slide(m[bb[1]:bb[3],bb[0]:bb[2]],g,np.arange(.7,1.5,.01),((bb[0]+bb[2])/2,(bb[1]+bb[3])/2,1.6*k))
                if len(z)<2 or z[0]<.6: ok=False; break
                out+=moved(pp,z[1],(z[2]-bb[0]*z[1])*100/k,(z[3]-bb[1]*z[1])*100/k); note.append(round(z[1],2))
            if ok:
                p2=float(np.corrcoef(mask(out,W,H,k).ravel(),g.ravel())[0,1])
                if p2>p1+.01: new,p1,note=out,p2,['parts']+note[2:]
    MOVED[c]=[note,round(p0,3),round(p1,3)]
    if p1>p0+.012:
        r['layers'][i][1]=new; r['m']=[note[0]]+[float(v) for v in note[1:]]
        if note[0]=='whole':
            for l in r['layers']:
                if l[0] in('yellow','tint') and l[1]!='*' and r['shape']=='disc': l[1]=moved(l[1],s,dx*100/k,dy*100/k)
    if c in SLASH: r['layers'][1]=['white',D_SHAPES]
def dshapes():
    "p. 233: rim 1.43 z, bar 0.7 z from the upper left to the lower right: the two white halves"
    r,h=357,35; a=math.sqrt(r*r-h*h); q=math.sqrt(.5); P=lambda u,v:(500+(u-v)*q,500+(u+v)*q); o=''
    for e in(1,-1): A,Bb=P(-a,e*h),P(a,e*h); o+=f"M{A[0]:.0f} {A[1]:.0f}L{Bb[0]:.0f} {Bb[1]:.0f}A{r} {r} 0 0 {1 if e>0 else 0} {A[0]:.0f} {A[1]:.0f}z"
    return o
D_SHAPES=dshapes()
SLASH={c for c in PICS if re.match(r'P\.(103|104|105|106|107|108|109|110|111|112|113|114|123|124|128|136|137|138|139|140)',c)}
NOALIGN={'I.418','DP.133','DP.134','DP.135','DP.127a','DP.127b','DP.127c','P.127b','P.127c','I.437'}
def plug(r):
    "a hole left for the black figure is filled again: the figure lies on the field, so no ground shows round it"
    W,H=r['w'],r['h']; B=[l[1] for l in r['layers'] if l[0]=='black' and l[1]!='*']
    if not B or r['code'].startswith('DP'): return
    b=np.max([mask(p,W,H,10) for p in B],0)>.4
    for l in r['layers'][1:]:
        if l[0] not in('white','yellow','blue') or l[1].count('M')<2: continue
        keep=[]
        for u in re.findall(r'M[^M]*',l[1]):
            m=mask(u,W,H,10)>.4
            keep.append((u,m))
        gone=[m for u,m in keep if m.sum()>3 and b[m].mean()>.55 and m.mean()<.5]
        l[1]=''.join(u for u,m in keep if not any(m.sum() and (m&g).sum()>.9*m.sum() for g in gone)) # (with what stood inside the hole: the figure leaves its own windows open)
def make(c):
    if c.startswith(('R.E,9','R.E,10')): r=zone(c)
    elif c in PLAIN+list(SYM)+list(PANEL)+list(ROAD) or c.startswith(('I.444','I.445')) or c=='I.442': r=composed(c)
    elif c=='DP.134': r=V.vec('DP.135',Z[c])[0]; r.pop('_px'); r['code']=c; r['text']=texts(c)
    elif c=='R.307': r=erased('R.306'); r['code']=c; r['over']=[['red',bars(1000,1000,60,940,940,60,1,120,0)]]
    elif c in B: r=erased(c)
    else: r=V.vec(c,Z[c])[0]; r.pop('_px'); r['text']=[]
    r.pop('crop',None); r['layers']=[list(l) for l in r['layers']]
    if c=='DP.127c': r['over']=[['red',bars(r['w'],r['h'],-60,3140,3660,-40,3,40,10)]]
    if c.startswith('S.508'): r['layers']=[['white','*'],['black',rimpath(r['w'],r['h'],0,20)]]; r.pop('rim',None)
    if c=='I.418': r['layers']=[l for l in r['layers'] if not l[1].startswith('M10 10h') and l[0]!='x']; r.pop('rim',None)
    if r['shape']=='rect' and 'rim' in r: # the rim as M prints it
        q=r.pop('rim'); o={'white':(10,30),'black':(0,20)}[q[0]] if q[0] in('white','black') else None
        if o and c not in('P.127a',) and not c.startswith(('R.412x','R.412y')): r['layers'][-1]=[q[0],rimpath(r['w'],r['h'],*o)]
    align(c,r)
    if r['shape']=='disc' and r['layers'][0][0]=='red' and re.match(r'P\.(115|116|117|118|119|12[0-2]|127$|129)',c): r['layers'][1]=['white',disc(500,500,357)]
    if r['shape']=='tri' and r['layers'][0][0]=='red': # (the field whole: the black figure brings its own holes)
        for l in r['layers']:
            if l[0]=='yellow': l[1]='M465 97L837 744L93 744z'
    if c=='W.209': r['layers']=[['red','*'],['yellow','M465 97L837 744L93 744z'],['black','M411 443a54 54 0 0 1 108 0v192a54 54 0 0 1 -108 0z'],['red',disc(465,443,43)],['yellow',disc(465,539,43)],['tint',disc(465,635,43)]]
    if c=='P.106b': r['layers'].append(['black',rect(480,410,760,600)]); r['text']=[dict(t='2,5 t',f='gt1',h=100,s=1.,x=505,y=555,c='white',k='weight',q=1)]
    if c=='DP.127a': r['over']=[['black',''.join(bars(0,0,x-300,910,x+300,310,3,40,10) for x in(610,1812,3015))]]
    if c in('I.423a','I.423b'): # (page 325: the triangle 5.4 z to either side, 1.4 z under the top edge, its base 9.95 z)
        k=1.165; r['layers']=[['blue','*'],['white','M600 140L1140 995L60 995z']]+[[l[0],moved(l[1],k,600*(1-k),340-380*k)] for l in r['layers'] if l[0]=='black']+[['white',rimpath(1200,1200,10,30)]]
    plug(r)
    if r['shape']=='rect' and c!='P.127a': # (specks of the plate's own edge)
        for l in r['layers'][1:]:
            u=[p for p in re.findall(r'M[^M]*',l[1]) if len(re.findall(r'M[^M]*',l[1]))>2]
            if not u: continue
            keep=[]
            for p in u:
                m=mask(p,r['w'],r['h'],10)>.3; b=bbox(m) if m.any() else [0,0,0,0]; W,H=r['w']/10,r['h']/10
                if b[2]-b[0]<.9*W or b[3]-b[1]<6: 
                    if b[2]<=7 or b[3]<=6 or b[0]>=W-7 or b[1]>=H-6: continue
                keep.append(p)
            l[1]=''.join(keep)
        r['layers']=[l for l in r['layers'] if l[1]]
    if c=='W.220': t=r['text'][0]; t['h']=112; t['x'],t['y']=302,545
    return r
if __name__=='__main__':
    import multiprocessing as mp; mp.set_start_method('fork'); cv2.setNumThreads(1); C=sys.argv[1:] or list(PICS)
    try: O=json.load(open('faces.json'))
    except Exception: O={}
    def one(c):
        WARN.clear()
        try: r=make(c)
        except Exception as e: import traceback; return c,None,traceback.format_exc().strip().splitlines()[-3:]
        return c,r,list(WARN)+([MOVED[c]] if c in MOVED else [])
    with mp.Pool(6) as p:
        for c,r,w_ in p.imap_unordered(one,C):
            if r: O[c]=r
            if w_: print(c,*w_)
    json.dump(O,open('faces.json','w'),ensure_ascii=False,separators=(',',':')); print(len(O),sum(len(json.dumps(v)) for v in O.values()))
