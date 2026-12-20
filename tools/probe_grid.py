import cv2, numpy as np, json
src = r"D:\develops\auto-sgs\_shot\home-sh-004.png"
img = cv2.imread(src)
out = img.copy()
# 上排图标行 y 95..135, x 520..960, 按列切网格
x0,y0,x1,y1 = 520,95,960,138
roi = img[y0:y1, x0:x1]
gray = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)
# 二值化找非背景亮块
_,th = cv2.threshold(gray, 90, 255, cv2.THRESH_BINARY)
cols = th.sum(axis=0) / 255
# 按列投影分段
segs=[]; in_seg=False
for i,v in enumerate(cols):
    if v>3 and not in_seg: start=i; in_seg=True
    elif v<=3 and in_seg: segs.append((start,i)); in_seg=False
if in_seg: segs.append((start,len(cols)))
# 合并间距<12 的段
merged=[]
for s,e in segs:
    if merged and s-merged[-1][1] < 12: merged[-1]=(merged[-1][0],e)
    else: merged.append((s,e))
res=[]
for i,(s,e) in enumerate(merged,1):
    if e-s<15: continue
    gx,gw=s+x0,e-s
    cx=gx+gw//2
    res.append({"n":i,"x":int(cx),"box":[int(gx),y0,int(gw),y1-y0]})
    cv2.rectangle(out,(gx,y0),(gx+gw,y1),(0,255,0),2)
    cv2.putText(out,str(i),(cx-8,125),cv2.FONT_HERSHEY_SIMPLEX,0.7,(0,255,0),2)
print(json.dumps(res, ensure_ascii=False))
cv2.imwrite(r"D:\develops\auto-sgs\_shot\home-sh-004-grid.png", out)
# 每段单独存图便于识别
for r in res:
    x,y,bw,bh=r["box"]
    cv2.imwrite(rf"D:\develops\auto-sgs\_shot\crop-col{r['n']}.png",
                cv2.resize(img[y:y+bh,x:x+bw],None,fx=4,fy=4,interpolation=cv2.INTER_NEAREST))
