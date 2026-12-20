import cv2, numpy as np, json
src=cv2.imread(r"D:\develops\auto-sgs\_shot\zh-009.png")
out=src.copy()
roi=src[440:520,330:660]
hsv=cv2.cvtColor(roi,cv2.COLOR_BGR2HSV)
# 青色钮
mask=cv2.inRange(hsv,(80,70,90),(100,255,220))
mask=cv2.morphologyEx(mask,cv2.MORPH_CLOSE,np.ones((6,6),np.uint8))
cnts,_=cv2.findContours(mask,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
res=[]
for c in cnts:
    x,y,bw,bh=cv2.boundingRect(c)
    if bw>=40 and bh>=30:
        M=cv2.moments(c)
        cx=int(M["m10"]/M["m00"])+330 if M["m00"] else x+bw//2+330
        cy=int(M["m01"]/M["m00"])+440 if M["m00"] else y+bh//2+440
        res.append({"center":[cx,cy],"box":[int(x+330),int(y+440),int(bw),int(bh)]})
        cv2.rectangle(out,(x+330,y+440),(x+330+bw,y+440+bh),(0,255,0),2)
print(json.dumps(res,ensure_ascii=False))
cv2.imwrite(r"D:\develops\auto-sgs\_shot\probe-zh-tiangong.png",out)
