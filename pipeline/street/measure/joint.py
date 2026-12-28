# one reconstruction out of all daylight photos of the street (round and flat, 2024-05 .. 2025-09), so that every date lies in one frame -> joint/ (COLMAP model, in the street's metres)
import sys,os; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
import json,shutil,time,collections,itertools,numpy as np,pycolmap
from concurrent.futures import ThreadPoolExecutor as T
from PIL import Image,ImageOps
from axis import X0,Y0,KX,KY
W=cfg.DIR/"joint"; IM=W/"im"; MK=W/"mask"; DB=W/"db.db"
def thin(L,k,step=4):  # k photos for every 4 m, day by day in turn (round days with most photos and newest flat days first), best quality first. 5 kept all signs and lost one lamp and one tree of 24; 3 or 4 lost signs
    B=collections.defaultdict(list); [B[round(p["a"]/step)].append(p) for p in L]; R=[]
    for q in B.values():
        D=collections.defaultdict(list); [D[p["pano"],p["date"]].append(p) for p in sorted(q,key=lambda p:-(p.get("q") or 0))]; o=[d for t in itertools.zip_longest(sorted((d for d in D if d[0]),key=lambda d:-len(D[d])),sorted((d for d in D if not d[0]),key=lambda d:d[1],reverse=True)) for d in t if d]; n=0
        while n<k and any(D.values()):
            for d in o:
                if D[d] and n<k: R.append(D[d].pop(0)); n+=1
    return R
def main():
    P=json.load(open("photos.json")); M={m["id"]:m for m in json.load(open("street_meta.json"))}; W.mkdir(exist_ok=True)
    if cfg.S.get("per",5) and len(P)>150: L0=len(P); P=thin(P,cfg.S.get("per",5)); print(L0,"photos,",len(P),"kept")
    def prep(p):
        im=Image.open(f"photos/{p['id']}.jpg"); g=np.asarray(im.convert("L").resize((64,48))); p["light"]=float(g[:32].mean())
        if p["light"]<75: return None
        d=IM/(("r" if p["pano"] else "f")+"_"+p["seq"][:12]); d.mkdir(parents=True,exist_ok=True); f=d/f"{p['id']}.jpg"
        im=ImageOps.exif_transpose(im).convert("RGB")
        if not p["pano"] and max(im.size)>2600: im.thumbnail((2600,2600))
        if p["pano"] and im.width>5120: im=im.resize((5120,2560),Image.LANCZOS)
        if not f.exists(): im.save(f,quality=93)
        w,h=im.size; m=np.full((h,w),255,np.uint8); m[int(h*(.80 if p["pano"] else .78)):]=0  # the camera's own car, dashboard or mount
        q=MK/f.relative_to(IM).parent; q.mkdir(parents=True,exist_ok=True); Image.fromarray(m).save(q/(f.name+".png")); p["name"]=str(f.relative_to(IM)); p["size"]=[w,h]; return p
    with T(cfg.CORES) as e: L=[p for p in e.map(prep,P) if p]
    json.dump(L,open(W/"used.json","w")); print(len(L),"daylight photos",sum(p["pano"] for p in L),"round",flush=True); t=time.time()
    by={}
    for p in L: by.setdefault((str(Path(p["name"]).parent),*p["size"]),[]).append(p)
    for (d,w,h),ps in by.items():
        ro=pycolmap.ImageReaderOptions(); ro.mask_path=MK; eo=pycolmap.FeatureExtractionOptions(); eo.sift.max_num_features=6000 if ps[0]["pano"] else 4000; eo.max_image_size=2560 if ps[0]["pano"] else 1300; eo.num_threads=3  # half size is enough to find the cameras (against full size: 4 cm in the middle), the pictures themselves stay whole for reading; (a large round photo takes about 1.5 GB per thread)
        if ps[0]["pano"]: ro.camera_model="EQUIRECTANGULAR"; ro.camera_params=f"{w},{h}"
        else:
            f=[M[p["id"]]["camera_parameters"][0] for p in ps if M[p["id"]].get("camera_parameters")]; f=float(np.median(f)) if f else .75
            ro.camera_model="OPENCV"; ro.camera_params=f"{f*max(w,h)},{f*max(w,h)},{w/2},{h/2},0,0,0,0"
        pycolmap.extract_features(DB,IM,image_names=[p["name"] for p in ps],camera_mode=pycolmap.CameraMode.SINGLE,reader_options=ro,extraction_options=eo)
    print("features",round(time.time()-t),"s",flush=True); t=time.time()
    # pairs: same drive within 25 m, other drives within 22 m, by the photos' known places
    x=np.array([[(M[p["id"]].get("computed_geometry") or M[p["id"]]["geometry"])["coordinates"] for p in L]])[0]; x=np.c_[(x[:,0]-X0)*KX,(x[:,1]-Y0)*KY]; pr=set()
    for i,p in enumerate(L):
        dd=np.hypot(*(x-x[i]).T); 
        for grp in (True,False):
            k=[j for j in np.argsort(dd) if j!=i and L[j]["pano"]==grp and dd[j]<30][:22 if grp else 18]; pr|={tuple(sorted((i,j))) for j in k}
        same=[j for j in np.argsort(abs(np.array([q["t"]-p["t"] for q in L]))) if j!=i and L[j]["seq"]==p["seq"]][:10]; pr|={tuple(sorted((i,j))) for j in same}
    (W/"pairs.txt").write_text("\n".join(f"{L[i]['name']} {L[j]['name']}" for i,j in sorted(pr))); print(len(pr),"pairs",flush=True)
    po=pycolmap.ImportedPairingOptions(); po.match_list_path=W/"pairs.txt"; mo=pycolmap.FeatureMatchingOptions(); mo.num_threads=cfg.CORES; pycolmap.match_image_pairs(DB,matching_options=mo,pairing_options=po); print("matching",round(time.time()-t),"s",flush=True); t=time.time()
    o=pycolmap.IncrementalPipelineOptions(); o.num_threads=cfg.CORES; o.mapper.num_threads=cfg.CORES; o.random_seed=1; o.mapper.random_seed=1; o.ba_global_function_tolerance=1e-6; (W/"sparse").mkdir(exist_ok=True); R=pycolmap.incremental_mapping(DB,IM,W/"sparse",o)
    for k,r in R.items(): print(k,r.num_reg_images(),"photos",len(r.points3D),"points",round(r.compute_mean_reprojection_error(),2),"px")
    print("mapping",round(time.time()-t),"s")
main()
