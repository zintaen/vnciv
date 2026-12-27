# find street things in every daylight photo with an open detector (Grounding DINO base, Apache 2.0, run locally) -> joint/det.jsonl, one line a view, boxes in pixels of the whole photo
import sys,os; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
import json,math,time,numpy as np,torch
from PIL import Image
from transformers import AutoProcessor,AutoModelForZeroShotObjectDetection as Z
from geo import view_rays,sample,CUM; LEN=CUM[-1]
# bins, cabinets, hydrants, bollards were asked for once: no place came out of it, so they stay for the eye
WORDS=["street lamp. traffic light. traffic sign. pole. tree trunk.","manhole cover. drain grate. surveillance camera. street name sign. parking sign."]
G=cfg.MODELS/"grounding-dino-base"; dev="mps" if torch.backends.mps.is_available() else "cpu"
pr=AutoProcessor.from_pretrained(G,local_files_only=True); mo=Z.from_pretrained(G,local_files_only=True).to(dev).eval()
SZ,FOV=1000,75
def views(p):  # (tag, picture, function box -> spec) ; round photos give 4 views (45, 135, 225, 315 deg; 8 views found 2 trees and 1 lamp more on the trial street for twice the time), flat ones 2 halves
    im=np.asarray(Image.open(f"joint/im/{p['name']}"))
    if p["pano"]:
        for y in range(45,360,90): yield y,sample(im,view_rays(y,5,FOV,SZ,SZ)),None
    else:
        h,w=im.shape[:2]; hh=int(h*.8); s=hh if w>hh else w
        for k,x in enumerate((0,w-s)): yield k,im[:hh,x:x+s],x
def main():
    out=Path("joint/det.jsonl"); done={(d["id"],d["v"]) for d in map(json.loads,out.open())} if out.exists() else set(); L=json.load(open("joint/used.json")); t=time.time(); n=0
    L=[p for p in L if p["pano"] or (3<p["a"]<LEN-3 and abs(p["o"]-cfg.mid())<14)]; L.sort(key=lambda p:not p["pano"]); print(len(L),"photos",flush=True)
    with out.open("a") as f:
        for p in L:
            todo=[] if (p["id"],"end") in done else list(views(p))
            for v,im,x in todo:
                if (p["id"],v) in done: continue
                I=Image.fromarray(im); B=[]
                for w in WORDS:
                    q=pr(images=I,text=w,return_tensors="pt",size=dict(shortest_edge=640,longest_edge=640)).to(dev)
                    with torch.no_grad(): r=mo(**q)
                    r=pr.post_process_grounded_object_detection(r,q.input_ids,threshold=.27,text_threshold=.2,target_sizes=[I.size[::-1]])[0]
                    B+=[[l,round(float(s),3),*[round(float(c),1) for c in b]] for l,s,b in zip(r["text_labels"] if "text_labels" in r else r["labels"],r["scores"],r["boxes"])]
                f.write(json.dumps(dict(id=p["id"],v=v,x=x,size=list(I.size),box=B))+"\n"); f.flush(); n+=1
                if n%50==0: print(n,"views",round((time.time()-t)/n,2),"s each",flush=True)
    print("done",n,round(time.time()-t),"s")
main()
