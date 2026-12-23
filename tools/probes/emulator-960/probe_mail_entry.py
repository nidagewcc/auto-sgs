import cv2, numpy as np, json
src=cv2.imread(r"D:\develops\auto-sgs\scenes\mail\frames\001-home.png")
out=src.copy()
# 左上功能条 y 85..165
roi=src[85:165,0:260]
hsv=cv2.cvtColor(roi,cv2.COLOR_BGR2HSV)
# 金色圆钮底色
mask=cv2.inRange(hsv,(15,80,120),(38,255,255))
mask=cv2.morphologyEx(mask,cv2.MORPH_OPEN,np.ones((3,3),np.uint8))
cnts,_=cv2.findContours(mask,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
res=[]
for c in cnts:
    x,y,bw,bh=cv2.boundingRect(c)
    if bw>=30 and bh>=30:
        cx=x+bw//2; cy=y+bh//2+85
        res.append({"center":[cx,cy],"box":[int(x),int(y+85),int(bw),int(bh)]})
        cv2.rectangle(out,(x,y+85),(x+bw,y+85+bh),(0,255,0),2)
res.sort(key=lambda b:b["center"][0])
print(json.dumps(res,ensure_ascii=False))
cv2.imwrite(r"D:\develops\auto-sgs\_shot\mail-entry.png",out)
