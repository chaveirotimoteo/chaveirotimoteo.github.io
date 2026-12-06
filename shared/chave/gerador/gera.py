"""Gera as camadas da chave 3D da abertura da Central (app/index.html).

Uso:  python3 shared/chave/gerador/gera.py
Ele troca, no app/index.html, tudo o que está dentro de <div class="cf-giro">.

O formato vem de perfil.json (perfil lateral medido no modelo 3D) e da tabela
WH abaixo (corte transversal visto da ponta). O CSS fica em
app/assets/central.css (.cf-c, .cf-p, .cf-fx).
"""
import numpy as np, math, json, os, re, sys
AQUI=os.path.dirname(os.path.abspath(__file__))
RAIZ=os.path.abspath(os.path.join(AQUI,'..','..','..'))
P=json.load(open(os.path.join(AQUI,'perfil.json')))
u0=np.array(P['u']); hi0=np.array(P['hi']); lo0=np.array(P['lo'])
k=np.ones(9)/9
def suav(a): return np.convolve(np.pad(a,4,mode='edge'),k,mode='valid')
hi0=suav(hi0); lo0=suav(lo0)
hi=lambda u: float(np.interp(u,u0,hi0))
lo=lambda u: float(np.interp(u,u0,lo0))
WPX=116
L=116*824/332          # altura da chave na tela (px)
T=round(0.234*L)       # espessura, proporção do modelo
SIDE=0.62              # altura das laterais (fora da faixa cromada)
BAND=(18.0,75.0)       # faixa cromada no x da foto (%)
# corte transversal (vista da ponta): largura x altura
WH=[(0,.30),(.06,.80),(.1,.92),(.2,.98),(.3,1),(.6,1),(.62,.97),(.7,.80),(.8,.66),(.9,.6),(1,.57)]
def w(h): return float(np.interp(h,[a for a,b in WH],[b for a,b in WH]))
z=lambda h:(h-0.5)*T
f=lambda v:('%.2f'%v).rstrip('0').rstrip('.')
ycss=lambda u:(1-u)*100   # brasão em cima
FR='../shared/chave/frente.webp?v=4'; VE='../shared/chave/verso.webp?v=2'

rows=[0,.015,.035,.06,.1,.16,.24,.33,.43,.53,.63,.72,.8,.87,.925,.96,.985,1]
html=[]
EPS=1.3/T
hiPL=lambda u: float(np.interp(u,rows,[hi(r) for r in rows]))
loPL=lambda u: float(np.interp(u,rows,[lo(r) for r in rows]))
# --- corpo: camadas escuras (laterais), cortadas pelo perfil ---
STEP=2.2
n=int(T/STEP)
us=np.linspace(0,1,2001)
for i in range(n):
    h=(i+.5)/n
    ok=[u for u in us if loPL(u)+EPS<=h<=hiPL(u)-EPS]
    if not ok: continue
    ua,ub=min(ok),max(ok)
    top=ycss(ub); bot=100-ycss(ua)
    ww=w(h)
    if h>SIDE:
        c=(BAND[0]+BAND[1])/2; half=max(ww*100/2,(BAND[1]-BAND[0])/2)
        l=max(0,c-half); r=max(0,100-(c+half))
    else:
        l=r=(1-ww)*50
    cromo=h>0.86
    b=0.42 if cromo else 0.05+0.09*math.sin(math.pi*min(h,SIDE)/SIDE)
    cls='cf-c cf-cromo' if cromo else 'cf-c'
    X=l/100*WPX; Y=top/100*L; Wd=(100-l-r)/100*WPX; Hd=(100-top-bot)/100*L
    html.append(f'<i class="{cls}" style="--x:{f(X)}px;--y:{f(Y)}px;--w:{f(Wd)}px;--h:{f(Hd)}px;--z:{f(z(h))}px;--b:{f(b)}"></i>')

def peca(cls,ua,ub,hfun,verso=False,lr=(0,0),filhos='',extra=''):
    yt,yb=ycss(ub),ycss(ua)               # yt < yb (px% de cima para baixo)
    if verso: zt,zb=(0.5-lo(ub))*T,(0.5-lo(ua))*T
    else: zt,zb=z(hfun(ub)),z(hfun(ua))
    dy=(yb-yt)/100*L
    ang=math.atan2(zb-zt,dy)
    s=1/math.cos(ang)
    zc=(zt+zb)/2+(0.35 if not verso else 0.35)
    o=(yt+yb)/2
    # sobreposição mínima entre tiras para não abrir fresta
    t=max(0,yt-.25); bo=max(0,100-yb-.25)
    X=lr[0]/100*WPX; Wd=(100-lr[0]-lr[1])/100*WPX; Y=t/100*L; Hd=(100-t-bo)/100*L
    if filhos: filhos=f'<span class="cf-fx-in" style="left:{f(-X)}px;top:{f(-Y)}px">{filhos}</span>'
    return (f'<i class="{cls}" style="--x:{f(X)}px;--y:{f(Y)}px;--w:{f(Wd)}px;--h:{f(Hd)}px;--z:{f(zc)}px;--a:{f(math.degrees(ang))}deg;--s:{f(s)}{extra}">{filhos}</i>')

lado=lambda u:min(hi(u),SIDE)
# --- verso (costas) em tiras ---
for a,b in zip(rows[:-1],rows[1:]):
    html.append(peca('cf-p cf-v',a,b,None,verso=True))
# --- frente: tira inteira na altura das laterais + faixa cromada por cima ---
for a,b in zip(rows[:-1],rows[1:]):
    html.append(peca('cf-p',a,b,lado))
for a,b in zip(rows[:-1],rows[1:]):
    um=(a+b)/2
    if max(hi(a),hi(b),hi(um))<=SIDE+0.02: continue
    hb=lambda u:max(hi(u),SIDE)
    html.append(peca('cf-p cf-faixa',a,b,hb,lr=(BAND[0],100-BAND[1])))
# --- ombros: degraus de foto entre a lateral e a faixa (corte do modelo) ---
c=(BAND[0]+BAND[1])/2
for Lv in (0.72,0.82):
    half=max(w(Lv)*50,(BAND[1]-BAND[0])/2+1.5)
    for a,b in zip(rows[:-1],rows[1:]):
        um=(a+b)/2
        if max(hiPL(a),hiPL(b),hiPL(um))<=Lv+0.02: continue
        html.append(peca('cf-p cf-ombro',a,b,lambda u,Lv=Lv:max(SIDE,min(hi(u),Lv)),lr=(c-half,100-(c+half))))
# --- efeitos: planos próprios na altura da superfície ---
def plano(cls,ua,ub,hfun,filhos):
    return peca('cf-fx '+cls,ua,ub,hfun,filhos=filhos)
hb=lambda u:max(hi(u),SIDE)
html.append(plano('cf-fx-botao',.575,.80,hb,'<i class="cf-aperto"></i><i class="cf-led"></i><i class="cf-halo"></i>'))
html.append(plano('cf-fx-brasao',.84,.99,hb,'<i class="cf-brasao"></i>'))
print('espessura',T,'px; elementos',len(html),file=sys.stderr)
idx=os.path.join(RAIZ,'app','index.html')
pag=open(idx,encoding='utf-8').read()
ini='<div class="cf-flutua"><div class="cf-giro">'
a=pag.index(ini)+len(ini); b=pag.index('        </div></div>\n      </div>',a)
pag=pag[:a]+'\n'+'\n'.join('          '+x for x in html)+'\n'+pag[b:]
open(idx,'w',encoding='utf-8').write(pag)
