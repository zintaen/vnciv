# the road seen from above with the kerbs that were found (red left, blue right) and metre marks -> check/ground0.jpg ...; look at it before trusting kerbs
import sys,json; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
import numpy as np,cv2
Z=np.load("joint/auto_ground.npz"); p=np.ascontiguousarray(Z["p"][...,::-1]); c0=float(Z["c0"]); PX=.04; HW=p.shape[0]*PX/2; Y=lambda o:int((c0+HW-o)/PX)
for k,col in(("kl",(0,0,255)),("kr",(255,0,0))): cv2.polylines(p,[np.array([(int(a/PX),Y(o)) for a,o in cfg.S[k]])],False,col,4)
for a in range(0,int(p.shape[1]*PX),10): cv2.putText(p,str(a),(int(a/PX),24),0,.8,(0,255,255),2)
for o in range(int(c0-HW)+1,int(c0+HW),3): cv2.putText(p,f"o{o}",(4,Y(o)),0,.7,(0,255,0),2)
for i,x in enumerate(range(0,p.shape[1],2000)): cv2.imwrite(f"check/ground{i}.jpg",p[:,x:x+2000])
print(p.shape)
