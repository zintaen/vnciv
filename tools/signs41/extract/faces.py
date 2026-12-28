"every face in units of 0.01 z on appendix M's plate -> faces.json. Text rows found on M's sheet with the letters of appendix K."
import json,cv2,re,sys,numpy as np
from scipy import ndimage as nd
from PIL import Image,ImageDraw,ImageFont
import vec as V
Z=json.load(open('zsize.json')); SZ=json.load(open('size2.json')); LOW=json.load(open('low.json')); FIX=json.load(open('boxfix.json')); PICS=json.load(open('pics.json')); K=30
def msheet(c,nudge=(0,0,0,0)):
    pg,b=FIX.get(c) or (LOW[c] if c in LOW and LOW[c][1] else (SZ[c][4],SZ[c][3])); g=cv2.imread(f'pages/r{pg:03}.png',0); x,y,w,h=b; x,y,w,h=[int(round(v)) for v in(x+nudge[0]*w,y+nudge[1]*h,w*(1+nudge[2]),h*(1+nudge[3]))]; W,H=Z[c]; H=14.29 if c[:4]=='R.E,' and c[:5]!='R.E,1' or c[:6]=='R.E,10' else H; return cv2.resize(g[y:y+h,x:x+w],(int(W*K),int(H*K)),interpolation=cv2.INTER_AREA)
F={}
def ttf(f,px): return F.setdefault((f,px),ImageFont.truetype(f'font/qcvn41-{f}.ttf',px))
def ink(t,f,h,s=1.,r=K,rot=0):
    "the text as a mask at r px/z, cap height h z; origin (x,baseline) inside it"
    q=ttf(f,max(int(round(h*r)),4)); x0,y0,x1,y1=q.getbbox(t,anchor='ls'); m=Image.new('L',(x1-x0+4,y1-y0+4)); ImageDraw.Draw(m).text((2-x0,2-y0),t,font=q,fill=255,anchor='ls')
    ox,oy=2-x0,2-y0
    if s!=1: m=m.resize((max(int(m.width*s),2),m.height),Image.BILINEAR); ox*=s
    if rot: w,h_=m.size; a=np.radians(rot); m2=m.rotate(rot,expand=True,resample=Image.BILINEAR); cx,cy=ox-w/2,oy-h_/2; ox,oy=cx*np.cos(a)+cy*np.sin(a)+m2.width/2,-cx*np.sin(a)+cy*np.cos(a)+m2.height/2; m=m2
    return np.asarray(m,np.float32)/255,ox,oy
def fit(img,t,dark,reg=None,hs=(1.0,6.0),fonts=('gt1','gt2'),stretch=(1.,),rot=0):
    "best place, height and letter of the string t on the picture (K px/z)"
    H,W=img.shape; x0,y0,x1,y1=[int(v) for v in np.array(reg or (0,0,1,1))*[W,H,W,H]]; q=img[y0:y1,x0:x1]
    m=nd.binary_closing(np.pad(q>190,9),np.ones((5,5)))[9:-9,9:-9] if not dark else nd.binary_closing(np.pad(q<80,9),np.ones((3,3)))[9:-9,9:-9]; m=m.astype(np.float32)
    def go(r,H_,Fs,Ss,win=None):
        M=cv2.resize(m,None,fx=r/K,fy=r/K,interpolation=cv2.INTER_AREA); best=(-1,)
        for f in Fs:
            for h in H_:
                for s in Ss:
                    T,ox,oy=ink(t,f,h,s,r,rot)
                    if T.shape[0]>M.shape[0] or T.shape[1]>M.shape[1]: continue
                    R=cv2.matchTemplate(M,T,cv2.TM_CCOEFF_NORMED); _,v,_,p=cv2.minMaxLoc(R)
                    if v>best[0]: best=(v,f,h,s,(p[0]+ox)/r,(p[1]+oy)/r)
        return best
    b=go(10,np.arange(hs[0],hs[1],.1),fonts,stretch)
    if len(b)<2: return None
    b=go(K,np.arange(b[2]-.1,b[2]+.11,.05),[b[1]],[b[3]*x for x in (.94,.97,1,1.03,1.06)])
    return dict(q=round(float(b[0]),3),f=b[1],h=round(float(b[2])*100),s=round(float(b[3]),2),x=round((b[4]+x0/K)*100),y=round((b[5]+y0/K)*100))
# ---- what stands on which board: (text, colour, key of the variable part or None, region, options)
B={}
def T(c,*r): B.setdefault(c,[]).extend(r)
w,k='white','black'
T('I.414a',('NAM ĐỊNH',w,'name1'),('30 km',w,'km1'),('NINH BÌNH',w,'name2'),('34 km',w,'km2'))
T('I.414b',('NAM ĐỊNH',w,'name1'),('30 km',w,'km1'),('CHÈM',w,'name2'),('8 km',w,'km2'),('VĂN ĐIỂN',w,'name3'),('20 km',w,'km3'))
T('I.414c',('BẮC NINH',w,'name1'),('25 km',w,'km1'),('BẮC GIANG',w,'name2'),('48 km',w,'km2'),('LẠNG SƠN',w,'name3'),('95 km',w,'km3'),('HẢI DƯƠNG',w,'name4'),('51 km',w,'km4'),('HẢI PHÒNG',w,'name5'),('96 km',w,'km5'))
T('I.414d',('LẠNG SƠN',w,'name1'),('96 km',w,'km1',(.5,0,1,.2)),('ĐỒNG MÔ',w,'name2'),('32 km',w,'km2'),('BẮC NINH',w,'name3'),('20 km',w,'km3'),('HẢI DƯƠNG',w,'name4'),('51 km',w,'km4'),('HẢI PHÒNG',w,'name5'),('96 km',w,'km5',(.5,.8,1,1)))
T('I.415',('HÀ NỘI 20 km',w,'name'))
T('I.417a',('HÀ NỘI',w,'name'),('Xe trên 10 t',w,'line2'),('Xe kéo moóc',w,'line3')); T('I.417b',('HÀ NỘI',w,'name'),('Xe trên 10 t',w,'line2'),('Xe kéo moóc',w,'line3')); T('I.417c',('HÀ NỘI',w,'name'),('Xe đạp và',w,'line2'),('người đi bộ',w,'line3'))
T('I.419a',('ĐỊA PHẬN',w,None),('HÀ NAM',w,'name'),('Km 215+700',w,'km')); T('I.419b',('ĐỊA PHẬN',w,None),('HÀ NAM',w,'name'),('ZONE',w,None),('Km 215+700',w,'km'))
T('I.422a',('VỊNH',w,'name1'),('HẠ LONG',w,'name2')); T('I.422b',('VỊNH',w,'name1'),('HẠ LONG',w,'name2'),('BAY',w,'name3'))
T('I.439',('CẦU YÊN CHÂU',w,'name'),('Km 252 + 831',w,'km'),('QL.6',w,'road')); T('I.440',('ĐOẠN ĐƯỜNG THI CÔNG',w,None),('Từ km +',w,'from'),('đến km +',w,'to'),('QL',w,'road'))
for c,d in (('a','500 m'),('b','100 m'),('c','50 m')): T('I.441'+c,('PHÍA TRƯỚC',w,None),('AHEAD',w,None),(d,w,'distance'),('CÔNG TRƯỜNG',w,None),('WORKS',w,None))
T('I.442',('CHỢ-MARKET',w,None))
T('I.447a',('QUỐC LỘ 1',w,'road'),('HÀ NỘI',w,'name1'),('HÒA LẠC',w,'name2'))
for c in 'bcd': T('I.447'+c,('QUỐC LỘ 1',w,'road',(0,.1,1,.45)),('HÀ NỘI',w,'name1',(0,.35,.5,.62)),('QUỐC LỘ 6',w,'name2',(.4,.35,1,.62)))
T('I.448a',('ĐƯỜNG CỨU NẠN',w,None))
for c,d in (('b','2 km'),('c','1 km'),('d','500 m')): T('I.448'+c,('ĐƯỜNG CỨU NẠN',w,None),('QL.1',w,'road'),('300 m',w,'distance',(.45,.1,1,.3)))
T('I.449',('AH112',w,'road'))
T('S.509a',('CHIỀU CAO',w,None),('AN TOÀN',w,None),('5 m',w,'height')); T('S.509b',('CẤM ĐỖ XE',w,'line1')); T('S.510a',('CHÚ Ý',w,None),('ĐƯỜNG TRƠN',w,None),('CÓ BĂNG TUYẾT',w,None)); T('S.510b',('CHÚ Ý ĐƯỜNG SẮT',w,None,None,(3,8)),('30 m',w,'distance',None,(3,8)))
lo=(0,.6,1,1)
T('I.429',('TRẠM RỬA XE',w,None,lo)); T('I.430',('1900565656',w,'phone',lo)); T('I.431',('TRẠM DỪNG',w,None,lo),('NGHỈ',w,None,lo)); T('I.432',('KHÁCH SẠN',w,None,lo)); T('I.433a',('NGHỈ MÁT',w,None,lo)); T('I.434a',('BẾN XE BUÝT',w,None,lo),('BUS STOP',w,None,lo)); T('I.434b',('BẾN XE TẢI',w,None,lo)); T('I.435',('BẾN XE ĐIỆN',w,None,lo),('TRAMWAY STATION',w,None,lo)); T('I.436',('CSGT',k,None),('POLICE',w,None,lo))
R4=(.3,0,1,1)
for c,a,b,key in (('a','GA TÀU','Railway Station',0),('b','SÂN BAY','Airport',0),('c','BÃI ĐỖ XE','Parking Lot',0),('d','BẾN XE KHÁCH','Bus Station',0),('e','TRẠM CẤP CỨU','First Aid',0),('f','BẾN TÀU THỦY','Waterway Station',0),('g','CHÙA HƯƠNG','Huong Pagoda',1),('h','TRẠM XĂNG DẦU','Gasoline',0),('i','RỬA XE','Car Wash',0),('j','BẾN PHÀ','Ferry',0),('k','GA TÀU ĐIỆN NGẦM','Metro',0),('l','NHÀ HÀNG ĂN UỐNG','Restaurant',0),('m','TRẠM SỬA CHỮA Ô TÔ','Garage',0)): T('I.444'+c,(a,w,'name' if key else None,R4),(b,w,'name_en' if key else None,R4))
for c,a,b in (('a','ĐƯỜNG TRƠN','CHẠY CHẬM'),('b','ĐƯỜNG DỐC','CHẠY CHẬM'),('c','ĐƯỜNG NHIỀU','SƯƠNG MÙ'),('d','NỀN ĐƯỜNG','YẾU'),('e','XE LỚN ĐI SÁT','VỀ BÊN PHẢI'),('f','CHÚ Ý','GIÓ NGANG'),('g','ĐOẠN ĐƯỜNG HAY','XẢY RA TAI NẠN'),('h','XUỐNG DỐC','LIÊN TỤC')): T('I.445'+c,(a,w,None,(.36,0,1,.6)),(b,w,None,(.36,.4,1,1)))
T('I.416',('HÒA BÌNH',k,'name'),('3,5 km',k,'km',None,(.8,1.6),6.5))
T('S.501',('800 m',k,'distance')); T('S.502',('200 m',k,'distance'))
T('S.505b',('00',k,'axle1',(.6,0,.9,.33)),('t',k,None,(.8,0,.93,.2)),('00',k,'axle2',(.6,.33,.9,.63)),('t',k,None,(.8,.33,.93,.55)),('00',k,'axle3',(.6,.66,.9,1)),('t',k,None,(.8,.66,.93,.88)))
T('S.505c',('TRỤC ĐƠN',k,None),('SINGLE AXLE',k,None,None,(.6,1.4)),('10',k,'axle1',(.65,0,.93,.4)),('t',k,None,(.85,.05,.98,.3)),('TRỤC KÉP',k,None),('TANDEM AXLE',k,None,None,(.6,1.4)),('00',k,'axle2',(.65,.4,.93,.68)),('t',k,None,(.85,.38,.98,.6)),('TRỤC BA',k,None),('TRI- AXLE',k,None,None,(.6,1.4)),('00',k,'axle3',(.65,.7,.93,1)),('t',k,None,(.85,.7,.98,.92)))
T('S.508a',('7:30-10:30',k,'hours1')); T('S.508b',('7:30-10:30',k,'hours1'),('16:00-18:30',k,'hours2'))
T('S.H,3a',('10 m',k,'distance')); T('S.H,3c',('10 m',k,'distance')); T('S.H,3b',('5 m',k,'before',(0,0,.52,.6)),('5 m',k,'after',(.48,0,1,.6))); T('S.H,6',('NGOẠI LỆ',k,None),('Except',k,None)); T('S.G,7',('500 m',k,'distance')); T('S.G,8',('500 m',k,'distance')); T('S.G,9b',('METRO',w,'line1',(.3,0,1,1)))
T('P.127',('50',k,'speed')); T('DP.134',('50',k,'speed')); T('P.115',('10',k,'t'),('t',k,None,(.6,.2,.95,.6))); T('P.116',('7',k,'t'),('t',k,None,(.5,.2,.95,.6)))
T('P.117',('3,',k,'int',(0,0,.55,1)),('5 m',k,'dec',(.4,.3,1,.8))); T('P.118',('3,',k,'int',(.2,0,.6,1)),('2',k,'dec',(.4,.3,.65,.8)),('m',k,None,(.55,.3,.8,.8)))
T('P.119',('9 m',k,'m')); T('P.120',('14 m',k,'m')); T('P.121',('8 m',k,'m')); T('R.306',('60',w,'speed')); T('P.129',('KIỂM TRA',k,'line',(.1,.5,.9,.8)))
T('W.219',('10%',k,'pct',(.45,.4,.85,.8),(.8,2.2),-30)); T('W.220',('9%',k,'pct',(.2,.4,.6,.8),(.8,2.2),30))
T("P.127a",("ĐÊM",w,"when",(.2,.1,.8,.45),(1.,2.)),("70",w,"speed",(.2,.2,.8,.6),(2,4)),("22:00 - 5:00",k,"hours",(0,.75,1,1),(1.,2.)))
for i,(n,x) in enumerate((('80',0),('60',1/3),('50',2/3))): T('P.127b',(n,k,f'speed{i+1}',(x,.35,x+1/3,.65)))
for i,(n,x) in enumerate((('60',0),('50',1/3),('50',2/3))): T('P.127c',(n,k,f'speed{i+1}',(x,0,x+1/3,.4))); T('DP.127a',(n,k,f'speed{i+1}',(x,0,x+1/3,.4)))
T('W.245a',('ĐI',k,None),('CHẬM',k,None))
if __name__=='__main__':
    from multiprocessing import Pool; import multiprocessing as mp; mp.set_start_method('fork'); cv2.setNumThreads(1)
    def one(c):
        try: im=msheet(c)
        except Exception as e: return c,str(e)
        o=[]
        for r in B[c]:
            t,col,key,*x=r; reg=x[0] if x else None; hs=x[1] if len(x)>1 else (1.0,min(Z[c][1]*.7,7.)); rot=x[2] if len(x)>2 else 0
            f=fit(im,t,col=='black',reg,hs,rot=rot); 
            if f: f.update(t=t,c=col); f.update(k=key) if key else 0; f.update(r=rot) if rot else 0
            o.append(f)
        return c,o
    C=sys.argv[1:] or list(B); D={}
    with Pool(6) as p:
        for c,o in p.imap_unordered(one,C): D[c]=o
    try: old=json.load(open('texts.json'))
    except Exception: old={}
    old.update(D); json.dump(old,open('texts.json','w'),ensure_ascii=False)
    for c in sorted(D): print(c,' | '.join(f"{f['t']} {f['q']} {f['f']} h{f['h']} s{f['s']} @{f['x']},{f['y']}" if f else '--' for f in D[c]) if isinstance(D[c],list) else D[c])
