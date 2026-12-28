# the frame the game draws the street in (port of web/js/ext/game/measured/frame.js: the normal turns over 8 m on both sides of a bend) -> put(x,y): world metres of axis.py -> (a,o) of the game
import sys,os; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
import math,numpy as np
from axis import A,X0,Y0,KX,KY
kx,ky=KX,KY; BEND=8  # (the game's frame is true metres since 2026-12-24; before that it was a sphere)
to=lambda x,y:(np.asarray(x,float)/KX*kx,np.asarray(y,float)/KY*ky); P=np.c_[to(A[:,0],A[:,1])]; P=np.c_[np.round(A[:,0]/KX+X0,7)-X0,np.round(A[:,1]/KY+Y0,7)-Y0]*[kx,ky]
D=np.diff(P,axis=0); L=np.hypot(*D.T); U=D/L[:,None]; C=np.r_[0,np.cumsum(L)]; S=[]
def put_(a,x,y,tx,ty): n=math.hypot(tx,ty); S.append((a,x,y,-ty/n,tx/n))
put_(0,*P[0],*U[0])
for i in range(1,len(P)-1):
    r=min(BEND,L[i-1]*.49,L[i]*.49); p,q=U[i-1],U[i]
    for k in range(9): t=k/8; u=(1-t)**2*r; v=t*t*r; put_(C[i]-r+2*r*t,*(P[i]-p*u+q*v),*(p*(1-t)+q*t))
put_(C[-1],*P[-1],*U[-1]); S=np.array(S)
def at(a,o):  # game (a,o) -> game metres
    i=int(np.clip(np.searchsorted(S[:,0],a,side="right")-1,0,len(S)-2)); p,q=S[i],S[i+1]; t=(a-p[0])/(q[0]-p[0]); v=p+(q-p)*t; return v[1:3]+v[3:5]*o
def _inv(x,y):  # nearest of a fine scan, then exact by bisection on the sign of the along-street miss
    def miss(a): i=int(np.clip(np.searchsorted(S[:,0],a,side="right")-1,0,len(S)-2)); p,q=S[i],S[i+1]; v=p+(q-p)*(a-p[0])/(q[0]-p[0]); n=v[3:5]/np.hypot(*v[3:5]); d=np.array([x,y])-v[1:3]; return d[0]*n[1]-d[1]*n[0],(d@n)/np.hypot(*v[3:5])
    G=np.arange(-30,C[-1]+30,.5); M=[miss(a) for a in G]; best=(0,1e9)
    for a,(m0,o0),(m1,o1) in zip(G,M,M[1:]):
        if (m0>0)!=(m1>0) and min(abs(o0),abs(o1))<abs(best[1])+1:
            lo,hi=a,a+.5
            for _ in range(24):
                k=(lo+hi)/2
                if (miss(k)[0]>0)==(m0>0): lo=k
                else: hi=k
            o=miss(lo)[1]
            if abs(o)<abs(best[1]): best=(lo,o)
    return best
def put(x,y): return _inv(*map(float,to(x,y)))
LEN=float(C[-1])
if __name__=="__main__":
    for a,o in [(5,3),(50,-9),(150,-8),(153,-15),(152,4),(200,9),(233,-8)]: b=_inv(*at(a,o)); assert abs(b[0]-a)<.01 and abs(b[1]-o)<.01,(a,o,b)
    from geo import xy
    print("ok, length",round(LEN,2)); [print((a,o),"->",tuple(round(v,2) for v in put(*xy(a,o)[0]))) for a,o in [(10,-9),(50,9),(100,-9),(145,-8),(150,-8),(150,-13),(156,-8),(160,-9),(200,-9),(235,0)]]
