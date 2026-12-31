# joint reconstruction -> the street's metres: scale, heading and place from the photos' GPS-based positions, "up" from the levelled round photos, then the road made level at z = 0 -> joint/cams.json, joint/pts.npz
import sys,os; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
import json,math,numpy as np,pycolmap
from axis import ao,CUM,X0,Y0,KX,KY
R=max((pycolmap.Reconstruction(p) for p in sorted(Path("joint/sparse").iterdir()) if (p/"images.bin").exists()),key=lambda r:r.num_reg_images())
L={p["name"]:p for p in json.load(open("joint/used.json"))}; M={m["id"]:m for m in json.load(open("street_meta.json"))}
I=[(L[i.name],i.cam_from_world().rotation.matrix(),i.projection_center(),i.camera) for i in R.images.values() if i.has_pose]
C=np.array([i[2] for i in I]); G=np.array([(M[i[0]["id"]].get("computed_geometry") or M[i[0]["id"]]["geometry"])["coordinates"] for i in I]); G=np.c_[(G[:,0]-X0)*KX,(G[:,1]-Y0)*KY]; pano=np.array([i[0]["pano"] for i in I]); FL=not pano.any()  # flat photos only: they stand in for the round ones
if FL: pano[:]=True
up=-np.mean([i[1][1] for i,p_ in zip(I,pano) if p_],0); up/=np.linalg.norm(up)
if FL: d=np.linalg.svd(C-C.mean(0),full_matrices=False)[2][0]; up-=(up@d)*d; up/=np.linalg.norm(up)  # a camera behind a windscreen looks a little down or up: the way it drove is taken as level (the middle of the city is)
e=np.linalg.svd(np.eye(3)-np.outer(up,up))[0][:,:2]; B=np.c_[e,np.cross(e[:,0],e[:,1])]
if B[:,2]@up<0: B=np.c_[e[:,1],e[:,0],-B[:,2]]  # (still right-handed, now with up on top)
q=C@B  # upright, still unscaled
def sim(a,b,w):  # 2D similarity a -> b
    w=w/w.sum(); ma,mb=w@a,w@b; x=(a-ma)[:,0]+1j*(a-ma)[:,1]; y=(b-mb)[:,0]+1j*(b-mb)[:,1]; s=(w*np.conj(x)*y).sum()/(w*abs(x)**2).sum(); return s,mb-np.array([(s*complex(*ma)).real,(s*complex(*ma)).imag])
w=np.where(pano,3.,1.)
for _ in range(50): s,t=sim(q[:,:2],G,w); z=s*(q[:,0]+1j*q[:,1]); r=np.hypot(z.real+t[0]-G[:,0],z.imag+t[1]-G[:,1]); w=np.where(pano,3.,1.)/(1+(r/1.5)**2)
sc=abs(s); th=np.angle(s); Rz=np.array([[math.cos(th),-math.sin(th),0],[math.sin(th),math.cos(th),0],[0,0,1]]); W=Rz@B.T  # world = sc*W@x + (t,0)
P=np.array([p.xyz for p in R.points3D.values()]); col=np.array([p.color for p in R.points3D.values()]); er=np.array([p.error for p in R.points3D.values()]); nv=np.array([p.track.length() for p in R.points3D.values()])
f=lambda x:sc*x@W.T+np.r_[t,0]
P=f(P); C=f(C); a,o=ao(P[:,0],P[:,1]); ca,co=ao(C[:,0],C[:,1])
print("scale",round(sc,4),"photos",len(I),"median distance to their GPS-based places",np.median(r).round(2),"m; round ones",np.median(r[pano]).round(2))
# the road: the lowest layer of points under the cars' way (every 5 m the low tenth; car bodies and kerbs lie above it), as one straight line along the street; its cross fall comes later from relief.py
zc=np.median(C[pano,2]); E=float(CUM[-1]); MD=E/2; k=(a>0)&(a<E)&(abs(o-np.median(co[pano]))<4.5)&(P[:,2]<zc-1.2)&(P[:,2]>zc-3.)&(nv>2); L5=[(m,np.percentile(q,10),len(q)) for m in np.arange(2.5,E,5) if len(q:=P[k&(abs(a-m)<2.5),2])>5]; L5=np.array(L5)
if FL and len(L5)<4:  # flat photos see little of the road: its floor below the way of the cameras, one height for the whole street (they all ride at about the same height)
    q=np.argsort(ca); h=P[:,2]-np.interp(a,ca[q],C[q,2]); m=(a>0)&(a<E)&(abs(o-np.median(co))<8)&(h<-.7)&(h>-2.6); 
    if m.sum()<40: sys.exit("too few road points under the cameras: the height of the street cannot be fixed")
    b=np.histogram(h[m],np.arange(-2.6,-.69,.1)); i=int(np.argmax(b[0]>=max(3,.15*b[0].max()))); fl=float(b[1][i])+.05; print(f"floor {-fl:.2f} m under the cameras, from {m.sum()} points"); L5=np.array([[x,np.interp(x,ca[q],C[q,2])+fl,9] for x in np.arange(2.5,E,5)])
if len(L5)<4: sys.exit("too few road points under the cameras: the height of the street cannot be fixed")
w=np.ones(len(L5))
for _ in range(50): c=np.polyfit(L5[:,0]-MD,L5[:,1],1,w=np.sqrt(w)); r=L5[:,1]-np.polyval(c,L5[:,0]-MD); w=1/(1+(r/.06)**2)**2
c=[c[1],c[0],0.]; use=abs(r)<.12; d=r; print("low layer in",len(L5),"stretches,",use.sum(),"agree")
if not (.9 if FL else 1.2)<np.median(C[pano,2])-c[0]<2.9: sys.exit(f"cameras {np.median(C[pano,2])-c[0]:.2f} m over the road: cannot be, look at the reconstruction")
print("road plane: %d points, slope along %+.2f %%, across %+.2f %%, spread %.3f m, cameras %.2f m up"%(use.sum(),c[1]*100,c[2]*100,d[use].std(),np.median(C[pano,2])-c[0]))
z0=c[0]; C[:,2]-=z0; P[:,2]-=z0; t=np.r_[t,-z0]
Rs=[i[1]@W.T for i in I]
if Path("joint/up.json").exists() and json.load(open("joint/up.json")):  # a short street has few places: the curve stays stiff. the strip is bowed: turn each stretch so that house edges stand upright (upright.py), heights then follow from the integral of the lean
    up_=json.load(open("joint/up.json")); from axis import A as AX,U,CUM as CU; ua=np.array([u["a"] for u in up_]); ix=np.clip(np.searchsorted(CU,ua)-1,0,len(U)-1); nn=np.c_[-U[:,1],U[:,0]]; lean=np.array([u["along"]*U[k]+u["across"]*nn[k] for u,k in zip(up_,ix)])
    from altitude import fall; al=fall([(i[0]["seq"],i[0]["date"],float(x),M[i[0]["id"]].get("altitude")) for i,x in zip(I,ca)],E); way=np.polyfit(ca[pano],C[pano,2],1)[0]+np.mean([u["along"] for u in up_])
    if al is not None and abs(al-way)>.006: print(f"the uprights make the street fall {way*100:+.2f} %, the cameras' own altitudes {al*100:+.2f} %: the altitudes are taken"); lean=lean+(al-way)*U[ix]
    ga=np.arange(-30,E+31,1.); cf=[np.polyfit((ua-MD)/100,lean[:,k],min(4,(len(ua)-1)//2)) for k in (0,1)]; gl=np.c_[[np.polyval(c,(np.clip(ga,10,E-5)-MD)/100) for c in cf]].T; gi=np.clip(np.searchsorted(CU,ga)-1,0,len(U)-1)
    print("lean fit leaves",np.round([np.std(lean[:,k]-np.polyval(cf[k],(ua-MD)/100))*100 for k in (0,1)],2),"%")
    dz=np.r_[0,np.cumsum((gl*U[gi]).sum(1)[:-1])]; dz-=np.interp(MD,ga,dz)
    def bend(X,za):  # X world points; za their a
        l=np.c_[np.interp(za,ga,gl[:,0]),np.interp(za,ga,gl[:,1])]; k=np.clip(np.searchsorted(CU,za)-1,0,len(U)-1); base=AX[k]+U[k]*(za-CU[k])[:,None]; d=X[:,:2]-base; along=(d*U[k]).sum(1)[:,None]*U[k]; h=X[:,2]+np.interp(za,ga,dz)
        return np.c_[X[:,:2]-l*h[:,None],h+(l*d).sum(1)],l
    P,_=bend(P,ao(P[:,0],P[:,1])[0]); C,l=bend(C,ao(C[:,0],C[:,1])[0])
    for n,(x,y) in enumerate(l):  # rotation that takes (x,y,1) upright
        u=np.array([x,y,1.])/math.sqrt(1+x*x+y*y); v=np.cross(u,[0,0,1.]); c_=u[2]; K=np.array([[0,-v[2],v[1]],[v[2],0,-v[0]],[-v[1],v[0],0]]); Rs[n]=Rs[n]@(np.eye(3)+K+K@K/(1+c_)).T
sh=json.load(open("joint/shift.json")) if Path("joint/shift.json").exists() else dict(x=0,y=0,z=0); D=np.r_[sh["x"],sh["y"],sh.get("z",0)]; C=C+D; P=P+D
def params(c): return [float(v) for v in c.params]
out=[dict(id=i[0]["id"],name=i[0]["name"],pano=i[0]["pano"],date=i[0]["date"],seq=i[0]["seq"][:12],light=i[0]["light"],w=i[3].width,h=i[3].height,p=None if i[0]["pano"] else params(i[3]),R=r.tolist(),C=c.tolist()) for i,c,r in zip(I,C,Rs)]
json.dump(out,open("joint/cams.json","w")); a,o=ao(P[:,0],P[:,1]); np.savez_compressed("joint/pts.npz",P=P,a=a,o=o,col=col,err=er,n=nv,seen=np.array([sorted({L[R.images[e.image_id].name]["date"] for e in p.track.elements})[-1] for p in R.points3D.values()]))
import collections; print(collections.Counter(x["date"] for x in out).most_common()); print(len(P),"points; reprojection",round(R.compute_mean_reprojection_error(),2),"px")
