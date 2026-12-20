import cv2, numpy as np, json
src=cv2.imread(r"D:\develops\auto-sgs\_shot\mail-002.png")
out=src.copy()
hsv=cv2.cvtColor(src,cv2.COLOR_BGR2HSV)
# 橙红按钮
mask=cv2.inRange(hsv,(0,90,120),(18,255,255))
mask=cv2.morphologyEx(mask,cv2.MORPH_CLOSE,np.ones((6,6),np.uint8))
cnts,_=cv2.findContours(mask,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
for c in cnts:
    x,y,bw,bh=cv2.boundingRect(c)
    if bw>=70 and bh>=28 and y>420:
        print("orange",x,y,bw,bh,"center",x+bw//2,y+bh//2)
        cv2.rectangle(out,(x,y),(x+bw,y+bh),(0,255,0),2)
# 金黄按钮
mask2=cv2.inRange(hsv,(18,90,120),(38,255,255))
mask2=cv2.morphologyEx(mask2,cv2.MORPH_CLOSE,np.ones((6,6),np.uint8))
cnts2,_=cv2.findContours(mask2,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
for c in cnts2:
    x,y,bw,bh=cv2.boundingRect(c)
    if bw>=70 and bh>=28 and y>420:
        print("gold",x,y,bw,bh,"center",x+bw//2,y+bh//2)
        cv2.rectangle(out,(x,y),(x+bw,y+bh),(255,0,0),2)
cv2.imwrite(r"D:\develops\auto-sgs\_shot\mail-btns2.png",out)
