import cv2, numpy as np, json, os
src = r"D:\develops\auto-sgs\_shot\shanhe-016.png"
img = cv2.imread(src)
os.makedirs(r"D:\develops\auto-sgs\_shot\grids", exist_ok=True)
# 基础行 y 200..320, 进阶行 y 340..460; 列 73..77 x 430..780
cols = {"73":430,"74":500,"75":570,"76":640,"77":710}
rows = {"base":210,"adv":360}
out=img.copy()
for rn,y in rows.items():
    for cn,x in cols.items():
        r=cv2.rectangle(img,(x,y),(x+62,y+90),(0,255,0),1)
        cv2.imwrite(rf"D:\develops\auto-sgs\_shot\grids\{rn}-{cn}.png",
                    cv2.resize(img[y:y+90,x:x+62],None,fx=2,fy=2,interpolation=cv2.INTER_NEAREST))
# 右侧 60 列
for cn,y in {"60a":210,"60b":300,"60c":380,"60d":440}.items():
    cv2.imwrite(rf"D:\develops\auto-sgs\_shot\grids\right-{cn}.png",
                cv2.resize(img[y:y+70,850:930],None,fx=2,fy=2,interpolation=cv2.INTER_NEAREST))
cv2.imwrite(r"D:\develops\auto-sgs\_shot\grids-marked.png", out)
print("ok")
