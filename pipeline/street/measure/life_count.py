# moving things in every photo of the street, all dates and hours: vehicles, people, chairs found by a COCO detector (torchvision Faster R-CNN v2, BSD, local), put on the ground by the camera's pose -> joint/life.jsonl, one line a photo
# {id,day,h,wd,seq,light,seen:{zone:{cell of 5 m: metres seen}},it:[[kind,a,o,distance,colour]]}. No faces, no plates: only kind, place and one body colour are kept
import sys,os,json,math,time,collections,datetime as dt; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg; os.environ["TORCH_HOME"]=str(cfg.MODELS/"torchvision")
import numpy as np; from PIL import Image,ImageOps
from axis import ao,X0,Y0,KX,KY,CUM; from geo import Cam,cams,view_rays,sample,xy; from surface import ground_z,kl,kr
import cv2
KIND={1:"person",2:"bicycle",3:"car",4:"motorbike",6:"bus",8:"truck",28:"parasol",62:"chair"}; NEAR,FAR=2.,13.
ZONES=("foot_l","kerb_l","road","kerb_r","foot_r")
def zone(a,o):
    l,r=float(kl(a)),float(kr(a))
    if o>l+6.5 or o<r-6.5: return None
    return "foot_l" if o>l-.1 else "foot_r" if o<r+.1 else "kerb_l" if o>l-2.2 else "kerb_r" if o<r+2.2 else "road"
mid={"foot_l":lambda a:kl(a)+1.5,"kerb_l":lambda a:kl(a)-1.1,"road":lambda a:(kl(a)+kr(a))/2,"kerb_r":lambda a:kr(a)+1.1,"foot_r":lambda a:kr(a)-1.5}
def pose(m,w,h,J):  # the joint reconstruction's camera, else Mapillary's own (a metre or two off)
    if m["id"] in J: return J[m["id"]],True
    g=(m.get("computed_geometry") or {}).get("coordinates"); v=m.get("computed_rotation")
    if not g or not v: return None,False
    R=cv2.Rodrigues(np.array(v,float))[0]; x,y=(g[0]-X0)*KX,(g[1]-Y0)*KY; a,o=ao([x],[y]); z=float(ground_z(a,np.clip(o,kr(a),kl(a)))[0])+1.65; p=m.get("camera_parameters") or []
    f=(p[0] if p and p[0] else .75)*max(w,h); return Cam(pano=bool(m.get("is_pano")),w=w,h=h,R=R,C=np.array([x,y,z]),p=[f,f,w/2,h/2,0,0,0,0]),False
def colour(im,b):
    x0,y0,x1,y1=b; w,h=x1-x0,y1-y0; q=im[int(y0+.35*h):int(y0+.7*h)+1,int(x0+.25*w):int(x0+.75*w)+1].reshape(-1,3); return "#%02x%02x%02x"%tuple(int(v) for v in np.median(q,0)) if len(q) else None
def choose(M):  # one photo per 6 m of every drive and direction
    K={}
    for m in M:
        g=((m.get("computed_geometry") or m.get("geometry")) or {}).get("coordinates")
        if not g or not Path(f"photos/{m['id']}.jpg").exists(): continue
        a,o=(float(v[0]) for v in ao([(g[0]-X0)*KX],[(g[1]-Y0)*KY]))
        if 0<a<CUM[-1] and kr(a)-3<o<kl(a)+3: K.setdefault((m["sequence"],round(a/6),0 if m.get("is_pano") else round((m.get("computed_compass_angle") or 0)/90)%4),m)
    return list(K.values())
def main():
    import torch; from torchvision.models.detection import fasterrcnn_resnet50_fpn_v2 as F,FasterRCNN_ResNet50_FPN_V2_Weights as W
    M=json.load(open("street_meta.json")); extra=Path("sources/fresh/meta_more.json"); M+=json.load(open(extra)) if extra.exists() else []; L=choose(M); out=Path("joint/life.jsonl"); done={json.loads(l)["id"] for l in out.open()} if out.exists() else set(); dev="mps" if torch.backends.mps.is_available() else "cpu"; net=F(weights=W.COCO_V1,box_score_thresh=.5,min_size=720,max_size=1200).eval().to(dev); J=cams(); t=time.time(); n=0; print(len(L),"photos chosen",len(done),"done",flush=True)
    def det(im):
        with torch.no_grad(): r=net([torch.from_numpy(im.copy()).permute(2,0,1).float().div(255).to(dev)])[0]
        return [(KIND[int(l)],b) for l,b in zip(r["labels"].tolist(),r["boxes"].tolist()) if int(l) in KIND]
    with out.open("a") as f:
        for m in L:
            if m["id"] in done: continue
            im=ImageOps.exif_transpose(Image.open(f"photos/{m['id']}.jpg")).convert("RGB"); 
            if m.get("is_pano") and im.width>5120: im=im.resize((5120,2560))
            c,good=pose(m,im.width,im.height,J)
            if c is None: continue
            if good and (c.w!=im.width): im=im.resize((c.w,c.h))
            A=np.asarray(im); d=dt.datetime.fromtimestamp(m["captured_at"]/1000,dt.timezone(dt.timedelta(hours=7))); it=[]
            views=[(sample(A,view_rays(y,-12,95,900,900)),y) for y in (0,90,180,270)] if c.pano else [(A,None)]
            for v,y in views:
                if y is not None:  # sight line of a pixel of the cut
                    f0=450/math.tan(math.radians(47.5)); p_,t_=math.radians(-12),math.radians(y); Rx=np.array([[1,0,0],[0,math.cos(p_),-math.sin(p_)],[0,math.sin(p_),math.cos(p_)]]); Ry=np.array([[math.cos(t_),0,math.sin(t_)],[0,1,0],[-math.sin(t_),0,math.cos(t_)]]); ray=lambda x,yy:(np.array([x-450,yy-450,f0])/np.linalg.norm([x-450,yy-450,f0])@(Ry@Rx).T)@c.R
                    s=1; q=v
                else: s=max(1,max(v.shape[:2])/1400); q=np.asarray(im.resize((int(v.shape[1]/s),int(v.shape[0]/s)))); ray=lambda x,yy:c.ray(x*s,yy*s)
                hh,ww=q.shape[:2]
                for k,b in det(q):
                    if b[3]>hh-3: continue  # its foot is cut off
                    r=ray((b[0]+b[2])/2,b[3]); 
                    if r[2]>-.05: continue
                    a0,o0=ao([c.C[0]],[c.C[1]]); g=float(ground_z(np.clip(a0,0,CUM[-1]),np.clip(o0,kr(a0),kl(a0)))[0]); D=(g-c.C[2])/r[2]; p=c.C+r*D; dist=float(np.hypot(*(p-c.C)[:2]))
                    if not NEAR<dist<FAR: continue
                    a,o=(float(z[0]) for z in ao([p[0]],[p[1]])); bw=.35 if k in("car","bus","truck") else 0; p2=p[:2]+(p[:2]-c.C[:2])/dist*bw*2; a,o=(float(z[0]) for z in ao([p2[0]],[p2[1]])); it.append([k,round(a,1),round(o,1),round(dist,1),colour(q,b) if k in("car","motorbike","truck") else None])
            seen={}
            for z in ZONES:
                aa=np.arange(max(0,c_a:=float(ao([c.C[0]],[c.C[1]])[0][0])-FAR),min(CUM[-1],c_a+2*FAR),1.); 
                if not len(aa): continue
                P=np.c_[xy(aa,np.array([float(mid[z](a)) for a in aa])),ground_z(aa,np.array([float(mid[z](a)) for a in aa]))]; r=np.hypot(*(P[:,:2]-c.C[:2]).T); ok=(r>NEAR)&(r<FAR)&c.px(P)[2]; q=collections.Counter(int(a//5) for a in aa[ok]); seen[z]=dict(q)
            f.write(json.dumps(dict(id=m["id"],day=str(d.date()),h=round(d.hour+d.minute/60,2),wd=d.weekday(),seq=m["sequence"],good=good,pano=c.pano,light=int(A[:A.shape[0]//2:8,::8].mean()),seen=seen,it=it))+"\n"); f.flush(); n+=1
            if n%25==0: print(n,round((time.time()-t)/n,2),"s each",flush=True)
    print("done",n,round(time.time()-t),"s")
if __name__=="__main__": main()
