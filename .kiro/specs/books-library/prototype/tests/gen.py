"""Makes scan-like test books. usage: gen.py kind pages target_kb dpi out"""
import sys, io, os, random, subprocess, tempfile
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
FONT='/System/Library/Fonts/Supplemental/Arial.ttf'
WORDS='بسم الله الرحمن الرحيم الحمد لله رب العالمين والصلاة والسلام على رسول الله باب الطهارة فصل في أحكام المياه قال المصنف رحمه الله تعالى'.split()
def page(n,dpi,seed,noise,bilevel=False):
    w,h=round(8.27*dpi),round(11.69*dpi); rnd=random.Random(seed)
    im=Image.new('L',(w,h),238); d=ImageDraw.Draw(im)
    f=ImageFont.truetype(FONT,round(dpi*0.17)); big=ImageFont.truetype(FONT,round(dpi*0.6))
    y=round(dpi*0.9)
    d.text((w//2,round(dpi*0.4)),f'PAGE {n}',font=big,fill=20,anchor='mm')
    while y<h-dpi*0.7:
        line=' '.join(rnd.choice(WORDS) for _ in range(13)); d.text((w-round(dpi*0.7),y),line[:85],font=f,fill=35,anchor='ra'); y+=round(dpi*0.3)
    if bilevel: return im.point(lambda v:255 if v>128 else 0).convert('1')
    a=np.asarray(im.filter(ImageFilter.GaussianBlur(0.7)),dtype=np.int16)
    r=np.random.default_rng(seed); g=r.normal(0,noise,(h,w)).astype(np.int16)
    a=np.clip(a+g,0,255).astype(np.uint8)
    # paper colour
    return Image.merge('RGB',[Image.fromarray(a),Image.fromarray((a*0.97).astype(np.uint8)),Image.fromarray((a*0.88).astype(np.uint8))])
def jpg(im,q): b=io.BytesIO(); im.save(b,'JPEG',quality=q); return b.getvalue()
def tune(target,dpi):
    im=page(1,dpi,1,7.0); lo,hi=20,97; 
    while hi-lo>1:
        m=(lo+hi)//2
        if len(jpg(im,m))<target: lo=m
        else: hi=m
    return hi
def make(a):
    kind,n,dpi,q=a
    if kind.startswith('jbig2'):
        im=page(n,dpi,n,0,True); return im.size,'JBIG2',mmr(im)
    im=page(n,dpi,n,7.0)
    if kind.startswith('jpx'):
        with tempfile.TemporaryDirectory() as t:
            im.save(t+'/a.ppm'); subprocess.run(['opj_compress','-i',t+'/a.ppm','-o',t+'/a.jp2','-r','16'],check=True,capture_output=True)
            return im.size,'JPX',open(t+'/a.jp2','rb').read()
    b=jpg(im,q); return im.size,'DCT',b
def mmr(im):
    # T.6 data from a Group 4 TIFF, wrapped as one JBIG2 generic region with MMR
    w,h=im.size; t=io.BytesIO(); im.save(t,'TIFF',compression='group4',tiffinfo={278:h}); t.seek(0); ti=Image.open(t)
    off,cnt,photo=ti.tag_v2[273][0],ti.tag_v2[279][0],ti.tag_v2[262]
    data=t.getvalue()[off:off+cnt]
    import struct
    seg=lambda num,typ,body: struct.pack('>IBBBI',num,typ,0,1,len(body))+body
    info=struct.pack('>IIIIBH',w,h,0,0,0,0)
    region=struct.pack('>IIIIB',w,h,0,0,0)+bytes([1])+data
    return seg(0,48,info)+seg(1,38,region)
def main():
    kind,pages,kb,dpi,out=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]),int(sys.argv[4]),sys.argv[5]
    nested='nested' in kind
    q=tune(kb*1024,dpi) if kind.startswith('jpg') else 0
    off={}; f=open(out,'wb'); f.write(b'%PDF-1.7\n%\xe2\xe3\xcf\xd3\n')
    def obj(num,head,stream=None):
        off[num]=f.tell(); f.write(b'%d 0 obj\n'%num)
        if stream is None: f.write(head+b'\nendobj\n')
        else: f.write(head[:-2]+b'/Length %d>>\nstream\n'%len(stream)); f.write(stream); f.write(b'\nendstream\nendobj\n')
    nx=3; kids=[]; parents=[]
    fan=10; pbase=3+pages*3
    with ProcessPoolExecutor(8) as ex:
        for i,(size,flt,data) in enumerate(ex.map(make,[(kind,n,dpi,q) for n in range(1,pages+1)],chunksize=2)):
            par=pbase+i//fan if nested else 2
            p,c,im=nx,nx+1,nx+2; nx+=3; kids.append(p)
            obj(p,b'<</Type/Page/Parent %d 0 R/MediaBox[0 0 595 842]/Contents %d 0 R/Resources<</XObject<</I %d 0 R>>>>>>'%(par,c,im))
            obj(c,b'<<>>',b'q 595 0 0 842 0 0 cm /I Do Q')
            fl={'DCT':b'/DCTDecode','JPX':b'/JPXDecode','JBIG2':b'/JBIG2Decode'}[flt]
            cs=b'/DeviceGray/BitsPerComponent 1' if flt=='JBIG2' else b'/DeviceRGB/BitsPerComponent 8'
            obj(im,b'<</Type/XObject/Subtype/Image/Width %d/Height %d/ColorSpace%s/Filter%s>>'%(size[0],size[1],cs,fl),data)
    if nested:
        for g in range(0,pages,fan):
            k=kids[g:g+fan]; parents.append(nx); obj(nx,b'<</Type/Pages/Parent 2 0 R/Count %d/Kids[%s]>>'%(len(k),b' '.join(b'%d 0 R'%x for x in k))); nx+=1
    top=parents or kids
    obj(2,b'<</Type/Pages/Count %d/Kids[%s]>>'%(pages,b' '.join(b'%d 0 R'%x for x in top)))
    obj(1,b'<</Type/Catalog/Pages 2 0 R>>')
    x=f.tell(); f.write(b'xref\n0 %d\n0000000000 65535 f \n'%nx)
    for k in range(1,nx): f.write(b'%010d 00000 n \n'%off[k])
    f.write(b'trailer\n<</Size %d/Root 1 0 R>>\nstartxref\n%d\n%%%%EOF\n'%(nx,x)); f.close()
    print(out,os.path.getsize(out),'bytes q',q)
if __name__=='__main__': main()
