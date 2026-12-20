import cv2, numpy as np, json
src=cv2.imread(r"D:\develops\auto-sgs\_shot\sw-003.png")
out=src.copy()
roi=src[450:520,740:940]
hsv=cv2.cvtColor(roi,cv2.COLOR_BGR2HSV)
mask=cv2.inRange(hsv,(15,90,150),(35,255,255))
mask=cv2.morphologyEx(mask,cv2.MORPH_CLOSE,np.ones((6,6),np.uint8))
cnts,_=cv2.findContours(mask,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
res=[]
for c in cnts:
    x,y,bw,bh=cv2.boundingRect(c)
    if bw>=60 and bh>=25:
        M=cv2.moments(c)
        cx=int(M["m10"]/M["m00"])+740 if M["m00"] else x+bw//2+740
        cy=int(M["m01"]/M["m00"])+450 if M["m00"] else y+bh//2+450
        res.append({"center":[cx,cy],"box":[int(x+740),int(y+450),int(bw),int(bh)]})
        cv2.rectangle(out,(x+740,y+450),(x+740+bw,y+450+bh),(0,255,0),2)
print(json.dumps(res,ensure_ascii=False))
cv2.imwrite(r"D:\develops\auto-sgs\_shot\probe-sw-batch.png",out)
