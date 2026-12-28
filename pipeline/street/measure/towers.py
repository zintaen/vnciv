# upward views with height rungs on a wall plane: towers.py OUT aim_a aim_o aim_z fov  a0 a1 o z0 z1 dz  cam_a...  -> where the roof meets the same rung from every camera, the plane is right
import sys,os,math; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
import numpy as np; from flat import allcams,photo,F; from geo import xy,bil; from axis import ao; from PIL import Image,ImageDraw
def view(c,aim,fov,W=640,Hh=900):
    d=aim-c.C; z=d/np.linalg.norm(d); x=np.cross(z,[0,0,1]); x/=np.linalg.norm(x); y=np.cross(z,x); f=W/2/math.tan(math.radians(fov)/2); R=np.array([x,y,z])
    u,v=np.meshgrid(np.arange(W)-W/2,np.arange(Hh)-Hh/2); D=u[...,None]*x+v[...,None]*y+f*z; px,py,ok=c.px(c.C+D/np.linalg.norm(D,axis=-1,keepdims=True)*30); p=bil(photo(c.name),np.nan_to_num(px),np.nan_to_num(py),c.pano); p[~ok]=20
    def to(X): q=(np.asarray(X,float)-c.C)@R.T; return (q[...,0]/q[...,2]*f+W/2,q[...,1]/q[...,2]*f+Hh/2,q[...,2]>0)
    return Image.fromarray(p),to
if __name__=="__main__":
    out=sys.argv[1]; v=[float(t) for t in sys.argv[2:]]; aa,oo,az,fov,a0,a1,o,z0,z1,dz=v[:10]; P=[c for c in allcams() if c.pano]; I=[]
    for ca in v[10:]:
        c=min(P,key=lambda c:abs(ao([c.C[0]],[c.C[1]])[0][0]-ca)+(0 if c.date==cfg.day() else 3)); a,b=ao([c.C[0]],[c.C[1]]); im,to=view(c,np.r_[xy(aa,oo)[0],az],fov); g=ImageDraw.Draw(im)
        for z in np.arange(z0,z1+.1,dz):
            X,Y,ok=to(np.array([np.r_[xy(t,o)[0],z] for t in np.linspace(a0,a1,8)]))
            if ok.all(): g.line([(float(p),float(q)) for p,q in zip(X,Y)],fill=(255,40,200),width=1); g.text((float(X[-1])+3,float(Y[-1])-8),f"{z:g}",fill=(255,255,0),font=F(15),stroke_width=2,stroke_fill=(0,0,0))
        g.text((4,4),f"cam a {a[0]:.1f} o {b[0]:.1f} z {c.C[2]:.1f} {c.date}",fill=(255,255,0),font=F(16),stroke_width=2,stroke_fill=(0,0,0)); I.append(im)
    O=Image.new("RGB",(sum(i.width for i in I),900)); x=0
    for i in I: O.paste(i,(x,0)); x+=i.width
    O.save(out,quality=88)
