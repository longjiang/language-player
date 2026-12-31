"""Build illustrative editable SVG media galleries and mapped-flag examples.
Requires the local design-review sample manifest and fetched public image files.
No request-time generation; these files are draft concept assets only.
"""
import base64,html,json,re,subprocess
from pathlib import Path
HERE=Path(__file__).resolve().parent;ROOT=HERE.parents[3];TMP=ROOT/'tmp/spec-164-covers-review';P=TMP/'es';EX=HERE/'examples';EX.mkdir(exist_ok=True)
raw=json.loads((P/'gallery-samples.json').read_text());brand=(HERE.parent/'spec-164-default-cover.svg').read_text();defs=re.search(r'<defs>(.*?)</defs>',brand,re.S).group(1);logo=re.search(r'<symbol id="lpMark".*?</symbol>.*?<symbol id="lpWordmark".*?</symbol>',defs,re.S).group()

def embed(p,typ):return 'data:image/'+typ+';base64,'+base64.b64encode(p.read_bytes()).decode()
def start(title):return f'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="1200" height="630" viewBox="0 0 1200 630"><title>{html.escape(title)}</title><defs>{logo}<linearGradient id="mediaBg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#10111c"/><stop offset="1" stop-color="#302451"/></linearGradient></defs><g inkscape:groupmode="layer" inkscape:label="Background"><rect width="1200" height="630" fill="url(#mediaBg)"/></g><g inkscape:groupmode="layer" inkscape:label="Brand lockup" transform="translate(70 52) scale(1.7)"><use href="#lpMark" width="28" height="28"/><use href="#lpWordmark" x="36" y="4.8" width="130.758" height="18"/></g>'

def compress_source(item,kind):
 src=P/item['file']; dest=P/(kind+'-prepared-'+str(item['id']).replace('/','-')+('.jpg' if kind in ['explore','shows'] else '.png'))
 if kind in ['explore','shows']:
  subprocess.run(['magick',str(src),'-gravity','center','-crop','480x270+0+0','+repage','-resize','460x259','-quality','87',str(dest)],check=True);return embed(dest,'jpeg')
 if kind=='channels':
  # Keep the full YouTube avatar's original square and breathing room; trimming
  # a wordmark before circular masking would clip its letters.
  subprocess.run(['magick',str(src)+'[0]','-resize','260x260','PNG32:'+str(dest)],check=True)
 else:
  # Flatten on the matching neutral tile to prevent alpha-resampling artefacts.
  bg='#25283b' if item['title']=='Trece' else '#f1f3f8'
  subprocess.run(['magick',str(src)+'[0]','-trim','+repage','-resize','168x130>','-background',bg,'-alpha','remove','-alpha','off','-gravity','center','-extent','168x130','PNG24:'+str(dest)],check=True)
 return embed(dest,'png')

for kind in ['explore','shows','live-tv','channels']:
 items=raw[kind]; expect=12 if kind in ['explore','shows'] else 8;assert len(items)==expect
 title={'explore':'Explore Spanish videos, sample public thumbnail gallery','shows':'Spanish TV shows, sample catalogue covers','live-tv':'Spanish live TV, sample channel logos','channels':'Spanish YouTube channels, sample avatars'}[kind]
 parts=[start(title),'<g inkscape:groupmode="layer" inkscape:label="Public catalogue gallery">']
 for i,item in enumerate(items):
  uri=compress_source(item,kind); label=html.escape(item['title'],quote=True)
  if kind in ['explore','shows']:
   w=230;h=129.375;x=80+(i%4)*270;y=132+(i//4)*157;shape=f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="9"/>'; img=f'<image x="{x}" y="{y}" width="{w}" height="{h}" preserveAspectRatio="xMidYMid slice" href="{uri}" clip-path="url(#c{i})"/>'
  elif kind=='live-tv':
   w=212;h=166;x=105+(i%4)*260;y=132+(i//4)*207; shape=f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="22"/>'; bg='#25283b' if item['title']=='Trece' else '#f1f3f8';img=f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="22" fill="{bg}"/><image x="{x+22}" y="{y+18}" width="{w-44}" height="{h-36}" preserveAspectRatio="xMidYMid meet" href="{uri}"/>'
  else:
   r=76;cx=211+(i%4)*260;cy=217+(i//4)*207;shape=f'<circle cx="{cx}" cy="{cy}" r="{r}"/>';img=f'<circle cx="{cx}" cy="{cy}" r="{r+3}" fill="#7455a5"/><circle cx="{cx}" cy="{cy}" r="{r}" fill="#fff"/><image x="{cx-r}" y="{cy-r}" width="{2*r}" height="{2*r}" preserveAspectRatio="xMidYMid slice" href="{uri}" clip-path="url(#c{i})"/>'
  parts.append(f'<g inkscape:label="{label}"><title>{html.escape(item["title"])}</title><clipPath id="c{i}">{shape}</clipPath>{img}</g>')
 parts.append('</g></svg>');name={'explore':'explore-es-example.svg','shows':'tv-shows-es-example.svg','live-tv':'live-tv-es-example.svg','channels':'channels-es-example.svg'}[kind];(HERE/name).write_text('\n'.join(parts))

# For language-specific icon-only covers, use the native emoji exactly as
# mapped by packages/shared/src/language-data.ts (es=🇪🇸, zh=🇨🇳).
# No flag in the generic source or on a media-gallery cover.
for lang,names in {'es':['explore','live-tv','tv-shows','channels','notes-reader','web-reader','ebook-reader','image-reader','dictionary','word-list','level-test','learning-path'], 'zh':['grammar']}.items():
 fp=TMP/f'flag-{lang}.png';trim=TMP/f'flag-{lang}-trim.png';subprocess.run(['magick',str(fp),'-trim','+repage','PNG32:'+str(trim)],check=True);u=embed(trim,'png');
 for name in names:
  s=(HERE/(name+'.svg')).read_text(); flag=f'<g inkscape:groupmode="layer" inkscape:label="Assigned language flag"><image x="1035" y="46" width="95" height="67" preserveAspectRatio="xMidYMid meet" href="{u}"/></g>'
  assert '</svg>' in s;s=s.rsplit('</svg>',1)[0]+flag+'</svg>\n'; (EX/f'{name}-{lang}.svg').write_text(s)
# Provenance contains public names/IDs and their actual image URLs only.
(HERE/'media-gallery-samples.json').write_text(json.dumps(raw,ensure_ascii=False,indent=2)+'\n')
print('Created 4 real-catalogue galleries and 13 mapped-flag examples')
