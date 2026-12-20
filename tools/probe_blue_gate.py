import cv2, numpy as np, json
src = r"D:\develops\auto-sgs\_shot\shanhe-009.png"
img = cv2.imread(src)
out = img.copy()
hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
# 蓝色门楼: 色相 100..125
mask = cv2.inRange(hsv, (100, 70, 70), (125, 255, 255))
mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((5,5),np.uint8))
cnts,_ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
boxes=[]
for c in cnts:
    x,y,bw,bh = cv2.boundingRect(c)
    if bw>=18 and bh>=18:
        boxes.append((x,y,bw,bh))
boxes.sort(key=lambda b:b[0])
res=[]
for i,(x,y,bw,bh) in enumerate(boxes,1):
    cx,cy=x+bw//2,y+bh//2
    res.append({"x":int(cx),"y":int(cy),"box":[int(x),int(y),int(bw),int(bh)]})
    cv2.rectangle(out,(x,y),(x+bw,y+bh),(0,255,0),2)
    cv2.putText(out,str(i),(cx-8,cy+4),cv2.FONT_HERSHEY_SIMPLEX,0.6,(0,255,0),2)
print(json.dumps(res, ensure_ascii=False))
cv2.imwrite(r"D:\develops\auto-sgs\_shot\blue-gate.png", out)
