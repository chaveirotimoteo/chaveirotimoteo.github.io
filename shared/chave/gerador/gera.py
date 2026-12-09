"""Gera as camadas da chave 3D da abertura da Central (app/index.html).

Uso:  python3 shared/chave/gerador/gera.py
Troca, no app/index.html, tudo o que está dentro de <div class="cf-giro">.

Formato: perfil lateral medido no modelo 3D (perfil.json). A frente é uma
superfície contínua feita de tiras da foto: no meio a faixa cromada, na
altura do perfil; dos lados, painéis inclinados que descem até a lateral
(o "ombro" arredondado do corte do modelo). Sem degraus: com degraus a faixa
parecia uma segunda chave flutuando ao girar. As laterais são uma casca
lisa no contorno exato da foto (placas com skewX seguindo o perfil); por
dentro só umas poucas camadas pretas recolhidas.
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
BAND=(14.5,78.5)                # faixa cromada no x da foto (%), com folga: a borda da peça cai no plástico preto, onde o serrilhado não aparece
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
def _ponta(u):
    # nas pontas os lados não descem: senão os painéis inclinados sobravam
    # para fora da ponta como "abas" pretas quando a chave deita
    t=min(1,max(0,min((u-0.1)/0.1,(0.95-u)/0.09)))   # zero nas tiras da ponta (u<.1, u>.95)
    return t*t*(3-2*t)
desce=lambda u: min(DESCE,0.45*(hi(u)-lo(u)))*_ponta(u)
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

def camada(h,cond,l,r,cor):
    ok=[u for u in us if cond(u)]
    if not ok: return
    ua,ub=min(ok),max(ok)
    X=l/100*WPX; Wd=(100-l-r)/100*WPX
    Y=ycss(ub)/100*L; Hd=(ycss(ua)-ycss(ub))/100*L
    if Hd<1: return
    html.append(f'<i class="cf-c" style="--x:{f(X)}px;--y:{f(Y)}px;--w:{f(Wd)}px;--h:{f(Hd)}px;--z:{f(z(h))}px"></i>')

# --- corpo: pilha de camadas em plástico (corpo.webp). Camadas inteiras até a borda de baixo dos painéis,
#     e um miolo da largura da faixa até a faixa. ---
STEP=6
n=int(T/STEP)
for i in range(n):
    h=(i+.5)/n
    cor=None
    m=(1-wb(h))*50
    camada(h,lambda u:loPL(u)+EPS<=h<=hiPL(u)-desPL(u)-EPS,m,m,cor)
    if h>0.3:
        camada(h,lambda u:hiPL(u)-desPL(u)-EPS<h<=hiPL(u)-EPS and h>=loPL(u)+EPS,BAND[0]+2,100-BAND[1]+2,cor)

# --- laterais: casca lisa no contorno exato da foto (subpixel, simplificado),
#     da borda das costas até a borda dos painéis da frente, fechada nas pontas.
#     É ela que aparece de lado; as camadas de dentro ficam recolhidas. ---
hh,ww=ALFA.shape
AF=ALFA.astype(float)
def cruza(linha,lado):
    xs=np.nonzero(linha>128)[0]
    if not len(xs): return None
    if lado=='e':
        i=xs.min()
        if i==0: return 0.0
        a0,a1=linha[i-1],linha[i]; return (i-1)+(128-a0)/max(1,a1-a0)+0.5
    i=xs.max()
    if i==ww-1: return float(ww)
    a0,a1=linha[i],linha[i+1]; return i+(a0-128)/max(1,a0-a1)+0.5
def contorno(lado):
    pts=[]
    for yy in range(hh):
        x=cruza(AF[yy],lado)
        if x is not None: pts.append((x/ww*WPX,(yy+.5)/hh*L))
    return pts
def dp(pts,tol):
    if len(pts)<3: return pts
    (x0,y0),(x1,y1)=pts[0],pts[-1]; dx,dy=x1-x0,y1-y0; n=math.hypot(dx,dy) or 1
    d=[abs(dy*(x-x0)-dx*(y-y0))/n for x,y in pts[1:-1]]
    i=int(np.argmax(d))+1
    if d[i-1]<=tol: return [pts[0],pts[-1]]
    return dp(pts[:i+1],tol)[:-1]+dp(pts[i:],tol)
TOL=0.5
ce=dp(contorno('e'),TOL); cd=dp(contorno('d'),TOL)
uy=lambda y: min(1,max(0,1-y/L))
top=lambda u: z(hiPL(u))-desce(u)*T
bot=lambda u: z(loV(u))
def placa(pa,pb):
    # placa em pé ao longo do contorno, sem clip-path (o navegador ignora
    # recorte em planos 3D que se cruzam). A borda da frente e a das costas
    # mudam de altura ao longo da placa: um skewX acompanha essa inclinação,
    # então o perfil fica liso, sem degraus. Divide só onde frente e costas
    # inclinam diferente.
    (xa,ya),(xb,yb)=pa,pb
    ua,ub=uy(ya),uy(yb)
    # divide até a frente e as costas variarem em linha reta dentro de cada
    # pedaço (e com a mesma inclinação): o skewX então acompanha sem degrau
    def reto(t0,t1):
        y0,y1=ya+(yb-ya)*t0,ya+(yb-ya)*t1; u0,u1=uy(y0),uy(y1); um_=uy((y0+y1)/2)
        e1=abs(top(um_)-(top(u0)+top(u1))/2); e2=abs(bot(um_)-(bot(u0)+bot(u1))/2)
        d=abs((top(u1)-top(u0))-(bot(u1)-bot(u0)))
        return e1<0.6 and e2<0.6 and d<2.0
    cortes=[0.0,1.0]; i=0
    while i<len(cortes)-1:
        t0,t1=cortes[i],cortes[i+1]
        if not reto(t0,t1) and (t1-t0)*math.hypot(xb-xa,yb-ya)>0.6: cortes.insert(i+1,(t0+t1)/2)
        else: i+=1
    n=len(cortes)-1
    for k in range(n):
        t0,t1=cortes[k],cortes[k+1]
        x0,y0=xa+(xb-xa)*t0,ya+(yb-ya)*t0; x1,y1=xa+(xb-xa)*t1,ya+(yb-ya)*t1
        u0,u1=uy(y0),uy(y1)
        ls=math.hypot(x1-x0,y1-y0)
        if ls<0.05: continue
        zt=(top(u0)+top(u1))/2; zb=(bot(u0)+bot(u1))/2; wz=max(1.0,zt-zb)
        inc=((top(u1)-top(u0))+(bot(u1)-bot(u0)))/2      # quanto a placa sobe de 0 a 1
        sk=math.degrees(math.atan2(inc,ls))
        L2=ls+1.2                                        # sobrepõe a vizinha: sem fresta
        xc,yc=(x0+x1)/2,(y0+y1)/2
        ang=math.degrees(math.atan2(-(x1-x0),y1-y0))     # +y local aponta do ponto 0 para o 1
        html.append(f'<i class="cf-l" style="left:{f(xc-wz/2)}px;top:{f(yc-L2/2)}px;width:{f(wz)}px;height:{f(L2)}px;'
                    f'--z:{f((zt+zb)/2)}px;--r:{f(ang)}deg;--k:{f(sk)}deg;--gx:{f(-(T/2-zt))}px"></i>')
def casca():
    # anel fechado: desce pela esquerda, sobe pela direita
    anel=ce+[cd[-1]]+cd[::-1]+[ce[0]]
    for pa,pb in zip(anel[:-1],anel[1:]): placa(pa,pb)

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
casca()
# --- frente: faixa + painéis laterais inclinados ---
for a,b in zip(rows[:-1],rows[1:]):
    um=(a+b)/2
    if um<0.1 or um>0.95:
        # pontas: uma tira só, da largura toda (os lados quase não descem);
        # painéis laterais aqui sobravam para fora da ponta ao deitar
        html.append(peca('cf-p',a,b,faixa))
        continue
    cls='cf-p cf-brilho' if opaca(BAND[0],BAND[1],a,b) else 'cf-p'
    html.append(peca(cls,a,b,faixa,lr=(BAND[0],100-BAND[1])))
    d=desce(um)*T
    for lado,(x0,x1) in (('e',(0,BAND[0])),('d',(BAND[1],100))):
        wpx=(x1-x0)/100*WPX
        ay=math.atan2(d,wpx)*(1 if lado=='e' else -1)
        html.append(peca('cf-p',a,b,lambda u:z(hiPL(u))-desce(u)*T/2,lr=(x0,100-x1),ay=ay))
# --- efeitos, na superfície da faixa ---
# Um pedaço por tira da faixa, na mesma inclinação dela (um plano só cortava
# a faixa curva e o LED ficava "por baixo"). Cada pedaço mostra só a sua parte
# (overflow hidden no CSS). Faixa de cada efeito em u (0 = ponta de baixo).
EFX=[('<i class="cf-aperto"></i>',.573,.743),('<i class="cf-led"></i>',.738,.788),('<i class="cf-brasao"></i>',.834,.994)]
for a,b in zip(rows[:-1],rows[1:]):
    filhos=''.join(h for h,u0_,u1_ in EFX if u0_<b and u1_>a)
    if filhos:
        html.append(peca('cf-fx',a,b,lambda u:faixa(u)+0.5,lr=(BAND[0],100-BAND[1]),filhos=filhos))

print('espessura',T,'px; elementos',len(html),file=sys.stderr)
idx=os.path.join(RAIZ,'app','index.html')
pag=open(idx,encoding='utf-8').read()
ini='<div class="cf-flutua"><div class="cf-giro">'
a=pag.index(ini)+len(ini); b=pag.index('        </div></div>\n      </div>',a)
pag=pag[:a]+'\n'+'\n'.join('          '+x for x in html)+'\n'+pag[b:]
open(idx,'w',encoding='utf-8').write(pag)
