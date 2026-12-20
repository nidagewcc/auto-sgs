import cv2, numpy as np, json
src=cv2.imread(r"D:\develops\auto-sgs\_shot\next-115.png")
out=src.copy()
roi=src[320:470,680:790]
hsv=cv2.cvtColor(roi,cv2.COLOR_BGR2HSV)
# 菱形橙黄主体，压掉白字与深色描边
mask=cv2.inRange(hsv,(12,120,130),(32,255,255))
mask=cv2.morphologyEx(mask,cv2.MORPH_CLOSE,np.ones((7,7),np.uint8))
ys,xs=np.where(mask>0)
if len(xs):
    cx=int(xs.mean())+680; cy=int(ys.mean())+320
    print("centroid",cx,cy,"n",len(xs))
    cv2.circle(out,(cx,cy),4,(0,255,0),-1)
else:
    print("none")
cv2.imwrite(r"D:\develops\auto-sgs\_shot\probe-kaiqi2.png",out)
