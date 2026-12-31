"""browend.py SKIN.jpg: the shadow left beside the brow's outer end (and the brow mask's cut edge through it) evened to the skin round it; the hairs stay"""
import sys, numpy as np, cv2
im=cv2.imread(sys.argv[1]).astype("f4"); p=np.load("g/uvpos.npy"); p=p[...,:3]; x,y,z=np.abs(p[...,0]),p[...,1],p[...,2]; L=np.load("g/head.npz",allow_pickle=True)["land"]; y0=L[27,1]
bl=lambda a,s:cv2.GaussianBlur(a.astype("f4"),(0,0),s)
zone=(x>.0405)&(x<.064)&(y>y0+.001)&(y<y0+.036)&(z>.03); zone|=(x>.0455)&(x<.066)&(y>y0-.009)&(y<=y0+.003)&(z>.03); zone&=~((x<.0475)&(y<y0+.010)) # (not the lid's own fold)
lum=im.mean(2); ref=np.median(im[(x>.056)&(x<.066)&(y>y0)&(y<y0+.03)&(z>.03)],0); hairs=(lum<.62*ref.mean())|(lum<bl(lum,6)*.90); m=(~cv2.dilate(hairs.astype("u1"),np.ones((3,3))).astype(bool)).astype("f4")
low=np.dstack([bl(im[...,k]*m,5) for k in range(3)])/np.maximum(bl(m,5),1e-3)[...,None]; w=bl(cv2.erode(zone.astype("u1"),np.ones((9,9))),6)[...,None]
g=np.clip(ref/np.maximum(low,1),.95,1.8); keep=np.where(hairs&(lum<.62*ref.mean())&(x<.0545),0,1)[...,None]; keep=bl(keep[...,0],1)[...,None]; out=im*(1+(g-1)*w*keep); f=np.clip((x-.0465)/.0075,0,1)*zone*(x<.056); f=bl(f,2)[...,None]; out=out*(1-f)+np.maximum(out,ref*(.80+.20*bl(out.mean(2)/np.maximum(bl(out.mean(2),3),1),.6)[...,None]))*f; cv2.imwrite(sys.argv[1],out.clip(0,255).round().astype("u1"),[cv2.IMWRITE_JPEG_QUALITY,93])
