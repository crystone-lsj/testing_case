import {inspectOrders,orderPage,compareOrders} from './order-evidence.mjs';
import assert from 'node:assert/strict';
import { amount } from './order-confirmation.mjs';
import { cleanCourse, paymentWeb } from './payment-web.mjs';

const bundleId='com.student.learnwhat';
// The native order table puts course rows before the amount/action row of EACH order.
// Never combine a class from one order with an amount or button from a different one.
export function pendingRows(tree) {
  const labels=[...tree.matchAll(/<XCUIElementType(?:StaticText|Button)\b[^>]*>/g)]
    .map(([tag])=>tag).filter(tag=>tag.includes('visible="true"'))
    .map(tag=>(tag.match(/\blabel="([^"]+)"/)??tag.match(/\bname="([^"]+)"/))?.[1]?.replace(/&amp;/g,'&').replace(/\s+/g,'')).filter(Boolean);
  if (!labels.includes('我的订单') || !labels.some(l=>['待付款','待支付'].includes(l)))return;
  const rows=[];let content=[],price;
  for(const label of labels){
    if(/应付款|应付金额/.test(label)) {price=amount(label);continue;}
    if(price===null && amount(label)!==null){price=amount(label);continue;}
    if(['立即付款','立即支付','去支付','继续支付'].includes(label)) {
      if(price>0)rows.push({labels:content,cents:price});
      content=[];price=undefined;continue;
    }
    if(price===undefined)content.push(label);
  }
  if(rows.length)return rows;
  if(labels.some(l=>/暂无待付|暂无待支付|还没有待付|还没有待支付/.test(l)))return [];
}
export function hasNewUnpaid(before,after,receipt) {
  const matches=rows=>rows.filter(row=>row.cents===receipt.cents && receipt.courses.every(name=>row.labels.some(l=>cleanCourse(l)===cleanCourse(name)))).length;
  return matches(after)>matches(before);
}
// Some native empty-state text is absent from the accessibility snapshot.
// Only accept the exact pending status, never another tab's empty message.
export function emptyOrderEvidence(tree,lines) {
  const visible=[...tree.matchAll(/<XCUIElementType(\w+)\b[^>]*visible="true"[^>]*>/g)];
  const labels=visible.map(([tag])=>(tag.match(/\blabel="([^"]+)"/)??tag.match(/\bname="([^"]+)"/))?.[1]??'');
  if (!labels.includes('我的订单') || !labels.some(l=>/^待(付款|支付)$/.test(l)) ||
      labels.some(l=>/立即付款|立即支付|去支付|继续支付|应付款|应付金额|取消订单/.test(l)) ||
      visible.some(([,role])=>/Alert|Sheet|SecureTextField|Keyboard/.test(role)))return false;
  const buttons=visible.filter(([tag,role],i)=>role==='Button' && /^去|^查看|^进入/.test(labels[i]) && !tag.includes('enabled="false"'));
  if(buttons.length!==1)return false;
  if(arguments.length===1)return true;
  if(!Array.isArray(lines))return false;
  const text=lines.filter(line=>line.confidence>=0.75).map(line=>line.label.replace(/\s/g,''));
  return text.includes('我的订单') && text.some(t=>/^待(付款|支付)$/.test(t)) &&
    text.some(t=>/^您还没有待(付款|支付)订单$/.test(t)) && text.includes(labels[visible.indexOf(buttons[0])]) &&
    !text.some(t=>/立即付款|立即支付|去支付|继续支付|应付款|应付金额|取消订单/.test(t));
}

export function createPendingPayment({request,mobile,now,openMyTab,find,command,beginPage,note,recognize}) {
  const {wait}=paymentWeb(request,now);
  async function open(beforeOrder=false, allowDiscovery=true) {
    await openMyTab();
    beginPage(beforeOrder?'下单前 · 记录待付款订单':'返回后 · 核对新增待付款订单',{
      pageId:'pending-orders',stepId:beforeOrder?'pending-orders-before':'pending-orders-after',
      phase:beforeOrder?'precondition':'assertion',intent:'observe',
      expectedState:beforeOrder?'list-or-empty':'new-unpaid',timeout:65000,expected:'待付款列表或空状态',
    });
    const entry=await find('待付款',undefined,true)??await find('待支付');
    await command(entry,'click');
    const source=()=>request('GET','/source',null,12000);
    let lastOCR=-Infinity;
    return wait(async()=>{
      const tree=await source();
      const layers={
        native:()=>{
          const rows=pendingRows(tree);
          if(rows!==undefined)return {status:'MATCHED',value:rows,state:rows.length?'list':'empty'};
        },
        ocr:async()=>{
          if(!recognize || !emptyOrderEvidence(tree) || Date.now()-lastOCR<2500)return;
          lastOCR=Date.now();
          if(!emptyOrderEvidence(tree,await recognize('ocr')))return;
          note('原生树未返回订单空态文案，已由本地 OCR 核对待付款空态');
          return {status:'MATCHED',state:'empty',value:[]};
        },
      };
      const observation=request.observe?await request.observe('pending-orders',layers):layers.native()??await layers.ocr();
      if(observation?.status!=='MATCHED')return;
      if(!beforeOrder || !allowDiscovery || !request.observe)return observation.value;
      if(observation.state!=='empty')return {...observation,resetAfterRead:true};
      // snapshot() resets to the home page regardless of the optional navigation.
      return {...observation,tree,resetAfterRead:true};
    },beforeOrder?'未识别待支付列表或空态':'支付返回后未识别待支付列表或空态',24000);
  }
  async function returnHome() {
    // Only after the original confirmation page has been verified, clear its navigation stack.
    beginPage('返回学什么首页',{timeout:50000,expected:'已验证的测试账号首页'});
    assert.equal((await mobile('activeAppInfo')).bundleId,bundleId,'学什么未处于前台');
    await mobile('terminateApp',{bundleId});
    await mobile('launchApp',{bundleId},30000);
    await wait(async()=> (await mobile('activeAppInfo')).bundleId===bundleId,'未回到学什么');
    await openMyTab();
  }
  return {
    async snapshot({enterCourseList=false}={}) {
      const rows=await open(true,!enterCourseList);
      note(`下单前已记录 ${rows.length} 笔可见待付款订单`);
      if(enterCourseList && rows.length===0){
        const courseEntry=await find('去选课','XCUIElementTypeButton');
        beginPage('待付款空态去选课',{pageId:'pending-empty-course-entry',intent:'navigate',timeout:30000,expected:'课程列表'});
        await command(courseEntry,'click');
        return rows;
      }
      try {await returnHome();}
      catch(error){throw Object.assign(Error('记录订单后未能恢复首页',{cause:error}),{code:'RESTORE_FAILED'});}
      if(enterCourseList)throw Object.assign(Error('当前已有待付款订单，空态入口用例跳过'),{code:'IOS_OPTIONAL_ABSENT'});
      return rows;
    },
    async verifyNew(previous,receipt) {
      await returnHome();
      let rows;
      try {
        rows=await open();
        if(!hasNewUnpaid(previous,rows,receipt)) {
          let first=!!request.checkTwice?.();
          await wait(async()=>{
            if(first){first=false;return false;}
            const fresh=pendingRows(await request('GET','/source',null,12000));
            if(fresh)rows=fresh;
            return fresh && hasNewUnpaid(previous,fresh,receipt);
          },'待支付列表未新增与本次课程、金额一致且可继续支付的订单',15000,{assertion:true,localReview:true});
        }
      } catch(error){
        if(!['ERR_ASSERTION','UI_WAIT_TIMEOUT'].includes(error.code) || !request.reviewAssertion)throw error;
        const matched=await request.reviewAssertion({
          allowedPage:orderPage,
          assess:frame=>{
            const result=inspectOrders({...frame,previous,receipt});
            result.summary.original=compareOrders(rows??[],receipt);
            return {summary:result.summary,proof:result.proof && hasNewUnpaid(result.baseline,result.cards,receipt)};
          }
        });
        if(!matched)throw error;
        note('断言复核通过：原生订单卡片和截图 OCR 均核对到新增的同课程、同金额待付款订单');
      }
      request.resolveWrite?.('place-order','confirmed');
      note('我的待支付列表已新增同课程、同金额的未付款订单');
    },
  };
}
