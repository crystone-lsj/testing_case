import {nativeOrderLines,orderPage,compareOrders,matching,sameOrder,orderMarks,safeCourse} from '../pages/order-evidence.mjs';

const number=(tag,key)=>Number(tag?.match(new RegExp(`\\b${key}="(-?[\\d.]+)"`))?.[1]);

// Re-observe clipped totals as whole cards. Payment controls never add rows.
export function orderViewport({tree,height},orderKey){
  if(!orderPage(tree))return;
  const lines=nativeOrderLines(tree);
  const marks=orderMarks(lines,{orderKey});
  if(!marks.length)return;
  const last=marks.at(-1);
  const table=[...tree.matchAll(/<XCUIElementType(?:Table|CollectionView|ScrollView)\b[^>]*visible="true"[^>]*>/g)]
    .map(m=>m[0]).filter(tag=>number(tag,'y')<=last.y && number(tag,'y')+number(tag,'height')>=last.y)
    .sort((a,b)=>number(b,'height')-number(a,'height'))[0];
  const bottomY=Math.min(height,number(table,'y')+number(table,'height'));
  const bottom=last.required===true;
  const end=last.footerY+last.footerHeight;
  const endGeometry=bottom && end<=bottomY+2 &&
    !lines.some(l=>l.y>end && /授课[:：]|购买类型|共\d+讲/.test(l.label));
  const endText=lines.some(l=>l.y>last.y && /^(已经)?(没有更多(了|数据)?|到底了)$/.test(l.label));
  return {marks,top:/^(title|order):/.test(marks[0].key),bottom,endGeometry,
    atEnd:endText && bottom?true:undefined};
}

export function orderCheck(before,after,receipt,prior,created){
  const matches=rows=>compareOrders(rows,receipt).filter(matching).length;
  const result={before:before.rows.length,after:after.rows.length,beforeComplete:before.complete,afterComplete:after.complete,
    beforeMatches:compareOrders(before.rows,receipt).filter(sameOrder).length,afterMatches:matches(after.rows),expectedCents:receipt.cents,
    expectedTitles:receipt.courses.map(safeCourse),moves:after.moves,views:after.views};
  if(created?.key){
    const cards=after.rows.filter(row=>row.identity===created.key);
    if(before.rows.some(row=>row.identity===created.key) || cards.length>1)
      return {...result,status:'UNKNOWN',reason:'identity-conflict'};
    if(cards.length===1){
      if(matches(cards)===1)return {...result,status:'PASS',reason:created.listed?'network-and-ui':'order-id'};
      if(cards[0].payabilityObserved===false && compareOrders(cards,receipt).every(sameOrder))
        return {...result,status:'UNKNOWN',reason:'pay-control-unobserved'};
      return {...result,status:'FAIL',reason:'order-fields-mismatch'};
    }
    // Do not let a same-price card with a known, different ID prove this order.
    if(after.rows.some(row=>row.identity && matches([row])))return {...result,status:'UNKNOWN',reason:'identity-unconfirmed'};
  }
  if(!before.complete)return {...result,status:'UNKNOWN',reason:'baseline-incomplete'};
  // A verified subset already exceeding the entire baseline proves an increase.
  // Only a negative assertion needs evidence that no rows were missed.
  if(result.afterMatches>result.beforeMatches)return {...result,status:'PASS',reason:after.complete?'increased':'target-found'};
  if(!after.complete)return {...result,status:'UNKNOWN',reason:after.reason};
  // One negative observation may be a stale list. Require another independently
  // collected complete list before treating a missing order as a failed check.
  const repeated=prior?.afterComplete && prior.afterMatches===result.afterMatches && prior.after===result.after;
  return {...result,status:repeated?'FAIL':'UNKNOWN',reason:repeated?'no-increase':'refresh-needed'};
}
