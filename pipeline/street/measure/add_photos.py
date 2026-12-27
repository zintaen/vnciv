# newer photos into a finished reconstruction, which itself stays as it is: features -> matches with the placed photos around -> pose from the known points -> joint/cams_new.json (same form as cams.json, with n = points, err = px, gps = metres from the place the phone gave)
# add_photos.py LIST.json [cores]   LIST: [{id, file, date, seq, a, o, pano?, focal?}]      add_photos.py --try 40 [cores]: photos that are placed already, asked again without their own drive
import sys,os; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
import json,shutil,time,collections,numpy as np,pycolmap
from PIL import Image,ImageOps
from geo import xy; from axis import ao
W=cfg.DIR/"joint"; IM=W/"im_new"; MK=W/"mask_new"; DB=W/"new.db"; TRY=sys.argv[1]=="--try"; N=int(sys.argv[2+TRY]) if len(sys.argv)>2+TRY else cfg.CORES
if not DB.exists(): shutil.copy(W/"db.db",DB)
R=max((pycolmap.Reconstruction(p) for p in sorted((W/"sparse").iterdir()) if (p/"images.bin").exists()),key=lambda r:r.num_reg_images())
P=dict(zip(R.points3D.keys(),np.load(W/"pts.npz")["P"])); assert len(P)==len(R.points3D)  # (georef.py keeps their order)
O=json.load(open(W/"cams.json")); OC=np.array([c["C"][:2] for c in O]); BY={i.name:i for i in R.images.values()}
if TRY: r=np.random.default_rng(3); L=[dict(id="try-"+O[i]["id"],file=str(W/"im"/O[i]["name"]),date=O[i]["date"],seq=O[i]["seq"],pano=O[i]["pano"],p=O[i]["p"],C=O[i]["C"],R=O[i]["R"],**dict(zip("ao",(float(v[0]) for v in ao([O[i]["C"][0]],[O[i]["C"][1]]))))) for i in r.permutation([i for i,c in enumerate(O) if not c["pano"]])[:int(sys.argv[2])]]
else: L=json.load(open(sys.argv[1]))
def prep(p):
    f=IM/(p["seq"][:12]+("r" if p.get("pano") else ""))/f"{p['id']}.jpg"; f.parent.mkdir(parents=True,exist_ok=True); im=ImageOps.exif_transpose(Image.open(p["file"])).convert("RGB"); p["light"]=float(np.asarray(im.convert("L").resize((64,48)))[:32].mean())
    if p["light"]<30: return
    if max(im.size)>(5120 if p.get("pano") else 2600): im.thumbnail((5120,2560) if p.get("pano") else (2600,2600))
    if not f.exists(): im.save(f,quality=93)
    w,h=im.size; m=np.full((h,w),255,np.uint8); m[int(h*(.8 if p.get("pano") else .78)):]=0; q=MK/f.relative_to(IM).parent; q.mkdir(parents=True,exist_ok=True); Image.fromarray(m).save(q/(f.name+".png")); p["name"]=str(f.relative_to(IM)); p["size"]=[w,h]; return p
t=time.time(); n0=len(L); L=[p for p in map(prep,L) if p]; print(n0,"photos,",len(L),"with light")
db=pycolmap.Database.open(DB); had={i.name for i in db.read_all_images()}; db.close()
by=collections.defaultdict(list)
for p in L:
    if p["name"] not in had: by[p["name"].split("/")[0],*p["size"],bool(p.get("pano"))].append(p)
for (d,w,h,pano),ps in by.items():
    ro=pycolmap.ImageReaderOptions(); ro.mask_path=MK; eo=pycolmap.FeatureExtractionOptions(); eo.sift.max_num_features=6000 if pano else 4000; eo.max_image_size=2560 if pano else 1300; eo.num_threads=N; f=np.median([p.get("focal") or .75 for p in ps])*max(w,h)
    ro.camera_model,ro.camera_params=("EQUIRECTANGULAR",f"{w},{h}") if pano else ("OPENCV",",".join(map(str,ps[0]["p"] if TRY else (f,f,w/2,h/2,0,0,0,0))))
    pycolmap.extract_features(DB,IM,image_names=[p["name"] for p in ps],camera_mode=pycolmap.CameraMode.SINGLE,reader_options=ro,extraction_options=eo)
print("features",round(time.time()-t),"s",flush=True); PR={}
for p in L:
    x=xy(p["a"],p["o"])[0]; d=np.hypot(*(OC-x).T); PR[p["id"]]=[O[i]["name"] for i in np.argsort(d) if d[i]<45 and not (TRY and O[i]["seq"][:12]==p["seq"][:12])][:30]
(W/"pairs_new.txt").write_text("\n".join(f"{p['name']} {q}" for p in L for q in PR[p["id"]])); po=pycolmap.ImportedPairingOptions(); po.match_list_path=W/"pairs_new.txt"; mo=pycolmap.FeatureMatchingOptions(); mo.num_threads=N; pycolmap.match_image_pairs(DB,matching_options=mo,pairing_options=po); print("matching",round(time.time()-t),"s",flush=True)
db=pycolmap.Database.open(DB); ID={i.name:i for i in db.read_all_images()}; out,bad=[],collections.Counter()
for p in L:
    i=ID[p["name"]]; k=db.read_keypoints(i.image_id)[:,:2]; V=collections.defaultdict(collections.Counter)
    for q in PR[p["id"]]:
        j=ID[q]; g=db.read_two_view_geometry(i.image_id,j.image_id); pts=BY[q].points2D
        for a,b in (g.inlier_matches if g is not None and g.inlier_matches is not None else ()):
            if b<len(pts) and pts[int(b)].has_point3D(): V[int(a)][pts[int(b)].point3D_id]+=1
    K=[(a,c.most_common(1)[0][0]) for a,c in V.items()]
    if len(K)<15: bad["fewer than 15 known points"]+=1; continue
    cam=db.read_camera(i.camera_id); eo=pycolmap.AbsolutePoseEstimationOptions(); eo.ransac.max_error=8; ro=pycolmap.AbsolutePoseRefinementOptions(); ro.refine_focal_length=not p.get("pano") and not TRY and len(K)>=40
    X2,X3=np.array([k[a] for a,_ in K],float),np.array([P[c] for _,c in K]); r=pycolmap.estimate_and_refine_absolute_pose(X2,X3,cam,eo,ro)
    if r is None or r["num_inliers"]<15: bad["no pose"]+=1; continue
    T=r["cam_from_world"]; RR=T.rotation.matrix(); C=-RR.T@T.translation; ok=np.asarray(r["inlier_mask"]); e=X3[ok]; a,o=ao([C[0]],[C[1]]); gps=float(np.hypot(a[0]-p["a"],o[0]-p["o"])); up=float(np.degrees(np.arccos(np.clip(-RR[1]@[0,0,1.],-1,1))))
    if gps>35 or up>35 or not .3<C[2]<6: bad["a place that cannot be"]+=1; continue
    px=np.array([cam.img_from_cam(RR@x+T.translation) for x in e]).reshape(-1,2); err=float(np.median(np.hypot(*(px-X2[ok]).T)))
    q=dict(id=p["id"],name="../im_new/"+p["name"],pano=bool(p.get("pano")),date=p["date"],seq=p["seq"][:12],light=p["light"],w=p["size"][0],h=p["size"][1],p=None if p.get("pano") else [float(v) for v in cam.params],R=RR.tolist(),C=C.tolist(),n=int(ok.sum()),err=round(err,2),gps=round(gps,1),a=round(float(a[0]),1),o=round(float(o[0]),1))
    if TRY: q["miss"]=float(np.linalg.norm(C-p["C"])); q["turn"]=float(np.degrees(np.arccos(np.clip((np.trace(RR@np.array(p["R"]).T)-1)/2,-1,1))))
    out.append(q)
print(len(out),"placed;",dict(bad),round(time.time()-t),"s")
if TRY:
    m=np.array([(q["n"],q["miss"],q["turn"]) for q in out])
    for lo,hi in((15,30),(30,60),(60,120),(120,9999)):
        s=m[(m[:,0]>=lo)&(m[:,0]<hi)]
        if len(s): print(f"{lo} points and more: {len(s)} photos, off 50/90 % {np.percentile(s[:,1],50):.2f} {np.percentile(s[:,1],90):.2f} m, turned {np.percentile(s[:,2],50):.2f} {np.percentile(s[:,2],90):.2f} degrees")
else: json.dump(out,open(W/"cams_new.json","w")); print(sorted(collections.Counter(q["date"] for q in out).items()))
