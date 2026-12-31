"""The sleeves' baked creases (elbow, armpit) kept soft: python calmsleeve.py RAWDIR OUTDIR. At the elbow the fall left folds that ended in one hard line, a ring round the arm. Seams, cuffs and the yarn stay."""
import sys,numpy as np,cv2
I,O=sys.argv[1:3]; z=np.load("g/aodai0.npz",allow_pickle=True); W,H=2048,1664; M=np.zeros((H,W),"u1"); uv=z["uv"]; F=z["F"][z["pc"][z["F"][:,0]]>1]
for t in F: cv2.fillConvexPoly(M,np.round(np.c_[uv[t,0]*W,H-uv[t,1]*H]).astype(np.int32),1)
d=cv2.distanceTransform(M,cv2.DIST_L2,5); w=np.clip((d-7)/8,0,1)[...,None]; w=w*w*(3-2*w); m=(d>5).astype("f4")
def G(v,s): q=cv2.GaussianBlur(m,(0,0),s); return cv2.GaussianBlur(v*m[...,None],(0,0),s).reshape(H,W,-1)/np.maximum(q,1e-3)[...,None]
for n,k in (("-h",(.16,.40)),("",(.3,.5)),("-2",None)):
    v=cv2.imread(f"{I}/near-tunic{n}.jpg").astype("f4")
    if k: fine=v-G(v,1.3); mid=G(v,1.3); low=G(v,11.); flat=np.median(v[d>9],0); v=v*(1-w)+w*(flat+(low-flat)*k[1]+(mid-low)*k[0]+fine)
    cv2.imwrite(f"{O}/near-tunic{n}.jpg",v.round().clip(0,255).astype("u1"),[cv2.IMWRITE_JPEG_QUALITY,90]+([cv2.IMWRITE_JPEG_SAMPLING_FACTOR,cv2.IMWRITE_JPEG_SAMPLING_FACTOR_444] if n=="-h" else []))
