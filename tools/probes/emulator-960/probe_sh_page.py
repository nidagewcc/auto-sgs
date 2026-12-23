import cv2, numpy as np, json
src = r"D:\develops\auto-sgs\_shot\shanhe-010.png"
img = cv2.imread(src)
out = img.copy()
h,w = img.shape[:2]
# 底部两个大按钮
hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
mask = cv2.inRange(hsv, (15, 100, 120), (40, 255, 255))
mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((5,5),np.uint8))
cnts,_ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
boxes=[]
for c in cnts:
    x,y,bw,bh = cv2.boundingRect(c)
    if bw>=80 and bh>=30 and y>430:
        boxes.append((x,y,bw,bh))
boxes.sort(key=lambda b:b[0])
for i,(x,y,bw,bh) in enumerate(boxes,1):
    print("btn",i,"center",x+bw//2,y+bh//2,"box",x,y,bw,bh)
    cv2.rectangle(out,(x,y),(x+bw,y+bh),(0,255,0),2)
# 左侧竖排两个钮
roi = img[60:300, 0:60]
gray = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)
circles = cv2.HoughCircles(gray, cv2.HOUGH_GRADIENT,1,60,param1=70,param2=18,minRadius=20,maxRadius=34)
if circles is not None:
    for x,y,r in sorted(np.round(circles[0]).astype(int), key=lambda c:c[1]):
        print("side", x+0, y+60, r)
        cv2.circle(out,(x,y+60),r,(255,0,0),2)
cv2.imwrite(r"D:\develops\auto-sgs\_shot\shanhe-010-marked.png", out)
