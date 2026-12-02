# Gera as "peças" de arte das teclas (rode só se quiser mudar o visual):
#   python ferramentas/gerar_arte.py <pasta-arte> [fundo.png]
#   fundo.rgba            fundo 196x196 (o seu PNG, ou um padrão desenhado aqui)
#   glifo-<tipo>-<estado>.rgba   camada transparente com o ícone (196x196)
#   fonte-rotulo.json / fonte-numero.json   atlas de letras (máscaras alfa)
# Formato .rgba: bytes RGBA crus, 196*196*4 (simples de ler no Node).
import sys, os, json, base64, math
import random
from PIL import Image, ImageDraw, ImageFont, ImageFilter

S = 196
K = 4                      # supersampling
OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)

# ---------- cores ----------
AMARELO = (250, 212, 45)    # microfone
AZUL    = (40, 170, 240)    # cadeado
TEAL    = (45, 190, 175)    # pessoa
LIMA    = (182, 230, 40)    # spotify / grade
BRANCO  = (245, 248, 250)
APAGADO = (128, 150, 156)
OFFLINE = (88, 104, 110)
VERMELHO = (232, 72, 60)

def salvar_rgba(img, nome):
    with open(os.path.join(OUT, nome), "wb") as f:
        f.write(img.convert("RGBA").tobytes())

def camada():
    return Image.new("RGBA", (S * K, S * K), (0, 0, 0, 0))

def k(*v):
    return [x * K for x in v]

def finalizar(big):
    return big.resize((S, S), Image.LANCZOS)

def brilho(img, cor, raio=10, forca=0.55):
    """halo suave atrás do ícone aceso"""
    a = img.split()[3].filter(ImageFilter.GaussianBlur(raio * K))
    halo = Image.new("RGBA", img.size, cor + (0,))
    halo.putalpha(a.point(lambda v: int(v * forca)))
    return Image.alpha_composite(halo, img)

def risco(img):
    big = img.resize((S * K, S * K), Image.LANCZOS)
    d = ImageDraw.Draw(big)
    d.line(k(58, 42, 138, 132), fill=VERMELHO + (255,), width=7 * K)
    return finalizar(big)

# ---------- glifos ----------
CX, CY = 98, 86   # centro do ícone (um pouco acima: embaixo fica o rótulo)

def lampada(estado):
    img = camada(); d = ImageDraw.Draw(img)
    cor = {"on": AMARELO, "off": APAGADO, "offline": OFFLINE}[estado]
    r = 25
    if estado == "on":
        d.ellipse(k(CX - r, CY - r - 6, CX + r, CY + r - 6), fill=cor + (255,))
        d.polygon(k(CX - 17, CY + 8, CX + 17, CY + 8, CX + 12, CY + 26, CX - 12, CY + 26), fill=cor + (255,))
        for i, ang in enumerate([-90, -50, -130, -10, -170]):
            a = math.radians(ang); r1, r2 = r + 9, r + 18
            d.line(k(CX + math.cos(a) * r1, CY - 6 + math.sin(a) * r1, CX + math.cos(a) * r2, CY - 6 + math.sin(a) * r2), fill=cor + (255,), width=5 * K)
    else:
        w = 5
        d.arc(k(CX - r, CY - r - 6, CX + r, CY + r - 6), start=135, end=45, fill=cor + (255,), width=w * K)
        d.line(k(CX - 17.5, CY + 11, CX - 12, CY + 26), fill=cor + (255,), width=w * K)
        d.line(k(CX + 17.5, CY + 11, CX + 12, CY + 26), fill=cor + (255,), width=w * K)
    d.rounded_rectangle(k(CX - 13, CY + 30, CX + 13, CY + 36), radius=3 * K, fill=cor + (255,))
    d.rounded_rectangle(k(CX - 9, CY + 40, CX + 9, CY + 46), radius=3 * K, fill=cor + (255,))
    img = finalizar(img)
    if estado == "on": img = brilho(img, AMARELO)
    if estado == "offline": img = risco(img)
    return img

def fita_led(estado):
    img = camada(); d = ImageDraw.Draw(img)
    cor = {"on": AZUL, "off": APAGADO, "offline": OFFLINE}[estado]
    # fita em "S" estilizada: duas barras arredondadas com leds
    for i, y in enumerate([CY - 22, CY + 12]):
        x0, x1 = CX - 42 + (i * 10), CX + 42 - ((1 - i) * 10)
        if estado == "on":
            d.rounded_rectangle(k(x0, y, x1, y + 20), radius=10 * K, fill=cor + (255,))
            for j in range(5):
                lx = x0 + 12 + j * ((x1 - x0 - 24) / 4)
                d.rounded_rectangle(k(lx - 4, y + 6, lx + 4, y + 14), radius=2 * K, fill=BRANCO + (255,))
        else:
            d.rounded_rectangle(k(x0, y, x1, y + 20), radius=10 * K, outline=cor + (255,), width=4 * K)
            for j in range(5):
                lx = x0 + 12 + j * ((x1 - x0 - 24) / 4)
                d.rounded_rectangle(k(lx - 3, y + 7, lx + 3, y + 13), radius=2 * K, fill=cor + (255,))
    img = finalizar(img)
    if estado == "on": img = brilho(img, AZUL)
    if estado == "offline": img = risco(img)
    return img

def ventilador(estado):
    cor = {"on": TEAL, "off": APAGADO, "offline": OFFLINE}[estado]
    big = camada()
    for ang in (0, 120, 240):
        pa = camada(); d = ImageDraw.Draw(pa)
        box = k(CX - 13, CY - 46, CX + 13, CY - 6)
        if estado == "on": d.ellipse(box, fill=cor + (255,))
        else: d.ellipse(box, outline=cor + (255,), width=4 * K)
        pa = pa.rotate(ang, center=(CX * K, CY * K), resample=Image.BICUBIC)
        big = Image.alpha_composite(big, pa)
    d = ImageDraw.Draw(big)
    d.ellipse(k(CX - 9, CY - 9, CX + 9, CY + 9), fill=cor + (255,))
    d.ellipse(k(CX - 3.5, CY - 3.5, CX + 3.5, CY + 3.5), fill=(20, 40, 45, 255))
    img = finalizar(big)
    if estado == "on": img = brilho(img, TEAL)
    if estado == "offline": img = risco(img)
    return img

def tomada(estado):
    img = camada(); d = ImageDraw.Draw(img)
    cor = {"on": LIMA, "off": APAGADO, "offline": OFFLINE}[estado]
    r = 36
    if estado == "on":
        d.ellipse(k(CX - r, CY - r, CX + r, CY + r), fill=cor + (255,))
        furo = (25, 45, 50, 255)
    else:
        d.ellipse(k(CX - r, CY - r, CX + r, CY + r), outline=cor + (255,), width=5 * K)
        furo = cor + (255,)
    for dx in (-13, 13):
        d.ellipse(k(CX + dx - 6, CY - 8, CX + dx + 6, CY + 4), fill=furo)
    d.ellipse(k(CX - 5, CY + 10, CX + 5, CY + 20), fill=furo)
    img = finalizar(img)
    if estado == "on": img = brilho(img, LIMA)
    if estado == "offline": img = risco(img)
    return img

def termometro():
    img = camada(); d = ImageDraw.Draw(img)
    cx, top = 98, 34
    d.rounded_rectangle(k(cx - 6, top, cx + 6, top + 30), radius=6 * K, outline=BRANCO + (235,), width=3 * K)
    d.ellipse(k(cx - 10, top + 24, cx + 10, top + 44), fill=BRANCO + (235,))
    d.rectangle(k(cx - 2, top + 12, cx + 2, top + 28), fill=BRANCO + (235,))
    return finalizar(img)

# ---------- fundo ----------
def fundo_padrao():
    """disco escuro com anel de marcações e um brilho quente embaixo"""
    big = Image.new("RGBA", (S * K, S * K), (14, 21, 25, 255))
    d = ImageDraw.Draw(big)
    c, R = 98, 88
    for i in range(60):  # disco em degradê radial
        t = i / 59
        r = R * (1 - t)
        cor = tuple(int(a + (b - a) * t) for a, b in zip((15, 28, 32), (32, 56, 62)))
        d.ellipse(k(c - r, c - r, c + r, c + r), fill=cor + (255,))
    # brilho quente embaixo
    glow = Image.new("RGBA", big.size, (0, 0, 0, 0))
    ImageDraw.Draw(glow).ellipse(k(c - 60, 150, c + 60, 220), fill=(235, 105, 35, 170))
    glow = glow.filter(ImageFilter.GaussianBlur(16 * K))
    mask = Image.new("L", big.size, 0)
    ImageDraw.Draw(mask).ellipse(k(c - R, c - R, c + R, c + R), fill=255)
    big.paste(glow, (0, 0), Image.composite(glow.split()[3], Image.new("L", big.size, 0), mask))
    # faíscas
    rnd = random.Random(7)
    d = ImageDraw.Draw(big)
    for _ in range(90):
        ang = rnd.uniform(0.15, 0.85) * math.pi
        dist = rnd.uniform(25, R - 8)
        x, y = c + math.cos(ang) * dist, c + math.sin(ang) * dist
        if y < 160 and abs(x - c) < 62: continue  # deixa livre a faixa do rótulo
        rr = rnd.uniform(0.6, 1.5)
        d.ellipse(k(x - rr, y - rr, x + rr, y + rr), fill=(255, rnd.randint(120, 190), 60, rnd.randint(90, 220)))
    # anel: dois traços finos e marcações entre eles
    d.ellipse(k(c - R, c - R, c + R, c + R), outline=TEAL + (150,), width=2 * K)
    d.ellipse(k(c - R + 9, c - R + 9, c + R - 9, c + R - 9), outline=TEAL + (70,), width=1 * K)
    for i in range(72):
        a = math.radians(i * 5)
        r1, r2 = R - 7, R - 3 if i % 2 else R - 2
        d.line(k(c + math.cos(a) * r1, c + math.sin(a) * r1, c + math.cos(a) * r2, c + math.sin(a) * r2),
               fill=TEAL + (120 if i % 2 else 170,), width=K)
    return finalizar(big)

fundo = Image.open(sys.argv[2]).convert("RGBA").resize((S, S)) if len(sys.argv) > 2 else fundo_padrao()
salvar_rgba(fundo, "fundo.rgba")

GLIFOS = {"lampada": lampada, "led": fita_led, "ventilador": ventilador, "tomada": tomada}
for nome, fn in GLIFOS.items():
    for estado in ("on", "off", "offline"):
        salvar_rgba(fn(estado), f"glifo-{nome}-{estado}.rgba")
salvar_rgba(termometro(), "glifo-termometro.rgba")

# ---------- fontes (atlas de máscaras alfa) ----------
# Barlow Semi Condensed (SIL Open Font License) — ver ferramentas/fontes/OFL.txt
FONTES = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fontes")
def atlas(tamanho, chars, variacao, arquivo):
    f = ImageFont.truetype(os.path.join(FONTES, f"BarlowSemiCondensed-{variacao}.ttf"), tamanho * K)
    asc, desc = f.getmetrics()
    altura = (asc + desc) // K + 2
    out = {"altura": altura, "base": asc // K, "glifos": {}}
    for ch in chars:
        larg = math.ceil(f.getlength(ch) / K) + 2
        im = Image.new("L", (larg * K, altura * K), 0)
        ImageDraw.Draw(im).text((K, 0), ch, font=f, fill=255)
        im = im.resize((larg, altura), Image.LANCZOS)
        out["glifos"][ch] = {"w": larg, "a": base64.b64encode(im.tobytes()).decode()}
    json.dump(out, open(os.path.join(OUT, arquivo), "w"))

atlas(19, "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 -·./&+()!'#:", "SemiBold", "fonte-rotulo.json")
atlas(64, "0123456789-°", "Bold", "fonte-numero.json")

# prévia para conferência
prev = Image.new("RGBA", (S * 5, S * 3), (90, 90, 90, 255))
for i, nome in enumerate(GLIFOS):
    for j, estado in enumerate(("on", "off", "offline")):
        g = Image.frombytes("RGBA", (S, S), open(os.path.join(OUT, f"glifo-{nome}-{estado}.rgba"), "rb").read())
        prev.paste(Image.alpha_composite(fundo, g), (i * S, j * S))
t = Image.frombytes("RGBA", (S, S), open(os.path.join(OUT, "glifo-termometro.rgba"), "rb").read())
prev.paste(Image.alpha_composite(fundo, t), (4 * S, 0))
prev.save(os.path.join(OUT, "_previa.png"))
print("ok", sorted(os.listdir(OUT)))
