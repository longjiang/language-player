// Regenerate editable SPEC-164 cover mockups using the installed Lucide React
// icons (the same exports as nav-icons.tsx). Run from the repository root.
const fs = require('node:fs');
const path = require('node:path');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const icons = require('lucide-react');
const dir = __dirname;
const brand = fs.readFileSync(path.join(dir,'../spec-164-default-cover.svg'),'utf8');
const logoDefs = brand.match(/<defs>([\s\S]*?)<\/defs>/)[1].match(/<symbol id="lpMark"[\s\S]*?<\/symbol>[\s\S]*?<symbol id="lpWordmark"[\s\S]*?<\/symbol>/)[0];
const groups = {
  media: { accent:'#b3a2ff', tint:'#302451', edge:'#7558b6'},
  reading: { accent:'#a4e3ec', tint:'#153847', edge:'#497d91'},
  study: { accent:'#dfb7ff', tint:'#39244d', edge:'#8659aa'},
  help: { accent:'#d4c1ff', tint:'#33294b', edge:'#7764a7'},
};
const covers = [
 ['explore','Explore','media','Compass','Play','Search'],
 ['live-tv','Live TV','media','Tv','Radio','Globe'],
 ['tv-shows','TV Shows','media','Clapperboard','Film','Play'],
 ['channels','Channels','media','Youtube','Users','ListVideo'],
 ['notes-reader','Notes Reader','reading','FileText','PenLine','Languages'],
 ['web-reader','Web Reader','reading','Globe','BookOpen','Languages'],
 ['ebook-reader','Ebook Reader','reading','BookOpen','Bookmark','Library'],
 ['image-reader','Image Reader','reading','ImageIcon','ScanText','Languages'],
 ['dictionary','Dictionary','study','BookMarked','Search','Volume2'],
 ['grammar','Grammar','study','Languages','TextCursor','BookOpen'],
 ['word-list','Word List','study','BookText','ListChecks','Bookmark'],
 ['level-test','Level Test','study','Gauge','CheckCircle','BarChart3'],
 ['learning-path','Learning Path','study','Route','Flag','GraduationCap'],
 ['tasks','Tasks','study','ClipboardCheck','BookOpen','CheckCircle'],
 ['review-guide','Review (public guide only)','study','RotateCcw','Layers','CheckCircle'],
 ['ai-chat-guide','AI Chat (public guide only)','study','MessageCircle','Sparkles','MessagesSquare'],
 ['documentation','Documentation / Support','help','BookOpen','LifeBuoy','CircleHelp'],
];
function icon(name,x,y,size,color,strokeWidth=1.65) {
 const Component=icons[name]; if (!Component) throw Error(`Missing Lucide export: ${name}`);
 const svg=renderToStaticMarkup(React.createElement(Component,{size, color, strokeWidth}));
 const inner=svg.slice(svg.indexOf('>')+1,svg.lastIndexOf('</svg>'));
 return `<g inkscape:label="Lucide ${name}" transform="translate(${x} ${y}) scale(${size/24})" fill="none" stroke="${color}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round">${inner}</g>`;
}
function rect(x,y,w,h,r,fill,stroke,sw=1.5) {return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;}
for(const [id,title,group,primary,left,right] of covers){
 const palette=groups[group]; const {accent,tint,edge}=palette;
 const svg=`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="1200" height="630" viewBox="0 0 1200 630" role="img"><title>${title} — Language Player social cover concept</title><desc>Editable brand artwork with installed Lucide ${primary}, ${left} and ${right} icons. Public feature concept only; no personal data.</desc><defs>${logoDefs}<linearGradient id="background" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#10111c"/><stop offset="1" stop-color="${tint}"/></linearGradient><linearGradient id="tile" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${tint}"/><stop offset="1" stop-color="#171827"/></linearGradient><radialGradient id="halo"><stop stop-color="${accent}" stop-opacity=".17"/><stop offset="1" stop-color="${accent}" stop-opacity="0"/></radialGradient></defs>
 <g inkscape:groupmode="layer" inkscape:label="Background" id="background-layer"><rect width="1200" height="630" fill="url(#background)"/><ellipse cx="635" cy="326" rx="475" ry="310" fill="url(#halo)"/><circle cx="600" cy="335" r="220" fill="none" stroke="${edge}" stroke-opacity=".26" stroke-width="1.5"/><circle cx="600" cy="335" r="266" fill="none" stroke="${edge}" stroke-opacity=".12" stroke-width="1.5"/></g>
 <g inkscape:groupmode="layer" inkscape:label="Brand lockup" id="brand-layer" transform="translate(70 52) scale(1.7)"><use href="#lpMark" width="28" height="28"/><use href="#lpWordmark" x="36" y="4.8" width="130.758" height="18"/></g>
 <g inkscape:groupmode="layer" inkscape:label="Supporting icon tiles" id="supporting-icons"><g transform="rotate(-9 340 345)">${rect(268,273,144,144,29,'#1b1e30',edge)}${icon(left,306,311,68,accent)}</g><g transform="rotate(9 860 345)">${rect(788,273,144,144,29,'#1b1e30',edge)}${icon(right,826,311,68,accent)}</g></g>
 <g inkscape:groupmode="layer" inkscape:label="Primary menu icon" id="primary-icon">${rect(455,190,290,290,56,'url(#tile)',edge,3)}${rect(474,209,252,252,44,'none',accent,1.1).replace('stroke-width="1.1"','stroke-width="1.1" stroke-opacity=".21"')}${icon(primary,523,258,154,accent,1.65)}</g>
 </svg>\n`;
 fs.writeFileSync(path.join(dir,`${id}.svg`),svg);
}
fs.writeFileSync(path.join(dir,'cover-list.json'),JSON.stringify(covers.map(([id,title,group,primary,left,right])=>({id,title,group,primary,left,right})),null,2)+'\n');
