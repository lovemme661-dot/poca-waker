import numpy as np;from scipy import ndimage
def l2s(x): x=np.clip(x,0,1);return np.where(x<=.0031308,x*12.92,1.055*x**(1/2.4)-.055)
def natural(t,f,mix=.38,ch=1.6):
    s=l2s(t)*(1-mix)+l2s(f)*mix; Lw=np.array((.2126,.7152,.0722),np.float32); L=(s*Lw).sum(-1,keepdims=True); c=s-L
    sat=s.max(-1,keepdims=True)-s.min(-1,keepdims=True)
    # 파츠가 원래 가진 색 결(고운 부분)만 더 살리고, 넓게 깔린 색은 덜 살린다
    px=s.shape[1]/96; lo=np.stack([ndimage.gaussian_filter(c[...,i],1.6*px) for i in range(3)],-1); fine=c-lo
    c2=lo*1.22+fine*(ch+.7*np.clip(1-sat*3,0,1))
    # 올리브 -> 레몬
    yel=np.clip((np.minimum(s[...,0:1],s[...,1:2])-s[...,2:3])*5,0,1)*np.clip((.42-sat)/.2,0,1)
    L2=L+.055*yel*np.clip((.86-L)/.3,0,1); c2=c2+yel*np.array((.022,.004,-.03),np.float32)
    lm=ndimage.gaussian_filter(L2[...,0],.5*px)[...,None]; L2=L2+(L2-lm)*.38
    L2=.755+(L2-.74)*1.10
    o=L2+c2; hi=np.clip((L-.9)/.08,0,1); o=o*(1-hi)+np.maximum(o,s)*hi
    return np.clip(o,0,1)
