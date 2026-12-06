"""Gera as camadas da chave 3D da abertura da Central (app/index.html).

Uso:  python3 shared/chave/gerador/gera.py
Troca, no app/index.html, tudo o que está dentro de <div class="cf-giro">.

Formato: perfil lateral medido no modelo 3D (perfil.json). A frente é uma
superfície contínua feita de tiras da foto: no meio a faixa cromada, na
altura do perfil; dos lados, painéis inclinados que descem até a lateral
(o "ombro" arredondado do corte do modelo). Sem degraus: com degraus a faixa
parecia uma segunda chave flutuando ao girar. O corpo por dentro é preto
liso (sem cópias da foto, que viravam "fantasmas" vistos de lado).
Leve para o celular: nada de mask nem filter (pesam muito no iPhone). O corpo
usa corpo.webp (silhueta já em plástico) e o reflexo só vai nas tiras da
faixa onde a foto é opaca. Imagens: frente-p.webp e verso-p.webp (preto
acetinado de plástico). CSS em app/assets/central.css (.cf-c, .cf-p, .cf-fx).
"""
import numpy as np, math, json, os, sys
from PIL import Image
AQUI=os.path.dirname(os.path.abspath(__file__))
RAIZ=os.path.abspath(os.path.join(AQUI,'..','..','..'))
P=json.load(open(os.path.join(AQUI,'perfil.json')))
u0=np.array(P['u']); hi0=np.array(P['hi']); lo0=np.array(P['lo'])
k=np.ones(9)/9
suav=lambda a: np.convolve(np.pad(a,4,mode='edge'),k,mode='valid')
hi0=suav(hi0); lo0=suav(lo0)
hi=lambda u: float(np.interp(u,u0,hi0))
lo=lambda u: float(np.interp(u,u0,lo0))

WPX=116; L=116*824/332          # chave na tela (px)
T=round(0.234*L)                # espessura: 23,4% do comprimento (modelo)
BAND=(18.0,75.0)                # faixa cromada no x da foto (%)
DESCE=0.2                       # quanto os lados descem em relação à faixa (fração de T)
# arredondado das costas (vista da ponta): largura x altura, só embaixo
WB=[(0,.55),(.05,.85),(.1,.94),(.2,.99),(.3,1),(1,1)]
wb=lambda h: float(np.interp(h,[a for a,b in WB],[b for a,b in WB]))
rows=[0,.04,.1,.2,.33,.47,.61,.74,.86,.95,1]
z=lambda h:(h-0.5)*T
f=lambda v:('%.2f'%v).rstrip('0').rstrip('.')
ycss=lambda u:(1-u)*100         # brasão em cima
hiPL=lambda u: float(np.interp(u,rows,[hi(r) for r in rows]))
loPL=lambda u: max(float(np.interp(u,rows,[lo(r) for r in rows])),float(np.interp(u,[0,.04,.1,.2,.95,.985,1],[lo(r) for r in [0,.04,.1,.2,.95,.985,1]])))
desce=lambda u: min(DESCE,0.45*(hi(u)-lo(u)))     # nas pontas desce menos
desPL=lambda u: float(np.interp(u,rows,[desce(r) for r in rows]))
EPS=1.2/T
ALFA=np.asarray(Image.open(os.path.join(RAIZ,'shared','chave','frente-p.webp')).convert('RGBA'))[...,3]
def opaca(x0,x1,ua,ub):
    hh,ww=ALFA.shape
    r=ALFA[int(ycss(ub)/100*hh):int(ycss(ua)/100*hh)+1,int(x0/100*ww):int(x1/100*ww)+1]
    return r.size>0 and r.min()>=250
html=[]
us=np.linspace(0,1,2001)

def camada(h,cond,l,r,cor):
    ok=[u for u in us if cond(u)]
    if not ok: return
    ua,ub=min(ok),max(ok)
    X=l/100*WPX; Wd=(100-l-r)/100*WPX
    Y=ycss(ub)/100*L; Hd=(ycss(ua)-ycss(ub))/100*L
    if Hd<1: return
    html.append(f'<i class="cf-c" style="--x:{f(X)}px;--y:{f(Y)}px;--w:{f(Wd)}px;--h:{f(Hd)}px;--z:{f(z(h))}px"></i>')

# --- corpo: preto liso. Camadas inteiras até a borda de baixo dos painéis,
#     e um miolo da largura da faixa até a faixa. ---
STEP=3.2
n=int(T/STEP)
for i in range(n):
    h=(i+.5)/n
    cor=None
    m=(1-wb(h))*50
    camada(h,lambda u:loPL(u)+EPS<=h<=hiPL(u)-desPL(u)-EPS,m,m,cor)
    if h>0.3:
        camada(h,lambda u:hiPL(u)-desPL(u)-EPS<h<=hiPL(u)-EPS and h>=loPL(u)+EPS,BAND[0]+2,100-BAND[1]+2,cor)

def peca(cls,ua,ub,zfun,lr=(0,0),ay=0.0,filhos='',verso=False):
    yt,yb=ycss(ub),ycss(ua)
    zt,zb=zfun(ub),zfun(ua)
    dy=(yb-yt)/100*L
    ax=math.atan2(zb-zt,dy)
    t=max(0,yt-.3); bo=max(0,100-yb-.3)
    X=lr[0]/100*WPX; Wd=(100-lr[0]-lr[1])/100*WPX; Y=t/100*L; Hd=(100-t-bo)/100*L
    zc=(zt+zb)/2+0.3
    if filhos: filhos=f'<span class="cf-fx-in" style="left:{f(-X)}px;top:{f(-Y)}px">{filhos}</span>'
    sx=1/math.cos(ay)
    return (f'<i class="{cls}" style="--x:{f(X)}px;--y:{f(Y)}px;--w:{f(Wd)}px;--h:{f(Hd)}px;--z:{f(zc)}px;'
            f'--a:{f(math.degrees(ax))}deg;--s:{f(1/math.cos(ax))};--ay:{f(math.degrees(ay))}deg;--sx:{f(sx)}">{filhos}</i>')

faixa=lambda u: z(hiPL(u))
# --- costas ---
# as costas são retas no meio: poucas tiras bastam
rows_v=[0,.04,.1,.2,.95,.985,1]
loV=lambda u: float(np.interp(u,rows_v,[lo(r) for r in rows_v]))
for a,b in zip(rows_v[:-1],rows_v[1:]):
    html.append(peca('cf-p cf-v',a,b,lambda u:(0.5-loV(u))*T))
# --- frente: faixa + painéis laterais inclinados ---
for a,b in zip(rows[:-1],rows[1:]):
    cls='cf-p cf-brilho' if opaca(BAND[0],BAND[1],a,b) else 'cf-p'
    html.append(peca(cls,a,b,faixa,lr=(BAND[0],100-BAND[1])))
    um=(a+b)/2; d=desce(um)*T
    for lado,(x0,x1) in (('e',(0,BAND[0])),('d',(BAND[1],100))):
        wpx=(x1-x0)/100*WPX
        ay=math.atan2(d,wpx)*(1 if lado=='e' else -1)
        html.append(peca('cf-p',a,b,lambda u:z(hiPL(u))-desce(u)*T/2,lr=(x0,100-x1),ay=ay))
# --- efeitos, na superfície da faixa ---
html.append(peca('cf-fx',.575,.80,faixa,lr=(BAND[0],100-BAND[1]),filhos='<i class="cf-aperto"></i><i class="cf-led"></i><i class="cf-halo"></i>'))
html.append(peca('cf-fx',.84,.99,faixa,lr=(BAND[0],100-BAND[1]),filhos='<i class="cf-brasao"></i>'))

print('espessura',T,'px; elementos',len(html),file=sys.stderr)
idx=os.path.join(RAIZ,'app','index.html')
pag=open(idx,encoding='utf-8').read()
ini='<div class="cf-flutua"><div class="cf-giro">'
a=pag.index(ini)+len(ini); b=pag.index('        </div></div>\n      </div>',a)
pag=pag[:a]+'\n'+'\n'.join('          '+x for x in html)+'\n'+pag[b:]
open(idx,'w',encoding='utf-8').write(pag)
