import {amount} from './order-confirmation.mjs';

// A native title can include a delivery-mode badge absent from the H5 title.
// Preserve the term, level, subject and every other character.
export function title(value){
  const text=String(value).normalize('NFKC').replace(/[\s\u200b]/g,'').replace(/[‐‑‒–—−]/g,'-');
  const mode=text.match(/^(?:【(在线|面授|线下)】|\[(在线|面授|线下)\])/);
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
const total=/^(?:共(\d+)个?课程)?(?:应付款|应付金额)(?=[:：¥￥]|$)/;
const normalize=s=>s.replace(/\s+/g,'');

// The native summary follows all course rows. Only the summary creates an
// order. The button and its accessibility text describe the same action.
export function orderMarks(lines,{orderKey,plainTitles=false}={}){
  const marks=[];
  const sorted=[...lines].sort((a,b)=>a.y-b.y || a.x-b.x);
  let labels=[],identity,active;
  for(const line of sorted){
    const text=normalize(line.label),y=line.y;
    const id=text.match(/^订单(?:号|编号)[:：]([a-zA-Z0-9_-]{5,64})$/)?.[1];
    const summary=text.match(total);
    if(id){
      active=undefined;labels=[];identity=orderKey?.(id);
      marks.push({key:`order:${identity??''}`,y});
    }else if(title(text).mode){
      active=undefined;
      if(line.confidence>=.75)labels.push(text);
      marks.push({key:`title:${text}`,y});
    }else if(summary){
      const cents=amount(text);
      // WDA can expose both a container and its label at the same position.
      // Never deduplicate by price alone: two equal orders at distinct y's count twice.
      if(active && Number.isFinite(y) && y===active.y && active.cents===cents)continue;
      const courses=labels.filter(label=>title(label).mode);
      active={key:`total:${cents}`,y,required:true,cents,confidence:line.confidence,
        labels:courses.length?courses:labels,expected:Number(summary[1])||1,identity};
      marks.push(active);
      labels=[];identity=undefined;
    }else if(active && active.cents===null && /^[¥￥]/.test(text)){
      active.cents=amount(text);active.key=`total:${active.cents}`;
      active.confidence=Math.min(active.confidence,line.confidence);
    }else if(payable.test(text)){
      if(!active || line.confidence<.75)continue;
      // An enabled child label must not override a disabled native button.
      if(line.button || active.enabled===undefined)active.enabled=line.enabled!==false;
      active.footerY=y;active.footerHeight=line.height;
    }else if(plainTitles && line.confidence>=.75 && !/^(我的订单|全部|待付款|待支付|已付款|已支付|已退费|取消订单)$/.test(text)){
      active=undefined;labels.push(text);
    }
  }
  return marks.map(mark=>{
    if(!mark.required)return mark;
    const {key,y,labels,cents,confidence,expected,identity,enabled,footerY,footerHeight}=mark;
    const anchor={key,y,required:true,footerY,footerHeight,clipped:enabled===undefined};
    if(cents>0 && confidence>=.5 && labels.length===expected){
      anchor.item={labels,cents,...(identity?{identity}:{}),...(!enabled?{payable:false}:{}),
        ...(enabled===undefined?{payabilityObserved:false}:{})};
    }
    return anchor;
  });
}
export function visualOrders(lines,options){
  return orderMarks(lines,options).flatMap(mark=>mark.item?[mark.item]:[]);
}
export function nativeOrderLines(tree){
  const lines=[];
  for(const [tag] of tree.matchAll(/<XCUIElementType(?:StaticText|Button)\b[^>]*>/g)){
    const attr=key=>tag.match(new RegExp(`\\b${key}="([^"]*)"`))?.[1];
    const label=attr('label')||attr('name');
    if(!label || attr('visible')!=='true')continue;
    lines.push({button:tag.startsWith('<XCUIElementTypeButton'),label:label.replace(/&amp;/g,'&'),x:Number(attr('x')),y:Number(attr('y')),height:Number(attr('height')),selected:attr('selected')==='true',confidence:1,enabled:attr('enabled')!=='false'});
  }
  return lines;
}
export function orderPage(tree){
  const lines=nativeOrderLines(tree);
  if(lines.some(l=>l.selected && /^(全部|已付款|已支付|已退费)$/.test(normalize(l.label))))return false;
  const labels=lines.map(l=>normalize(l.label));
  return labels.includes('我的订单') && labels.some(s=>/^待(付款|支付)$/.test(s)) &&
    !/<XCUIElementType(?:Alert|Sheet|Keyboard|SecureTextField|WebView)\b[^>]*visible="true"/.test(tree);
}
// Only the dedicated H5 title and the native/OCR course title are eligible.
// Teacher, dates, account values, and other card content never leave the parser.
export function safeCourse(value){
  if(!value || /\d{5,}|姓名|老师|电话|联系|学员|订单|账号|授课|地址|密码|@|https?:/i.test(value))return '[隐藏]';
  return /^[\p{Script=Han}a-zA-Z0-9+＋()（）【】\[\]\s._·–—‐−-]{1,60}$/u.test(value)?value:'[隐藏]';
}
const badge=/^(【|\[)(在线|面授|线下)(】|\])/;
export function compareOrders(rows,receipt){
  return rows.map(row=>{
    const available=[...row.labels];
    const courses=receipt.courses.map((course,i)=>{
      const results=available.map(label=>courseComparison(course,label,receipt.subjectTags?.[i]));
      const index=results.findIndex(result=>result!=='different');
      if(index<0)return 'different';
      available.splice(index,1);
      return results[index];
    });
    return {cents:row.cents,payable:row.payable!==false,amountMatches:row.cents===receipt.cents,extraTitles:available.length,
      titles:row.labels.filter(label=>badge.test(label)).map(safeCourse).slice(0,6),courses};
  });
}
export const sameOrder=row=>row.amountMatches && row.courses.length>0 && row.extraTitles===0 && !row.courses.includes('different');
export const matching=row=>sameOrder(row) && row.payable!==false;
export function inspectOrders({tree,lines,previous,receipt,scrolled=false,correlated=false,baselineComplete=false}){
  const original=compareOrders(previous,receipt);
  const nativeCards=visualOrders(nativeOrderLines(tree)),ocrCards=visualOrders(lines);
  const native=compareOrders(nativeCards,receipt);
  const ocr=compareOrders(ocrCards,receipt);
  const count=rows=>rows.filter(matching).length;
  const summary={expectedTitles:receipt.courses.map(safeCourse),subjectTags:receipt.subjectTags?.map(safeCourse),expectedCents:receipt.cents,before:previous.length,beforeMatches:original.filter(sameOrder).length,native,ocr,scrolled,correlated};
  // Compare only the target cards. A partially clipped unrelated card may
  // appear in one source but not the other. Match each OCR card at most once.
  const peers=ocrCards.filter((_,i)=>matching(ocr[i]));
  const aligned=count(native)>0 && count(native)===peers.length &&
    nativeCards.filter((_,i)=>matching(native[i])).every(card=>{
      const index=peers.findIndex(peer=>receipt.courses.every((name,n)=>card.labels.some(a=>
        courseComparison(name,a,receipt.subjectTags?.[n])!=='different' && peer.labels.some(b=>
          courseComparison(name,b,receipt.subjectTags?.[n])!=='different' && courseComparison(a,b)!=='different'))));
      if(index<0)return false;
      peers.splice(index,1);
      return true;
    });
  const proof=aligned && orderPage(tree) && (baselineComplete || !scrolled || correlated) && count(native)>summary.beforeMatches;
  // Keep every actual card and amount. Apply only verified display aliases
  // symmetrically to both observations before rerunning the original predicate.
  const canonical=rows=>rows.map(row=>({...row,labels:row.labels.map(label=>
    receipt.courses.find((name,i)=>courseComparison(name,label,receipt.subjectTags?.[i])!=='different')??label)}));
  return {summary:{...summary,aligned},proof,baseline:canonical(previous),cards:canonical(nativeCards)};
}
