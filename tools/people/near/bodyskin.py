"""The skin of body and hands: MakeHuman's CC0 picture brought to the head's tone, the trunk painted plain."""
import sys,numpy as np,cv2,common
m,b=common.body(); V=b["V"].astype(float)[b["src"]]; F=b["idx"].reshape(-1,3).astype(int); uv=b["uv"].reshape(-1,2); S=2048
lin=lambda x:np.where(x<=.04045,x/12.92,((x+.055)/1.055)**2.4); enc=lambda x:np.where(x<=.0031308,x*12.92,1.055*np.maximum(x,0)**(1/2.4)-.055)
im=lin(cv2.resize(cv2.imread(sys.argv[1])[:,:,::-1],(S,S),interpolation=cv2.INTER_AREA).astype("f4")/255); mask=np.zeros((S,S),"u1"); used=mask.copy()
for t in F:
    p=np.round(np.c_[uv[t,0]*S,(1-uv[t,1])*S]).astype(int); cv2.fillConvexPoly(used,p,1); c=V[t].mean(0)
    if .70<c[1]<1.29 and abs(c[0])<.17: cv2.fillConvexPoly(mask,p,1)
o=used.astype("f4"); low=lambda s,w:cv2.GaussianBlur(im*w[...,None],(0,0),s)/np.maximum(cv2.GaussianBlur(w,(0,0),s),1e-4)[...,None]
wide=low(60,o); tone=np.median(im[used>0],0); target=lin(np.array([0xc8,0x9f,0x84])/255.); q=cv2.GaussianBlur(cv2.dilate(mask,np.ones((15,15))).astype("f4"),(0,0),8)[...,None]
fine=im/np.maximum(wide,1e-3); fine=np.clip(fine,.55,1.25); ch=wide/np.maximum(wide.mean(-1,keepdims=True),1e-4); ch=.35*ch+.65*tone/tone.mean(); br=.35*wide.mean(-1,keepdims=True)+.65*tone.mean()
A=fine*ch*br*(1-q)+tone*q; A=A*target/tone; A=np.where(used[...,None]>0,A,low(12,o)*0+target); cv2.imwrite(sys.argv[2],(enc(np.clip(A,0,1))*255).round().astype("u1")[:,:,::-1],[cv2.IMWRITE_JPEG_QUALITY,88]); print("body",(enc(tone)*255).round())
