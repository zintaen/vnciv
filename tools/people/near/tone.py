"""tone.py PIC..: 15 % less colour, the light kept (the skin was too orange in the game's warm sun). From g_round1's pictures, so it can be run again."""
import sys,cv2,numpy as np
for p in sys.argv[1:]:
    a=(cv2.imread(p)[:,:,::-1]/255.)**2.2; y=a@[.2126,.7152,.0722]; b=y[...,None]+(a-y[...,None])*[.85,.85,.80]; cv2.imwrite("../../../web/assets/game/people/"+p.split("/")[-1],(np.clip(b,0,1)**(1/2.2)*255).round().astype("u1")[:,:,::-1],[cv2.IMWRITE_JPEG_QUALITY,92])
