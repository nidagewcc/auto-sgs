import cv2, numpy as np, json
src = cv2.imread(r"D:\develops\auto-sgs\_shot\xq-004.png")
out=src.copy()
roi=src[150:290, 900:960]
gray=cv2.cvtColor(roi,cv2.COLOR_BGR2GRAY)
circles=cv2.HoughCircles(gray,cv2.HOUGH_GRADIENT,1,30,param1=70,param2=18,minRadius=18,maxRadius=34)
res=[]
if circles is not None:
    for x,y,r in np.round(circles[0]).astype(int):
        gx,gy=x+900,y+150
        res.append({"x":int(gx),"y":int(gy),"r":int(r)})
        cv2.circle(out,(gx,gy),r,(0,255,0),2)
print(json.dumps(res,ensure_ascii=False))
cv2.imwrite(r"D:\develops\auto-sgs\_shot\xq-rightball.png",out)
