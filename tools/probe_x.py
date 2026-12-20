import cv2, numpy as np
src = r"D:\develops\auto-sgs\_shot\shanhe-007.png"
img = cv2.imread(src)
out = img.copy()
# 右上 X 通常为橙黄/浅色叉, 扫 760..810, 90..130
roi = img[90:135, 760:815]
hsv = cv2.cvtColor(roi, cv2.COLOR_BGR2HSV)
mask = cv2.inRange(hsv, (15, 100, 150), (40, 255, 255))
ys,xs = np.where(mask>0)
if len(xs):
    print("x bbox", xs.min()+760, xs.max()+760, "y", ys.min()+90, ys.max()+90,
          "center", int(xs.mean()+760), int(ys.mean()+90))
    cv2.rectangle(out,(xs.min()+760,ys.min()+90),(xs.max()+760,ys.max()+90),(0,255,0),2)
cv2.imwrite(r"D:\develops\auto-sgs\_shot\x-detected.png", out)
