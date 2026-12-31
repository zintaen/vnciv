import numpy as np, cand, gnm
a=np.load("g/id24.npy").copy(); a[:170]=cand.push(a[:170],dict(go=-1.0,zyg=-.35,fh=-.35,nose=-.6,eyeo=.2,lips=.2)); np.save("g/id24b.npy",a)
# softer: a narrower nose, a shorter lower face, a smaller chin; the rest stays (sd of the faces' own spread)
c=a.copy(); c[:170]=cand.push(a[:170],dict(nose=-1.7,low=-1.7,chin=-.9,go=-.35,zyg=0,nh=-.3,mouth=-.4,lips=.2,inter=0,eyeL=.5,eyeo=.5)); np.save("g/id24c.npy",c)
T=(gnm.verts(np.stack([a,c]))[:,cand.ix]*cand.w[None,...,None]).sum(2)*1000; d=lambda t,i,j:np.linalg.norm(t[i]-t[j]).round(1)
for t in T: print("ME nose",d(t,31,35),"low",d(t,33,8),"chin",d(t,6,10),"jaw",d(t,4,12),"cheeks",d(t,0,16),"eye",d(t,36,39))
print("ME max",np.abs(c[:170]).max())
