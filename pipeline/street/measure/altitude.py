# the fall of a street as the cameras noted it (their recorded altitudes): a second witness for "up". Round photos are warped by about 1 % where they are stitched; cars both ways cancel that, a one-way street keeps it as metres of false slope
import collections,math
from statistics import median
def fall(rows,length,agree=.004):  # rows (sequence, day, a, altitude) -> slope along the street, or None when no two days agree
    S=collections.defaultdict(list); D=collections.defaultdict(list)
    for s,d,a,h in rows:
        if h is not None and math.isfinite(h): S[s,d].append((a,h))
    for (_,d),v in S.items():
        A=[x for x,_ in v]; H=[h for _,h in v]
        if len(v)<8 or max(A)-min(A)<max(80,.6*length) or max(H)==min(H): continue  # (one height throughout: the camera noted none)
        m,n=sum(A)/len(v),sum(H)/len(v); D[d].append(sum((x-m)*(h-n) for x,h in v)/sum((x-m)**2 for x in A))
    L=sorted(median(v) for v in D.values())
    if not L: return None
    m=min(L,key=lambda x:sum(abs(x-y) for y in L)); near=[x for x in L if abs(x-m)<=agree]
    return median(near) if len(near)>1 else None
