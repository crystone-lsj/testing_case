import {setTimeout as delay} from 'node:timers/promises';
import {orderViewport,orderCheck} from '../verification/parent-payment.mjs';
import {inspectOrders,orderPage,compareOrders,nativeOrderLines,visualOrders} from './order-evidence.mjs';
import assert from 'node:assert/strict';
import { cleanCourse, paymentWeb } from './payment-web.mjs';

const bundleId='com.student.learnwhat';
// The native order table puts course rows before the amount/action row of EACH order.
// Never combine a class from one order with an amount or button from a different one.
export function pendingRows(tree,orderKey) {
  const lines=nativeOrderLines(tree);
  const labels=lines.map(line=>line.label.replace(/\s+/g,''));
  if (!labels.includes('我的订单') || !labels.some(l=>['待付款','待支付'].includes(l)))return;
  const rows=visualOrders(lines,{plainTitles:true,orderKey});
  if(rows.length)return rows;
  if(labels.some(l=>/暂无待付|暂无待支付|还没有待付|还没有待支付/.test(l)))return [];
}
export function hasNewUnpaid(before,after,receipt) {
  const matches=rows=>rows.filter(row=>row.cents===receipt.cents && receipt.courses.every(name=>row.labels.some(l=>cleanCourse(l)===cleanCourse(name)))).length;
  return matches(after.filter(row=>row.payable!==false))>matches(before);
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
      expectedState:beforeOrder?'list-or-empty':'new-unpaid',timeout:155000,expected:'待付款列表或空状态',
    });
    const entry=await find('待付款',undefined,true)??await find('待支付');
    await command(entry,'click');
    const source=()=>request('GET','/source',null,12000);
    let lastOCR=-Infinity;
    return wait(async()=>{
      const tree=await source();
      const layers={
        native:()=>{
          if(request.scanList && !orderPage(tree))return;
          const rows=pendingRows(tree,request.orderKey);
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
  const scan=(stopWhen,rewind=false)=>request.scanList({
    allowedPage:orderPage,extract:frame=>orderViewport(frame,request.orderKey),stopWhen,rewind,
  });
  async function verifySnapshots(previous,receipt,firstRows){
    const before=Array.isArray(previous)?{rows:previous,complete:previous.length===0}:previous;
    let latest,after,created;
    const session=request.verificationSession({
      strategies:{'find-new-order':async()=>{
        // Reuse the observation made when entering the page. A positive match
        // on this screen needs neither a second read nor a scroll to either end.
        let rows=firstRows;
        firstRows=undefined;
        const retry=rows===undefined;
        if(retry){
          const tree=await request('GET','/source',null,12000);
          if(orderPage(tree))rows=pendingRows(tree,request.orderKey);
        }
        const found=items=>orderCheck(before,{rows:items,complete:false},receipt,undefined,created).status==='PASS';
        if(rows && !rows.length){
          after={rows,complete:true,reason:'empty',moves:0,views:1};
        }else{
          // Only consult transaction evidence when it can disambiguate a card.
          if(!created && (!before.complete || rows?.some(row=>row.identity)))
            created=await request.createdOrder?.(receipt.submittedAt);
          after=rows && found(rows)?{rows,complete:false,reason:'target-found',moves:0,views:1}:await scan(found,retry);
          if(!created && after.rows.some(row=>row.identity))created=await request.createdOrder?.(receipt.submittedAt);
        }
        request.captureSnapshot?.('orders-after',{...after,count:after.rows.length});
        return {after,created};
      }},
      verify:(current,prior)=>orderCheck(before,current.after,receipt,prior,current.created),
    });
    async function recheck(){
      latest=await session.run('find-new-order');
      note(`订单匹配 ${latest.beforeMatches} → ${latest.afterMatches}，${latest.status} · ${latest.reason}`);
      return latest;
    }
    await recheck();
    if(latest.status==='PASS')return;
    await delay(1000);
    await recheck();
    if(latest.status==='PASS')return;
    const matched=await request.reviewAssertion?.({allowedPage:orderPage,recheck,
      sourceHints:[['ios','GSNewOrderPayStateTableViewCell.m 应付款'],['ios','GSNewCourseOrderDetailView.m Items.count'],
        ['ios','GSCourseOrderViewController.m TotalPageCount'],['h5','ShortClassName'],['cases','function orderMarks']],
      assess:frame=>{
        const result=inspectOrders({...frame,previous:before.rows,receipt,baselineComplete:before.complete});
        const visible={rows:pendingRows(frame.tree,request.orderKey)??[],complete:false};
        const check=orderCheck(before,visible,receipt,undefined,created);
        const conflict=/^(identity-|order-fields-)/.test(latest.reason) || /^(identity-|order-fields-)/.test(check.reason);
        return {summary:{...result.summary,original:compareOrders(after.rows,receipt),check:latest},
          proof:!conflict && (check.status==='PASS' || before.complete && result.proof)};
      },
    });
    if(matched){note('断言复核通过：重新采集后已核实新增同课程、同金额的待付款订单');return;}
    const failed=latest.status==='FAIL';
    if(latest.reason==='order-fields-mismatch')assert.fail('本次订单编号匹配，但课程或应付金额与确认订单不符');
    throw Object.assign(Error(failed?'完整复查后待付款列表未新增同课程、同金额且可继续支付的订单':
      `待付款订单证据不足，无法证明新增（${latest.reason}）`),{code:failed?'ERR_ASSERTION':'EVIDENCE_INCOMPLETE'});
  }
  return {
    async snapshot({enterCourseList=false}={}) {
      const rows=await open(true,!enterCourseList);
      let baseline=rows;
      if(rows.length && !enterCourseList && request.scanList && request.verificationSession){
        baseline=await scan();
        if(!baseline.complete)baseline=await scan();
        note(`下单前订单快照 ${baseline.rows.length} 笔，${baseline.complete?'完整':'不完整 · '+baseline.reason}`);
      }else note(`下单前已记录 ${rows.length} 笔可见待付款订单`);
      request.captureSnapshot?.('orders-before',Array.isArray(baseline)?{count:baseline.length,complete:baseline.length===0}:{...baseline,count:baseline.rows.length});
      if(enterCourseList && rows.length===0){
        const courseEntry=await find('去选课','XCUIElementTypeButton');
        beginPage('待付款空态去选课',{pageId:'pending-empty-course-entry',intent:'navigate',timeout:30000,expected:'课程列表'});
        await command(courseEntry,'click');
        return rows;
      }
      try {await returnHome();}
      catch(error){throw Object.assign(Error('记录订单后未能恢复首页',{cause:error}),{code:'RESTORE_FAILED'});}
      if(enterCourseList)throw Object.assign(Error('当前已有待付款订单，空态入口用例跳过'),{code:'IOS_OPTIONAL_ABSENT'});
      return baseline;
    },
    async verifyNew(previous,receipt) {
      await returnHome();
      if(request.scanList && request.verificationSession){
        const firstRows=await open();
        await verifySnapshots(previous,receipt,firstRows);
        request.resolveWrite?.('place-order','confirmed');
        return;
      }
      // Compatibility for standalone pages and runners before the scan API.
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
