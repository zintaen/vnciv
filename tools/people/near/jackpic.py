# the sun jacket's picture, read by daibake.py: seams, the zip's flaps, two slanting pockets with a zip, elastic at hem and cuffs, ripstop; and the zip itself, a stretch of 26 mm drawn large
fr_=(who==0)|(who==1); zz=np.abs(mx-SH[0][0])*1000; dark=np.zeros((H_,W_),"f4"); dash=lambda d,o,sp,al:np.clip((.55-np.abs(d-o))/.3,0,1)*((al*1000)%sp<sp*.68)
hem=rim[(mid[:,1]<1.0-.12)&np.isin(pc,(1,3))]; hem=hem[~dup[H["w"][hem]].all(1)|(np.abs(H["P"][hem][:,:,1]-H["P"][hem][:,:,1].min())<.004).all(1)]; dm=lines(RH[hem]); dm=np.where(who<4,dm,99); dc_=np.where((who>3)&(who<6),dc,99)
hgt-=1.1*g(zz-8.6,.8)*fr_; hgt+=.35*np.clip((8-zz)/.8,0,1)*fr_; st=dash(zz,11.5,3.1,my)*fr_; dark+=.16*g(zz-8.6,.8)*fr_
for s in (1,-1): # a pocket: a welt 11 mm wide with a fine zip down its middle, sewn round
    p0,p1=np.array([s*.088+SH[0][0],.990+SH[0][1]]),np.array([s*.124+SH[0][0],.882+SH[0][1]]); d=p1-p0; L_=np.hypot(*d); d/=L_; al=(mx-p0[0])*d[0]+(my-p0[1])*d[1]; ac=np.abs((mx-p0[0])*d[1]-(my-p0[1])*d[0])*1000; ou=np.maximum(ac-5.5,np.maximum(-al,al-L_)*1000)
    hgt+=(.8*np.clip(-ou/.7,0,1)-.9*g(ou-.5,.7))*fr_; tooth=np.clip((1.5-ac)/.4,0,1)*(ou<-2); hgt+=tooth*(.5*np.sin(al*1000*2*np.pi/2.2)-.3); dark+=fr_*(.20*g(ou-.4,.7)+.24*tooth*(.6-.4*np.sin(al*1000*2*np.pi/2.2))); st=np.maximum(st,dash(ou,2.6,3.1,al)*fr_)
wob=noise(6,20); el=lambda D,w:np.clip((w-D)/3,0,1)
for D,w in ((dm,32.),(dc_,28.)): # gathers over the elastic, running out above it; two rows of stitches
    up_=np.exp(-np.clip(D-w,0,None)/16)*(D<98); ph_=mx*1000*2*np.pi/7.5+1.1*wob; hgt+=up_*(.85*np.sin(ph_)+.35*np.sin(ph_*.53+1)); dark+=.10*up_*np.clip(-np.sin(ph_),0,1); hgt-=.7*g(D-w,.8); st=np.maximum(st,np.maximum(dash(D,w-3,3.1,mx),dash(D,4,3.1,mx)))
st=np.maximum(st,dash(ds,2.4,3.1,mx+my)*(who<6)); hgt-=.22*st; dark-=.07*st
rip=np.maximum(g((mx*1000)%5-2.5,.28),g((my*1000)%5-2.5,.28)); hgt+=.022*rip # (ripstop)
hoodE=lines(RH[rim[(pc==6)]]); hgt+=(who==6)*(.7*np.clip((11-hoodE)/.8,0,1)-.7*g(hoodE-11.6,.7)); hy=np.abs(mx-SH[6][0]-.23)*1000; hgt-=(who==6)*.9*g(hy,.8); st6=dash(hy,2.4,3.1,my)*(who==6); hgt-=.2*st6; dark+=.12*(who==6)*g(hy,.7)
TX,TY,TS=70,int(.66*PX),6.; tw,th_=int(14*TS)+12,int(26*TS) # the tile: 14 mm across, 26 mm up, TS pixels a mm
ZIP=lambda u,v:np.c_[(TX+6+(u*1000+7)*TS+.0)/W_,(TY+v*1000*TS)/H_]; METAL=np.array([(TX+tw+30)/W_,(TY+30)/H_]); mask[TY-6:TY+th_+6,TX-6:TX+tw+66]=1
def jacktile():
    y,x=np.mgrid[0:th_,0:tw]; x=(x-6)/TS-7; y=y/TS; h=np.zeros((th_,tw)); c=np.full((th_,tw),.80); h+=.10*np.sin(y*2*np.pi/.65)*(np.abs(x)>2.9)
    for s in (1,-1): t=((y/2.6+(.25 if s>0 else .75))%1-.5)*2.6; k=np.clip((.95-np.abs(t))/.22,0,1)*np.clip((3.0-s*x)/.25,0,1)*np.clip((s*x+.75)/.25,0,1); h=np.maximum(h,1.05*k); c=np.where(k>.5,.92,c)
    mid_=(np.abs(x)<2.9)&(h<.4); c=np.where(mid_,.34,c); gy_,gx_=np.gradient(cv2.GaussianBlur(h.astype("f4"),(0,0),.7)); n=unit(np.stack([-gx_*TS,-gy_*TS,np.ones_like(h)],2)); s_=np.s_[TY:TY+th_,TX:TX+tw]; C[s_]=c; nt[s_]=n
    for a_,b_ in ((slice(TY-6,TY),slice(TY+th_-6,TY+th_)),(slice(TY+th_,TY+th_+6),slice(TY,TY+6))): C[a_,TX:TX+tw]=C[b_,TX:TX+tw]; nt[a_,TX:TX+tw]=nt[b_,TX:TX+tw]
    C[TY-6:TY+th_+6,TX+tw:TX+tw+66]=.42; nt[TY-6:TY+th_+6,TX+tw:TX+tw+66]=[0,0,1]
