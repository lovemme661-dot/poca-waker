"""composite preview: comp.py K.exr W.exr out.png [wref] ; photo = sample cover-cropped 55x85, table #ebe5e6"""
import sys, os
os.environ['OPENCV_IO_ENABLE_OPENEXR']='1'
import numpy as np
from PIL import Image
import bpy
def load(p):
    im=bpy.data.images.load(p,check_existing=False); w,h=im.size
    a=np.empty(w*h*4,np.float32); im.pixels.foreach_get(a); bpy.data.images.remove(im)
    return a.reshape(h,w,4)[::-1,:,:3].copy()
def s2l(x): return np.where(x<=0.04045,x/12.92,((x+0.055)/1.055)**2.4)
def l2s(x): x=np.clip(x,0,1); return np.where(x<=0.0031308,x*12.92,1.055*x**(1/2.4)-0.055)
def plate(W,H,bgcol=(235,229,230)):
    """P layer: table colour with the photo in the 55x85 rect (frame 96x120)"""
    pl=Image.new('RGB',(W,H),bgcol)
    pw,ph=round(55/96*W),round(85/120*H)
    im=Image.open(__import__('os').path.join(__import__('os').path.dirname(__file__),'..','assets','sample.jpg')).convert('RGB')
    s=max(pw/im.width,ph/im.height); im=im.resize((round(im.width*s),round(im.height*s)),Image.LANCZOS)
    l,t=(im.width-pw)//2,(im.height-ph)//2
    pl.paste(im.crop((l,t,l+pw,t+ph)),((W-pw)//2,(H-ph)//2))
    return s2l(np.asarray(pl,np.float32)/255)
def soft(x,k=0.9):
    return np.where(x<k,x,k+(1-k)*np.tanh((x-k)/(1-k)))
if __name__=='__main__':
    K=load(sys.argv[1]); W=load(sys.argv[2])
    corner=W[5:60,5:60].reshape(-1,3).mean(0) if len(sys.argv)<5 else np.array([float(v) for v in sys.argv[4].split(',')])
    Kn=K/corner; T=np.clip((W-K)/corner,0,1.25)
    T=np.where(T<1,T**0.82,T)
    P=plate(K.shape[1],K.shape[0])
    out=soft(Kn+T*P,0.88)
    Image.fromarray((l2s(out)*255+.5).astype(np.uint8)).save(sys.argv[3])
    print('wref',corner)
