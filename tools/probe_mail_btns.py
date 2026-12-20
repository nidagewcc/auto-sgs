import cv2, numpy as np, json
src=cv2.imread(r"D:\develops\auto-sgs\_shot\mail-002.png")
out=src.copy()
hsv=cv2.cvtColor(src,cv2.COLOR_BGR2HSV)
# 底部按钮区 y 430..500
mask=cv2.inRange(hsv,(10,100,120),(35,255,255))
mask=cv2.morphologyEx(mask,cv2.MORPH_CLOSE,np.ones((5,5),np.uint8))
cnts,_=cv2.findContours(mask,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
res=[]
for c in cnts:
    x,y,bw,bh=cv2.boundingRect(c)
    if bw>=70 and bh>=28 and y>420:
        res.append({"x":int(x+bw//2),"y":int(y+bh//2),"box":[int(x),int(y),int(bw),int(bh)]})
        cv2.rectangle(out,(x,y),(x+bw,y+bh),(0,255,0),2)
        cv2.putText(out,f"{x+bw//2},{y+bh//2}",(x,y-6),cv2.FONT_HERSHEY_SIMPLEX,0.45,(0,255,0),1)
res.sort(key=lambda b:b["x"])
print(json.dumps(res,ensure_ascii=False))
cv2.imwrite(r"D:\develops\auto-sgs\_shot\mail-btns.png",out)
