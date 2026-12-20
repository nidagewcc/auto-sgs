import cv2, numpy as np
src = r"D:\develops\auto-sgs\_shot\home-sh-011.png"
img = cv2.imread(src)
out = img.copy()
roi = img[0:60, 0:90]
hsv = cv2.cvtColor(roi, cv2.COLOR_BGR2HSV)
mask = cv2.inRange(hsv, (15, 80, 120), (40, 255, 255))
ys, xs = np.where(mask>0)
if len(xs):
    print("bbox x", xs.min(), xs.max(), "y", ys.min(), ys.max(), "center", int(xs.mean()), int(ys.mean()))
    cv2.rectangle(out,(xs.min(),ys.min()),(xs.max(),ys.max()),(0,255,0),2)
cv2.imwrite(r"D:\develops\auto-sgs\_shot\arrow2.png", out)
