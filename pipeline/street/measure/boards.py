# a signboard cut out square-on from the photos that show it with the most pixels
import sys,os; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
import json,math,time,numpy as np
from flat import allcams,photo,F
from geo import xy,bil
from PIL import Image,ImageDraw
def views(P,n=5):  # P: 4 corners (lower left, lower right, upper right, upper left as seen from the street); cameras by pixels on the board, spread over the dates, newest first
    P=np.array(P); m=P.mean(0); wd,ht=np.linalg.norm(P[1]-P[0]),np.linalg.norm(P[3]-P[0]); N=np.cross(P[1]-P[0],P[3]-P[0]); N/=np.linalg.norm(N); G=np.array([P[0]*(1-u)*(1-v)+P[1]*u*(1-v)+P[2]*u*v+P[3]*(1-u)*v for u in(0,.25,.5,.75,1) for v in(0,.5,1)]); L=[]
    for c in allcams():
        d=c.C-m; r=np.linalg.norm(d)
        if r>28 or (d@N)/r<.16 or c.light<45: continue
        x,y,ok=c.px(G); ok=ok if c.pano else ok&(y<.78*c.h)
        if ok.mean()<.6: continue
        s=[]
        for e in((P[1]-P[0])/wd,(P[3]-P[0])/ht): X,Y,_=c.px(m+np.array([-.05,.05])[:,None]*e); s.append(min(math.hypot(X[1]-X[0],Y[1]-Y[0])/.1,900))
        if min(s)>8: L.append((min(s[0],s[1]*1.2)*ok.mean()*(.8 if c.pano else 1),c,*s))
    L.sort(key=lambda t:-t[0]); out=[]; cnt={}
    for q in L:
        k=q[1].date
        if cnt.get(k,0)<(2 if k==cfg.day() else 1): cnt[k]=cnt.get(k,0)+1; out.append(q)
    new=[q for q in out if q[1].date>="2025"][:n-2]; return new+[q for q in out if q[1].date<"2025"][:n-len(new)]
def crop(c,P,mx=.06,my=.18,W=900,cap=520):
    P=np.array(P); wd,ht=np.linalg.norm(P[1]-P[0]),np.linalg.norm(P[3]-P[0]); w=W; h=int(W*ht*(1+2*my)/(wd*(1+2*mx)))
    if h>cap: w=int(w*cap/h); h=cap
    U,V=np.meshgrid(np.linspace(-mx,1+mx,w),np.linspace(1+my,-my,h)); x,y,ok=c.px(P[0]+U[...,None]*(P[1]-P[0])+V[...,None]*(P[3]-P[0])); p=bil(photo(c.name),np.nan_to_num(x),np.nan_to_num(y),c.pano); p[~ok]=30; return Image.fromarray(p)
