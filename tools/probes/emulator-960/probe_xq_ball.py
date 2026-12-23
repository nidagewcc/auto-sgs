import cv2, numpy as np, json
src = r"D:\develops\auto-sgs\_shot\xq-003.png"
img = cv2.imread(src)
out = img.copy()
h,w = img.shape[:2]
# 左右边带各 60px
for side, x0,x1 in [("left",0,60),("right",w-60,w)]:
    roi = img[:, x0:x1]
    hsv = cv2.cvtColor(roi, cv2.COLOR_BGR2HSV)
    # 肤色/卡通头像: 排除纯背景
    gray = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)
    circles = cv2.HoughCircles(gray, cv2.HOUGH_GRADIENT,1,40,param1=70,param2=18,minRadius=18,maxRadius=40)
    if circles is not None:
        for x,y,r in np.round(circles[0]).astype(int):
            gx=x+x0
            print(side, "circle", gx, y, r)
            cv2.circle(out,(gx,y),r,(0,255,0),2)
cv2.imwrite(r"D:\develops\auto-sgs\_shot\xq-ball.png", out)
