import {amount} from './order-confirmation.mjs';

// A native title can include a delivery-mode badge absent from the H5 title.
// Preserve the term, level, subject and every other character.
function title(value){
  const text=String(value).normalize('NFKC').replace(/[\s\u200b]/g,'').replace(/[‐‑‒–—−]/g,'-');
  const mode=text.match(/^(?:【(在线|面授)】|\[(在线|面授)\])/);
  return {mode:mode?.[1]??mode?.[2],name:text.slice(mode?.[0].length??0)};
}
export function courseComparison(expected,actual,subject){
  const a=title(expected),b=title(actual);
  if(!a.name || a.mode && b.mode && a.mode!==b.mode)return 'different';
  if(a.name!==b.name){
    const tag=subject && title(subject).name;
    return tag && b.name===`${a.name}-${tag}`?'subject-tag':'different';
  }
  return a.mode!==b.mode?'badge':expected===actual?'exact':'format';
}
const payable=/^(立即付款|立即支付|去支付|继续支付)$/;
const total=/应付款|应付金额/;
const normalize=s=>s.replace(/\s+/g,'');

// Ignore accessibility traversal order. Anchor each complete card on its own
// amount and payment row. Never join fields across screenshots or scrolls.
export function visualOrders(lines){
  const rows=[];
  let labels=[],price,confidence,invalid=false;
  for(const item of [...lines].filter(v=>Number.isFinite(v.y)).sort((a,b)=>a.y-b.y || a.x-b.x)){
    const text=normalize(item.label);
    if(total.test(text)){
      if(price!==undefined)invalid=true;
      price=amount(text);confidence=item.confidence;
      continue;
    }
    if(price===null && /^[¥￥]/.test(text)){price=amount(text);confidence=Math.min(confidence,item.confidence);continue;}
    if(payable.test(text)){
      if(!invalid && price>0 && labels.length && item.confidence>=.75 && confidence>=.5 && item.enabled!==false)
        rows.push({labels,cents:price,confidence});
      labels=[];price=undefined;invalid=false;continue;
    }
    if(price===undefined && item.confidence>=.75)labels.push(text);
  }
  return rows;
}
export function nativeOrderLines(tree){
  const lines=[];
  for(const [tag] of tree.matchAll(/<XCUIElementType(?:StaticText|Button)\b[^>]*>/g)){
    const attr=key=>tag.match(new RegExp(`\\b${key}="([^"]*)"`))?.[1];
    const label=attr('label')||attr('name');
    if(!label || attr('visible')!=='true')continue;
    lines.push({label:label.replace(/&amp;/g,'&'),x:Number(attr('x')),y:Number(attr('y')),confidence:1,enabled:attr('enabled')!=='false'});
  }
  return lines;
}
export function orderPage(tree){
  const labels=nativeOrderLines(tree).map(l=>normalize(l.label));
  return labels.includes('我的订单') && labels.some(s=>/^待(付款|支付)$/.test(s)) &&
    !/<XCUIElementType(?:Alert|Sheet|Keyboard|SecureTextField|WebView)\b[^>]*visible="true"/.test(tree);
}
// Only the dedicated H5 title and the native/OCR course title are eligible.
// Teacher, dates, account values, and other card content never leave the parser.
function safeCourse(value){
  if(!value || /\d{5,}|姓名|老师|电话|联系|学员|订单|账号|授课|地址|密码|@|https?:/i.test(value))return '[隐藏]';
  return /^[\p{Script=Han}a-zA-Z0-9+＋()（）【】\[\]\s._·–—‐−-]{1,60}$/u.test(value)?value:'[隐藏]';
}
export function compareOrders(rows,receipt){
  return rows.map(row=>({cents:row.cents,amountMatches:row.cents===receipt.cents,
    titles:row.labels.filter(label=>/^(【|\[)(在线|面授)(】|\])/.test(label)).map(safeCourse).slice(0,6),
    courses:receipt.courses.map((course,i)=>row.labels.map(label=>courseComparison(course,label,receipt.subjectTags?.[i])).find(result=>result!=='different')??'different')}));
}
export const matching=row=>row.amountMatches && row.courses.length>0 && !row.courses.includes('different');
export function inspectOrders({tree,lines,previous,receipt,scrolled=false,correlated=false}){
  const original=compareOrders(previous,receipt);
  const nativeCards=visualOrders(nativeOrderLines(tree)),ocrCards=visualOrders(lines);
  const native=compareOrders(nativeCards,receipt);
  const ocr=compareOrders(ocrCards,receipt);
  const count=rows=>rows.filter(matching).length;
  const summary={expectedTitles:receipt.courses.map(safeCourse),subjectTags:receipt.subjectTags?.map(safeCourse),expectedCents:receipt.cents,before:previous.length,beforeMatches:count(original),native,ocr,scrolled,correlated};
  // A previously hidden old order cannot establish a new transaction.
  const aligned=nativeCards.length===ocrCards.length && nativeCards.every((card,i)=>{
    const peer=ocrCards[i];
    return card.cents===peer.cents && matching(native[i])===matching(ocr[i]) && (!matching(native[i]) ||
      receipt.courses.every((name,n)=>card.labels.some(a=>courseComparison(name,a,receipt.subjectTags?.[n])!=='different' &&
        peer.labels.some(b=>courseComparison(name,b,receipt.subjectTags?.[n])!=='different' && courseComparison(a,b)!=='different'))));
  });
  const proof=aligned && orderPage(tree) && (!scrolled || correlated) && count(native)>count(original) && count(ocr)>count(original);
  // Keep every actual card and amount. Apply only verified display aliases
  // symmetrically to both observations before rerunning the original predicate.
  const canonical=rows=>rows.map(row=>({...row,labels:row.labels.map(label=>
    receipt.courses.find((name,i)=>courseComparison(name,label,receipt.subjectTags?.[i])!=='different')??label)}));
  return {summary:{...summary,aligned},proof,baseline:canonical(previous),cards:canonical(nativeCards)};
}
