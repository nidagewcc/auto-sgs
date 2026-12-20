import cv2, numpy as np, json
src=cv2.imread(r"D:\develops\auto-sgs\_shot\zh-001.png")
out=src.copy()
hsv=cv2.cvtColor(src,cv2.COLOR_BGR2HSV)
# 竖标签深蓝底
mask=cv2.inRange(hsv,(90,60,40),(130,255,160))
mask=cv2.morphologyEx(mask,cv2.MORPH_CLOSE,np.ones((5,10),np.uint8))
cnts,_=cv2.findContours(mask,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
res=[]
for c in cnts:
    x,y,bw,bh=cv2.boundingRect(c)
    if bw>=25 and bh>=70:
        res.append({"center":[int(x+bw//2),int(y+bh//2)],"box":[int(x),int(y),int(bw),int(bh)]})
        cv2.rectangle(out,(x,y),(x+bw,y+bh),(0,255,0),2)
res.sort(key=lambda b:b["center"][0])
print(json.dumps(res,ensure_ascii=False))
cv2.imwrite(r"D:\develops\auto-sgs\_shot\probe-zh-labels.png",out)
