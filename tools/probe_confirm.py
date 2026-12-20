import cv2, numpy as np, json
src=cv2.imread(r"D:\develops\auto-sgs\_shot\xq-011.png")
out=src.copy()
hsv=cv2.cvtColor(src,cv2.COLOR_BGR2HSV)
mask=cv2.inRange(hsv,(12,120,150),(35,255,255))
mask=cv2.morphologyEx(mask,cv2.MORPH_CLOSE,np.ones((5,5),np.uint8))
cnts,_=cv2.findContours(mask,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
res=[]
for c in cnts:
    x,y,bw,bh=cv2.boundingRect(c)
    if bw>=90 and bh>=35 and y>300:
        res.append({"x":int(x+bw//2),"y":int(y+bh//2),"box":[int(x),int(y),int(bw),int(bh)]})
        cv2.rectangle(out,(x,y),(x+bw,y+bh),(0,255,0),2)
print(json.dumps(res,ensure_ascii=False))
cv2.imwrite(r"D:\develops\auto-sgs\_shot\xq-confirm-btns2.png",out)
