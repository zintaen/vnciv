# the open detector (Grounding DINO base, Apache 2.0) in one place: find(picture, words, limit) -> [(label, score, x0, y0, x1, y1)]
import warnings; warnings.filterwarnings("ignore")
import torch,cfg; from transformers import AutoProcessor,AutoModelForZeroShotObjectDetection as Z
G=cfg.MODELS/"grounding-dino-base"; dev="mps" if torch.backends.mps.is_available() else "cpu"; pr=AutoProcessor.from_pretrained(G,local_files_only=True); mo=Z.from_pretrained(G,local_files_only=True).to(dev).eval()
def find(I,words,lim,size=640):
    q=pr(images=I,text=words,return_tensors="pt",size=dict(shortest_edge=size,longest_edge=size)).to(dev)
    with torch.no_grad(): r=mo(**q)
    r=pr.post_process_grounded_object_detection(r,q.input_ids,threshold=lim,text_threshold=lim*.8,target_sizes=[I.size[::-1]])[0]; return [(l,round(float(s),3),*[round(float(v),1) for v in b]) for l,s,b in zip(r.get("text_labels",r["labels"]),r["scores"],r["boxes"])]
