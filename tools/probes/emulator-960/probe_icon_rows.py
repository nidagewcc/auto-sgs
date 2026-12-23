import cv2, numpy as np, json
src = r"D:\develops\auto-sgs\_shot\home-sh-007.png"
img = cv2.imread(src)
out = img.copy()
# 下方彩色图标行 y 95..135
x0,y0,x1,y1 = 560,95,960,138
roi = img[y0:y1, x0:x1]
hsv = cv2.cvtColor(roi, cv2.COLOR_BGR2HSV)
# 金色/橙红主体
mask = cv2.inRange(hsv, (8, 90, 90), (38, 255, 255))
mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((6,6),np.uint8))
mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((3,3),np.uint8))
cnts,_ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
boxes=[]
for c in cnts:
    x,y,bw,bh = cv2.boundingRect(c)
    if bw>=25 and bh>=20:
        boxes.append((x,y,bw,bh))
boxes.sort(key=lambda b:b[0])
res=[]
for i,(x,y,bw,bh) in enumerate(boxes,1):
    gx,gy=x+x0,y+y0
    cx,cy=gx+bw//2,gy+bh//2
    res.append({"n":i,"x":int(cx),"y":int(cy),"box":[int(gx),int(gy),int(bw),int(bh)]})
    cv2.rectangle(out,(gx,gy),(gx+bw,gy+bh),(0,255,0),2)
    cv2.putText(out,str(i),(cx-8,cy+4),cv2.FONT_HERSHEY_SIMPLEX,0.7,(0,255,0),2)
print(json.dumps(res, ensure_ascii=False))
cv2.imwrite(r"D:\develops\auto-sgs\_shot\home-sh-007-icons.png", out)
