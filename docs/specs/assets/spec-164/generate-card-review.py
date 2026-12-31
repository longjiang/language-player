"""Build editable mockup sheets from Inkscape-rendered cover PNGs, not runtime assets."""
import base64, html, json, re, subprocess, textwrap
from pathlib import Path
ROOT = Path(__file__).resolve().parents[4]
HERE = Path(__file__).resolve().parent
TMP = ROOT / 'tmp/spec-164-covers-review'
TMP.mkdir(parents=True, exist_ok=True)
INK = '/opt/homebrew/bin/inkscape'
FONT = 'Arial, sans-serif'

def encoded(p, mime='image/png'):
    return 'data:'+mime+';base64,'+base64.b64encode(p.read_bytes()).decode()

def text(x,y,content,size=22,weight=400,color='#242a38'):
    return f'<text x="{x}" y="{y}" font-family="{FONT}" font-size="{size}" font-weight="{weight}" fill="{color}">{html.escape(content)}</text>'

def export(p,width,out):
    subprocess.run([INK,str(p),'--export-type=png',f'--export-filename={out}',f'--export-width={width}'],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)

# Example: use committed Spanish recommendation IDs, not a new live request
# from a crawler. JPEG files were fetched once for this local design experiment.
collage=HERE/'explore-es-example.svg'
if not collage.exists():
    ids=json.loads((ROOT/'apps/web/src/data/og-videos.json').read_text())['es']
    brand=(HERE.parent/'spec-164-default-cover.svg').read_text()
    logo=re.search(r'<defs>(.*?)</defs>',brand,re.S).group(1)
    logo=re.search(r'<symbol id="lpMark".*?</symbol>.*?<symbol id="lpWordmark".*?</symbol>',logo,re.S).group()
    parts=['<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="1200" height="630" viewBox="0 0 1200 630"><title>Spanish Explore static collage — illustrative existing catalogue selection</title><defs>'+logo+'</defs><rect width="1200" height="630" fill="#10111c"/>','<g inkscape:groupmode="layer" inkscape:label="Brand" transform="translate(140 24) scale(1.7)"><use href="#lpMark" width="28" height="28"/><use href="#lpWordmark" x="36" y="4.8" width="130.758" height="18"/></g>','<g inkscape:groupmode="layer" inkscape:label="Public thumbnail examples">']
    for i,vid in enumerate(ids):
        p=TMP/'es'/f'{vid}.jpg'; cropped=TMP/'es'/f'{vid}-crop.jpg'
        subprocess.run(['magick',str(p),'-gravity','center','-crop','480x270+0+0','+repage','-quality','92',str(cropped)],check=True)
        x=140+(i%2)*466;y=91+(i//2)*263
        parts.append(f'<rect x="{x}" y="{y}" width="450" height="253" rx="10" fill="#222536"/><clipPath id="clip{i}"><rect x="{x}" y="{y}" width="450" height="253" rx="10"/></clipPath><image x="{x}" y="{y}" width="450" height="253" preserveAspectRatio="xMidYMid slice" href="{encoded(cropped,"image/jpeg")}" clip-path="url(#clip{i})"/>')
    parts.append('</g></svg>')
    collage.write_text('\n'.join(parts))
export(collage,620,TMP/'explore-es-example-review.png')

# Each sheet is a mock social application. Metadata is separate and editable.
# Examples assume UI English, study Spanish except Chinese grammar.
SHEETS=[('media','Brand & media',[
 ('homepage','Language Player','Learn languages through real videos, reading and vocabulary practice.'),
 ('homepage','Get Language Player','Find the web, mobile and browser apps for language learning.'),
 ('homepage','About Language Player','Meet the language-learning app built around real-world content.'),
 ('explore-es-example','Explore Spanish videos','Discover videos in Spanish and learn with interactive subtitles.','Sample Spanish thumbnails; final curation pending'),
 ('explore','Explore Spanish videos','Discover videos in Spanish and learn with interactive subtitles.','Static fallback if no eligible public thumbnail collage'),
 ('live-tv','Spanish live TV','Watch live Spanish-language television from around the world.'),
 ('tv-shows','Spanish TV shows','Explore shows and episodes to practise listening.'),
 ('channels','Spanish YouTube channels','Discover channels and videos for learning Spanish.'),
 ]),('reading-study','Reading & study',[
 ('notes-reader','Notes Reader · Spanish','Read your own text with translations and instant word lookups.'),
 ('web-reader','Web Reader · Spanish','Read supported web pages with translations and word lookups.'),
 ('ebook-reader','Ebook Reader · Spanish','Read EPUBs and PDFs with translations and dictionary tools.'),
 ('image-reader','Image Reader · Spanish','Recognize text in images and look up unfamiliar words.'),
 ('dictionary','Spanish dictionary','Find meanings, pronunciation and examples in context.'),
 ('grammar','Chinese grammar','Explore grammar patterns, explanations and examples.'),
 ('word-list','Spanish word list','Browse vocabulary by level and discover useful words.'),
 ('level-test','Spanish level test','Estimate your vocabulary level to choose what to practise.'),
 ('learning-path','Spanish learning path','See what to practise at each level and plan your study time.'),
 ]),('help-utility','Study, help & ordinary links',[
 ('tasks','Textbook tasks','Practise with supported textbook activities and exercises.'),
 ('review-guide','Review saved words · Help','Learn how to practise and review vocabulary in Language Player.','Public help article only; signed-in Review has no cover'),
 ('ai-chat-guide','AI Chat · Help','Learn how to use AI chat to practise a language.','Public help article only; actual AI Chat has no cover'),
 ('documentation','Language Player Help','Find guides and answers for learning with Language Player.'),
 ('documentation','Language Player Support','Find answers to common questions and get help.'),
 ('compact','Settings guide · Help','Learn how to adjust your language and app preferences.','Compact: no image advertised'),
 ('plain','https://languageplayer.io/docs/privacy-policy','','Plain: no explicit social card'),
 ('plain','https://languageplayer.io/en/es/settings','','Private route: no graphic, no social card'),
 ])]

def thumb(key):
    if key=='explore-es-example': return TMP/'explore-es-example-review.png'
    p=TMP/(key+'-inkscape-review.png')
    if not p.exists():
        source=HERE.parent/'spec-164-default-cover.svg' if key=='homepage' else HERE/(key+'.svg')
        export(source,620,p)
    return p

def wrap(value,width): return textwrap.wrap(value,width=width,break_long_words=False,break_on_hyphens=False)

for key,heading,rows in SHEETS:
    W=1770; col=540; gap=30; left=45; top=120; rh=480; H=top+((len(rows)+2)//3)*rh+50
    if all(row[0]=='plain' for row in rows[((len(rows)-1)//3)*3:]): H-=rh-200
    out=['<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="%d" height="%d" viewBox="0 0 %d %d"><title>%s full social preview concepts</title><rect width="%d" height="%d" fill="#edf0f6"/>'%(W,H,W,H,html.escape(heading),W,H),text(left,54,'Language Player · '+heading,38,700),text(left,88,'SPEC-164  /  Illustrative English metadata; exact appearance varies by the receiving app.',20,400,'#536178')]
    for i,row in enumerate(rows):
        asset,title,desc,*note=row; x=left+i%3*(col+gap); y=top+i//3*rh; label='ILLUSTRATED PREVIEW' if asset not in ('plain','compact') else ('COMPACT PREVIEW' if asset=='compact' else 'PLAIN LINK');out.append(text(x,y+19,label,16,700,'#6a518d')); y+=34
        if asset=='plain':
            out.append(f'<rect x="{x}" y="{y}" width="{col}" height="90" rx="15" fill="#fff" stroke="#cbd3e0" stroke-width="2"/>'); out.append(text(x+17,y+51,title,19,400,'#3566b5'))
            if note: out.append(text(x,y+116,note[0],17,400,'#59677e'))
            continue
        imgH=283 if asset!='compact' else 0; cardH=imgH+125;out.append(f'<rect x="{x}" y="{y}" width="{col}" height="{cardH}" rx="15" fill="#fff" stroke="#cbd3e0" stroke-width="2"/>')
        if imgH:
            out.append(f'<clipPath id="c{i}"><rect x="{x+8}" y="{y+8}" width="{col-16}" height="{imgH-8}" rx="5"/></clipPath><image x="{x+8}" y="{y+8}" width="{col-16}" height="{imgH-8}" preserveAspectRatio="xMidYMid slice" href="{encoded(thumb(asset))}" clip-path="url(#c{i})"/>')
        yy=y+imgH+23;out.append(text(x+15,yy,'languageplayer.io',18,400,'#68768d'));out.append(text(x+15,yy+32,title,24,700))
        for j,line in enumerate(wrap(desc,61)): out.append(text(x+15,yy+60+j*21,line,18,400,'#45516a'))
        if note:
            for j,line in enumerate(wrap(note[0],65)):out.append(text(x,y+cardH+23+j*17,line,15,400,'#65518d'))
    out.append('</svg>'); svg=HERE/f'full-cards-{key}.svg';svg.write_text('\n'.join(out));export(svg,W,HERE/f'full-cards-{key}.png')
print('Rendered three complete social preview sheets')
