"""
The front page header's contrast (Forge, after send-24): the cream "For vendors" and "Sign in" and the wordmark's
gold "Yes" over the hero photo, through the page's own plum veils, at every width from 320 to 1600 px. For each
width it takes the BRIGHTEST pixel behind each piece of text (stricter than an average) and prints the lowest
contrast found. Keep HEADER_VEIL in apps/web/src/sales/SalesPage.tsx and `ours` below in step.

  python tools/sales/header_contrast.py now    # the veil before (send-22)
  python tools/sales/header_contrast.py ours   # the veil now (must print 4.5 or more for both)

Needs Pillow. Reads the hero images in apps/web/public/marketing.
"""
import sys
from PIL import Image
import os
D=os.path.join(os.path.dirname(__file__),'..','..','apps','web','public','marketing')+os.sep
DESK=Image.open(D+'sales-hero-1280.webp').convert('RGB'); PHONE=Image.open(D+'sales-hero-phone-390.webp').convert('RGB')
PLUM=(46,29,40)
def lin(c):
    c=c/255; return c/12.92 if c<=0.04045 else ((c+0.055)/1.055)**2.4
def L(rgb): r,g,b=[lin(x) for x in rgb]; return 0.2126*r+0.7152*g+0.0722*b
def over(px,a): return tuple(p*(1-a)+q*a for p,q in zip(px,PLUM))
def ramp(stops,x):
    # stops: list of (pos, alpha), pos in px
    if x<=stops[0][0]: return stops[0][1]
    for (p0,a0),(p1,a1) in zip(stops,stops[1:]):
        if x<=p1: return a0+(a1-a0)*(x-p0)/(p1-p0) if p1>p0 else a1
    return stops[-1][1]
CREAM=L((251,241,232)); GOLD=L((226,196,142))
def cr(a,b): a,b=max(a,b),min(a,b); return (a+.05)/(b+.05)
def worst(W, top):
    phone=W<640; box=min(W,1280); left=(W-box)/2
    H=56 if phone else 72; pad=16 if phone else 64
    hdr_left=(W-min(W,1280))/2  # header max-w 1280 centred too
    img=PHONE if phone else DESK
    iw,ih=img.size; s=max(box/iw,720/ih); sw,sh=iw*s,ih*s
    ox=(sw-box)/2 if phone else (sw-box)  # object-center / object-right
    oy=(sh-720)/2
    tstops=top(phone)
    regions={'wordmark':(hdr_left+pad, hdr_left+pad+140, GOLD), 'nav':(hdr_left+min(W,1280)-pad-200, hdr_left+min(W,1280)-pad, CREAM)}
    out={}
    for name,(x0,x1,txt) in regions.items():
        mx=0
        for y in range(H//2-11, H//2+11, 2):
            for x in range(int(x0), int(x1), 3):
                bx=x-left
                if bx<0 or bx>=box: px=PLUM; 
                else:
                    sx=min(iw-1,int((bx+ox)/s)); sy=min(ih-1,int((y+oy)/s)); px=img.getpixel((sx,sy))
                    a_top=ramp(tstops,y)
                    if phone: a_side=0  # the phone's bottom veil is 0 above 36% from top
                    else: a_side=ramp([(0,1),(.30*box,.9),(.48*box,.55),(.66*box,0)],bx)
                    px=over(over(px,a_top),a_side)
                mx=max(mx,L(px))
        out[name]=round(cr(txt,mx),2)
    return out
def now(phone): return [(0,.6),(0.14*720,0)] if phone else [(0,.55),(0.16*720,0)]
def cand(a,hold,fade):
    return lambda phone: [(0,a),(hold,a),(fade,0)]
which=sys.argv[1] if len(sys.argv)>1 else 'ours'
widths=list(range(320,1601,8))+[375,390,1280]
if which=='now': tops={'now':now}
elif which=='ours': tops={'ours (.78 to 72px, clear by 140px)':cand(.78,72,140)}
else:
    tops={}
    for a in [.62,.66,.7,.74,.78]:
        for fade in [116,140]:
            tops[f'a{a} hold72 fade{fade}']=cand(a,72,fade)
for k,t in tops.items():
    wm=min((worst(W,t)['wordmark'],W) for W in widths); nv=min((worst(W,t)['nav'],W) for W in widths)
    print(k,'wordmark(gold) min',wm,' nav(cream) min',nv)
