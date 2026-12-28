# true "up" along the street from the upright edges of the buildings (line segments of the round photos that meet in one vertical direction) -> joint/up.json: tilt of the reconstruction along and across, every 10 m
import sys,os; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
import json,math,numpy as np,cv2
from flat import pickcams,photo
from geo import CUM,U,sample
from concurrent.futures import ThreadPoolExecutor as T
def segs(c):  # edges near the vertical in 8 level views; each gives the normal of the plane through it and the camera, in the world
    im=photo(c.name); N=[]; i=min(max(np.searchsorted(CUM,c.a)-1,0),len(U)-1); S=700; f=S/2/math.tan(math.radians(35)); u,v=np.meshgrid(np.arange(S)+.5-S/2,np.arange(S)+.5-S/2); pit=math.radians(18)
    for k in range(8):
        az=math.atan2(U[i][1],U[i][0])+k*math.pi/4; fw=np.array([math.cos(az)*math.cos(pit),math.sin(az)*math.cos(pit),math.sin(pit)]); r=np.array([math.sin(az),-math.cos(az),0]); up=np.cross(r,fw); w=lambda x,y:x*r-y*up+f*fw
        g=cv2.cvtColor(sample(im,(u[...,None]*r-v[...,None]*up+f*fw)@c.R.T),cv2.COLOR_RGB2GRAY); L=cv2.createLineSegmentDetector().detect(g)[0]
        for x0,y0,x1,y1 in ([] if L is None else L.reshape(-1,4)):
            l=math.hypot(x1-x0,y1-y0)
            if l<45: continue
            n=np.cross(w(x0-S/2,y0-S/2),w(x1-S/2,y1-S/2)); n/=np.linalg.norm(n)
            if abs(n[2])<.12: N.append((*n,l,i))
    return N
def segsflat(c):  # the same out of a flat photo: its own lines, put through the lens
    im=photo(c.name); g=cv2.cvtColor(im,cv2.COLOR_RGB2GRAY); q=1000/max(g.shape); g=cv2.resize(g,None,fx=q,fy=q,interpolation=cv2.INTER_AREA); L=cv2.createLineSegmentDetector().detect(g[:int(g.shape[0]*.75)])[0]; N=[]; i=min(max(np.searchsorted(CUM,c.a)-1,0),len(U)-1)
    for x0,y0,x1,y1 in ([] if L is None else L.reshape(-1,4)):
        l=math.hypot(x1-x0,y1-y0)
        if l<40 or abs(x1-x0)>.35*abs(y1-y0): continue
        n=np.cross(c.ray(x0/q,y0/q),c.ray(x1/q,y1/q)); n=n/np.linalg.norm(n)
        if abs(n[2])<LEAN: N.append((*n,l,i))
    return N
LEAN=.12
def fit(N,it=30):  # up vector u=(tx,ty,1) with n.u = 0 for most edges
    A,b,w=N[:,:2],-N[:,2],N[:,3]; best=None
    g=np.linspace(*((-.05,.05,41) if not FLAT else (-.12,.12,61))); tx,ty=np.meshgrid(g,g); r=abs(tx.ravel()[:,None]*A[:,0]+ty.ravel()[:,None]*A[:,1]-b); s=((r<.004)*w).sum(1); k=s.argmax(); t=np.array([tx.ravel()[k],ty.ravel()[k]])
    for _ in range(it):
        r=A@t-b; q=w/(1+(r/.004)**2)**2; t=np.linalg.lstsq(A*np.sqrt(q)[:,None],b*np.sqrt(q),rcond=None)[0]
    k=abs(A@t-b)<.006; C=np.linalg.inv((A*w[:,None]/w.mean()).T@A)*(.004**2); return t,k.mean(),len(N),np.sqrt(np.diag(C))
def main():
    cs=sorted(pickcams(pano=True,dates=(cfg.day(),)*2),key=lambda c:c.a); global FLAT,LEAN; FLAT=not cs[0].pano
    if FLAT: LEAN=.2; cs=sorted(pickcams(),key=lambda c:c.a)  # no day has enough alone
    with T(3) as e: S=list(e.map(lambda c:(segs if c.pano else segsflat)(c),cs))
    out=[]
    for m in np.arange(15,CUM[-1]-4,10):
        n=[(*s[:4],) for c,q in zip(cs,S) if abs(c.a-m)<12 for s in q]; i=min(max(np.searchsorted(CUM,m)-1,0),len(U)-1); t=U[i]; q=np.array([-t[1],t[0]])
        if len(n)<100: continue
        u,k,l,e=fit(np.array(n)); out.append(dict(a=float(m),along=float(u@t),across=float(u@q),share=float(k),n=l)); print(f"a {m:.0f}: up leans {u@t*100:+.2f} % along, {u@q*100:+.2f} % across ({l} edges, {k*100:.0f} % agree)",flush=True)
    json.dump(out,open("joint/up.json","w"))
main()
