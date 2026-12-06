"""Gera as imagens da chave da abertura a partir das fotos originais.

Uso:  python3 shared/chave/gerador/imagens.py
Entradas: shared/chave/frente.webp e verso.webp (fotos recortadas).
Saídas (4x de 116 x 288, para ficar nítido em tela de iPhone):
  frente-p.webp, verso-p.webp: o plástico preto em tom acetinado e escuro,
    sem os blocos de compressão da foto; cromado, brasão, LED e ícones intactos.
  corpo.webp: silhueta em plástico para as camadas de dentro.
"""
import os
import numpy as np
from PIL import Image, ImageFilter
AQUI=os.path.dirname(os.path.abspath(__file__))
PASTA=os.path.abspath(os.path.join(AQUI,'..'))
W,H=464,1152                       # 4x de 116 x 288
ESCURO=np.array([17,18,21.0])      # preto do plástico (um pouco frio)
LUZ=np.array([52,54,60.0])         # brilho suave das laterais

def ampliar(src):
    im=Image.open(os.path.join(PASTA,src)).convert('RGBA')
    up=im.resize((W,H),Image.LANCZOS)
    # tira os blocos de JPEG nas áreas lisas e mantém as bordas nítidas
    a=np.asarray(up).astype(float)
    suave=np.asarray(up.filter(ImageFilter.GaussianBlur(1.6))).astype(float)
    lum=a[...,:3].mean(-1)
    gx=np.abs(np.diff(lum,axis=1,append=lum[:,-1:])); gy=np.abs(np.diff(lum,axis=0,append=lum[-1:]))
    borda=np.clip((np.maximum(gx,gy)-6)/18,0,1)
    borda=np.asarray(Image.fromarray((borda*255).astype('uint8')).filter(ImageFilter.MaxFilter(3))).astype(float)/255
    rgb=suave[...,:3]*(1-borda[...,None])+a[...,:3]*borda[...,None]
    out=Image.fromarray(np.dstack([rgb,a[...,3]]).clip(0,255).astype('uint8'),'RGBA')
    return out.filter(ImageFilter.UnsharpMask(radius=1.4,percent=70,threshold=2))

def plastico(src,dst,lados=True):
    im=ampliar(src); a=np.asarray(im).astype(float)
    rgb=a[...,:3]; al=a[...,3]
    lum=rgb.mean(-1); sat=rgb.max(-1)-rgb.min(-1)
    peso=np.clip((80-lum)/80,0,1)*np.clip((40-sat)/40,0,1)
    yy,xx=np.mgrid[0:H,0:W]
    if lados: luz=np.exp(-((xx/W-0.11)/0.08)**2)+0.8*np.exp(-((xx/W-0.89)/0.09)**2)
    else: luz=0.35*np.exp(-((xx/W-0.5)/0.5)**2)
    luz=luz*0.6+0.15*np.exp(-((yy/H-0.22)/0.3)**2)
    alvo=ESCURO+(LUZ-ESCURO)*np.clip(luz,0,1)[...,None]
    # plástico: tom acetinado liso. Da foto fica só o sombreado largo e os
    # detalhes fortes (vincos, emendas, reflexos); os borrões de JPEG somem.
    largo=np.asarray(Image.fromarray(rgb.clip(0,255).astype('uint8')).filter(ImageFilter.GaussianBlur(10))).astype(float)
    fino=rgb-np.asarray(Image.fromarray(rgb.clip(0,255).astype('uint8')).filter(ImageFilter.GaussianBlur(2.5))).astype(float)
    fl=fino.mean(-1,keepdims=True)
    forte=np.clip((np.abs(fl)-5)/10,0,1)              # só vincos de verdade
    novo=alvo+np.clip(largo-30,-8,40)*0.35+fl*forte*0.9
    novo=rgb+(novo-rgb)*peso[...,None]
    # grão bem fino de plástico (suavizado, não vira pixel)
    rng=np.random.default_rng(1)
    g=np.asarray(Image.fromarray((128+rng.normal(0,18,(H,W))).clip(0,255).astype('uint8')).filter(ImageFilter.GaussianBlur(0.7))).astype(float)-128
    novo+=(g*0.12*peso)[...,None]
    # borda: os pixels semitransparentes ficam no tom do plástico (sem halo claro)
    meio=((al>0)&(al<250))[...,None]
    novo=np.where(meio,np.minimum(novo,alvo+6),novo)
    Image.fromarray(np.dstack([novo,al]).clip(0,255).astype('uint8'),'RGBA').save(os.path.join(PASTA,dst),'WEBP',quality=90,method=6)
    return al

al=plastico('frente.webp','frente-p.webp')
plastico('verso.webp','verso-p.webp',lados=False)
yy,xx=np.mgrid[0:H,0:W]; borda=np.abs(xx/W-0.5)*2
g=18-8*borda**2+2*np.exp(-((yy/H-0.3)/0.4)**2)   # bordas bem escuras: some a emenda das camadas
alc=np.asarray(Image.fromarray(al.astype('uint8')).filter(ImageFilter.MinFilter(21)).filter(ImageFilter.GaussianBlur(1)))  # recolhida: fica por dentro da casca
Image.fromarray(np.dstack([g,g+1,g+4,alc]).clip(0,255).astype('uint8'),'RGBA').save(os.path.join(PASTA,'corpo.webp'),'WEBP',quality=88,method=6)
print('ok')
