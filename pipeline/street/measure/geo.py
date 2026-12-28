# cameras of the joint reconstruction and the street's frame. World: x east, y north, z up (metres, axis.py's origin); a = metres along the street, o = metres to its left.
import sys,os,json,math,numpy as np
from pathlib import Path
H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
from axis import ao,A,U,CUM,X0,Y0,KX,KY
def xy(a,o):  # inverse of axis.ao (in the bends the inner side overlaps a little)
    a=np.atleast_1d(np.asarray(a,float)); o=np.asarray(o,float); i=np.clip(np.searchsorted(CUM,a,side="right")-1,0,len(U)-1); p=A[i]+U[i]*(a-CUM[i])[:,None]
    return p+np.c_[-U[i][:,1],U[i][:,0]]*(o*np.ones(len(a)))[:,None]
def view_rays(yaw,pitch,fov,w,h):  # rays (camera frame: x right, y down, z ahead) of a flat view cut out of a round photo
    f=w/2/math.tan(math.radians(fov/2)); u,v=np.meshgrid(np.arange(w)+.5-w/2,np.arange(h)+.5-h/2); d=np.stack([u,v,np.full(u.shape,f)],-1); p,y=math.radians(pitch),math.radians(yaw)
    Rx=np.array([[1,0,0],[0,math.cos(p),-math.sin(p)],[0,math.sin(p),math.cos(p)]]); Ry=np.array([[math.cos(y),0,math.sin(y)],[0,1,0],[-math.sin(y),0,math.cos(y)]]); return d@(Ry@Rx).T
def pano_px(d,w,h): return (np.arctan2(d[...,0],d[...,2])/2/math.pi+.5)*w,(np.arctan2(d[...,1],np.hypot(d[...,0],d[...,2]))/math.pi+.5)*h
def bil(im,x,y,wrap=False):  # bilinear
    h,w=im.shape[:2]; x=x-.5; y=np.clip(y-.5,0,h-1.001); x0=np.floor(x).astype(int); y0=y.astype(int); fx=(x-x0)[...,None]; fy=(y-y0)[...,None]
    c=(lambda i:i%w) if wrap else (lambda i:np.clip(i,0,w-1)); a,b=c(x0),c(x0+1); q=im.astype(np.float32); return ((q[y0,a]*(1-fx)+q[y0,b]*fx)*(1-fy)+(q[y0+1,a]*(1-fx)+q[y0+1,b]*fx)*fy).clip(0,255).astype(np.uint8)
def sample(im,d): return bil(im,*pano_px(d,im.shape[1],im.shape[0]),wrap=True)
class Cam:
    def __init__(s,**k): s.__dict__.update(k)
    def cam(s,X): return (np.asarray(X,float)-s.C)@s.R.T          # world -> camera
    def px(s,X):                                                    # world -> pixel, and whether it is in front
        c=s.cam(X)
        if s.pano: x,y=pano_px(c,s.w,s.h); return x,y,np.ones(x.shape,bool)
        fx,fy,cx,cy,k1,k2,p1,p2=s.p; z=np.where(c[...,2]>1e-6,c[...,2],np.nan); u,v=c[...,0]/z,c[...,1]/z; r=u*u+v*v; k=1+k1*r+k2*r*r
        x=fx*(u*k+2*p1*u*v+p2*(r+2*u*u))+cx; y=fy*(v*k+2*p2*u*v+p1*(r+2*v*v))+cy; return x,y,(c[...,2]>.1)&(r<1.6)&(x>=0)&(x<s.w)&(y>=0)&(y<s.h)
    def ray(s,x,y):                                                 # pixel -> unit ray in the world
        x,y=np.asarray(x,float),np.asarray(y,float)
        if s.pano: lo,la=(x/s.w-.5)*2*math.pi,(y/s.h-.5)*math.pi; d=np.stack([np.sin(lo)*np.cos(la),np.sin(la),np.cos(lo)*np.cos(la)],-1)
        else:
            fx,fy,cx,cy,k1,k2,p1,p2=s.p; u0,v0=(x-cx)/fx,(y-cy)/fy; u,v=u0,v0
            for _ in range(12): r=u*u+v*v; k=1+k1*r+k2*r*r; u,v=(u0-2*p1*u*v-p2*(r+2*u*u))/k,(v0-2*p2*u*v-p1*(r+2*v*v))/k
            d=np.stack([u,v,np.ones_like(u)],-1); d/=np.linalg.norm(d,axis=-1,keepdims=True)
        return d@s.R
def cams(new=False):  # new: with the later photos of add_photos.py too, placed on 30 known points or more (then 0.2 m and 0.6 degrees off in nine of ten)
    f=cfg.DIR/"joint/cams_new.json"; N=[c for c in json.load(open(f)) if c["n"]>=30] if new and f.exists() else []
    return {c["id"]:Cam(**{**c,"R":np.array(c["R"]),"C":np.array(c["C"])}) for c in json.load(open(cfg.DIR/"joint/cams.json"))+N}
if __name__=="__main__":
    a=np.array([5,60,130,200.]); o=np.array([-3,2,-6,1.]); q=xy(a,o); b,c=ao(*q.T); assert abs(b-a).max()<1e-6 and abs(c-o).max()<1e-6
    R=np.linalg.qr(np.random.default_rng(1).normal(size=(3,3)))[0]; R*=np.linalg.det(R); C=np.array([1.,2,3])
    for k in (Cam(pano=True,w=4096,h=2048,R=R,C=C),Cam(pano=False,w=2000,h=1500,R=R,C=C,p=[1500,1500,1000,750,.1,-.05,.001,-.001])):
        d=k.ray([700.,1300],[500.,900]); x,y,_=k.px(C+d*7); assert abs(x-[700,1300]).max()<.01 and abs(y-[500,900]).max()<.01
    print("ok")
