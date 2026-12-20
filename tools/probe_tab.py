import cv2, numpy as np, json
src = r"D:\develops\auto-sgs\_shot\shanhe-014.png"
img = cv2.imread(src)
out = img.copy()
# 标签条 y 235..275, x 250..600
roi = img[235:275, 250:600]
gray = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)
_,th = cv2.threshold(gray, 160, 255, cv2.THRESH_BINARY)
cols = th.sum(axis=0)/255
segs=[];on=False
for i,v in enumerate(cols):
    if v>2 and not on: s=i;on=True
    elif v<=2 and on: segs.append((s,i));on=False
if on: segs.append((s,len(cols)))
mg=[]
for a,b in segs:
    if mg and a-mg[-1][1]<10: mg[-1]=(mg[-1][0],b)
    else: mg.append((a,b))
res=[]
for i,(a,b) in enumerate(mg,1):
    if b-a<15: continue
    gx=a+250; cx=gx+(b-a)//2
    res.append({"n":i,"x":int(cx),"box":[int(gx),235,int(b-a),40]})
    cv2.rectangle(out,(gx,235),(gx+b-a,275),(0,255,0),2)
    cv2.putText(out,str(i),(cx-8,258),cv2.FONT_HERSHEY_SIMPLEX,0.7,(0,255,0),2)
print(json.dumps(res, ensure_ascii=False))
cv2.imwrite(r"D:\develops\auto-sgs\_shot\tab-detected.png", out)
