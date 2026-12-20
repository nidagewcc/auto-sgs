import cv2, numpy as np
src = r"D:\develops\auto-sgs\_shot\junqing-003.png"
img = cv2.imread(src)
out = img.copy()
# 右上角 X 区域放大
roi = img[50:130, 870:960]
cv2.imwrite(r"D:\develops\auto-sgs\_shot\crop-jq-close.png", cv2.resize(roi, None, fx=3, fy=3, interpolation=cv2.INTER_NEAREST))
# 三个已击杀绿章
hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
mask = cv2.inRange(hsv, (45, 60, 60), (85, 255, 255))
cnts, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
for c in cnts:
    x,y,bw,bh = cv2.boundingRect(c)
    if bw>=40 and bh>=20:
        print("green", x, y, bw, bh, "center", x+bw//2, y+bh//2)
        cv2.rectangle(out,(x,y),(x+bw,y+bh),(0,255,0),2)
cv2.imwrite(r"D:\develops\auto-sgs\_shot\junqing-003-marked.png", out)
