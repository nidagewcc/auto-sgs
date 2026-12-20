import cv2, numpy as np, json
src = cv2.imread(r"D:\develops\auto-sgs\_shot\xq-003.png")
templates = {
 "entry-left": r"D:\develops\auto-sgs\res\img\xiaoqiao\entry-left.png",
 "home-avatar": r"D:\develops\auto-sgs\res\img\xiaoqiao\home-avatar.png",
 "fallback": r"D:\develops\auto-sgs\res\img\xiaoqiao\xiaoqiao_entry.png",
}
out=src.copy()
for name,tp in templates.items():
    tpl=cv2.imread(tp)
    th,tw=tpl.shape[:2]
    for scale in [0.6,0.75,0.9,1.0,1.15]:
        t=cv2.resize(tpl,None,fx=scale,fy=scale)
        if t.shape[0]>src.shape[0] or t.shape[1]>src.shape[1]: continue
        res=cv2.matchTemplate(src,t,cv2.TM_CCOEFF_NORMED)
        _,mx,_,loc=cv2.minMaxLoc(res)
        if mx>0.5:
            print(name,"scale",scale,"score",round(float(mx),3),"loc",loc,"center",loc[0]+t.shape[1]//2,loc[1]+t.shape[0]//2,"size",t.shape[1],t.shape[0])
            cv2.rectangle(out,loc,(loc[0]+t.shape[1],loc[1]+t.shape[0]),(0,255,0),2)
cv2.imwrite(r"D:\develops\auto-sgs\_shot\xq-match.png",out)
