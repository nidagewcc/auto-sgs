import cv2, numpy as np, json
src=cv2.imread(r"D:\develops\auto-sgs\_shot\next-010.png")
out=src.copy()
roi=src[330:470,660:800]
hsv=cv2.cvtColor(roi,cv2.COLOR_BGR2HSV)
# 橙金菱形
mask=cv2.inRange(hsv,(15,100,140),(35,255,255))
mask=cv2.morphologyEx(mask,cv2.MORPH_CLOSE,np.ones((5,5),np.uint8))
cnts,_=cv2.findContours(mask,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
res=[]
for c in cnts:
    x,y,bw,bh=cv2.boundingRect(c)
    if bw>=30 and bh>=30:
        M=cv2.moments(c)
        if M["m00"]:
            cx=int(M["m10"]/M["m00"])+660; cy=int(M["m01"]/M["m00"])+330
        else:
            cx=x+bw//2+660; cy=y+bh//2+330
        res.append({"center":[cx,cy],"box":[int(x+660),int(y+330),int(bw),int(bh)]})
        cv2.rectangle(out,(x+660,y+330),(x+660+bw,y+330+bh),(0,255,0),2)
print(json.dumps(res,ensure_ascii=False))
cv2.imwrite(r"D:\develops\auto-sgs\_shot\probe-shop-kaiqi.png",out)
