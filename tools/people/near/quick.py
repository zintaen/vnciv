"""Quick shaded look at dump.mjs's parts, no graphics card: python quick.py IN.json OUT.jpg 'yaw,y0,y1' ... (one view each; yaw 0 = from the front)"""
import sys,json,numpy as np
from PIL import Image
D=json.load(open(sys.argv[1])); C=dict(tunic=(150,195,215),panels=(150,195,215),silk=(225,222,210)); S=900; ims=[]
for v in sys.argv[3:]:
    yaw,y0,y1=map(float,v.split(",")[:3]); cx=float(v.split(",")[3]) if v.count(",")>2 else 0; a=np.radians(yaw); k=S/(y1-y0); Z=np.full((S,S),-9.); I=np.full((S,S,3),(200,205,210),float)
    for p in D:
        P=np.array(p["P"]).reshape(-1,3); F=np.array(p["I"]).reshape(-1,3); X=P[:,0]*np.cos(a)-P[:,2]*np.sin(a); d=P[:,2]*np.cos(a)+P[:,0]*np.sin(a); Q=np.c_[(X-cx)*k+S/2,(y1-P[:,1])*k,d]; g,w=np.unique(P.round(5),axis=0,return_inverse=True); w=w.ravel()
        fn=np.cross(P[F[:,1]]-P[F[:,0]],P[F[:,2]]-P[F[:,0]]); N=np.zeros_like(g); [np.add.at(N,w[F[:,j]],fn) for j in range(3)]; N=(N/np.maximum(np.linalg.norm(N,axis=1),1e-12)[:,None])[w]; N=np.c_[N[:,0]*np.cos(a)-N[:,2]*np.sin(a),N[:,1],N[:,2]*np.cos(a)+N[:,0]*np.sin(a)]; c=np.array(C.get(p["n"],(205,160,130)),float)
        for t in F:
            q=Q[t]; lo=np.maximum(np.floor(q[:,:2].min(0)),0).astype(int); hi=np.minimum(np.ceil(q[:,:2].max(0)),S-1).astype(int)
            if (hi<lo).any(): continue
            x,y=np.meshgrid(np.arange(lo[0],hi[0]+1),np.arange(lo[1],hi[1]+1)); e1,e2=q[1]-q[0],q[2]-q[0]; det=e1[0]*e2[1]-e1[1]*e2[0]
            if abs(det)<1e-9: continue
            u=((x-q[0,0])*e2[1]-(y-q[0,1])*e2[0])/det; o=((y-q[0,1])*e1[0]-(x-q[0,0])*e1[1])/det; z=q[0,2]+u*e1[2]+o*e2[2]; ok=(u>=-1e-6)&(o>=-1e-6)&(u+o<=1+1e-6)&(z>Z[y,x])
            if not ok.any(): continue
            n=N[t[0]]*(1-u-o)[...,None]+N[t[1]]*u[...,None]+N[t[2]]*o[...,None]; back=(det>0); l=(n@np.array([.55,.55,.63])).clip(0,1)*.75+.25; l=l*(.35 if back else 1); Z[y[ok],x[ok]]=z[ok]; I[y[ok],x[ok]]=(c*l[...,None])[ok]
    ims.append(I)
Image.fromarray(np.hstack(ims).clip(0,255).astype("u1")).save(sys.argv[2],quality=90)
