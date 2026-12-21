import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {orderViewport,orderCheck} from '../verification/parent-payment.mjs';
import {inspectOrders,orderMarks,orderPage,compareOrders,nativeOrderLines,visualOrders,matching,sameOrder} from './order-evidence.mjs';
import { paymentWeb } from './payment-web.mjs';
import { createInAppNavigation } from './in-app-navigation.mjs';
const elementKey='element-6066-11e4-a52e-4f735466cecf';

// The native order table puts course rows before the amount/action row of EACH order.
// Never combine a class from one order with an amount or button from a different one.
export function pendingRows(tree,orderKey) {
  if(!orderPage(tree))return;
  const lines=nativeOrderLines(tree);
  const labels=lines.map(line=>line.label.replace(/\s+/g,''));
  if (!labels.includes('我的订单') || !labels.some(l=>['待付款','待支付'].includes(l)))return;
  const rows=visualOrders(lines,{plainTitles:true,orderKey});
  if(rows.length)return rows;
  if(labels.some(l=>/暂无待付|暂无待支付|还没有待付|还没有待支付/.test(l)))return [];
}
// GSNewOrderPayStateTableViewCell aligns the two buttons on one row.
// Do not infer a cancel button from its index in a clipped viewport.
export function cancellableOrders(tree,orderKey){
  if(!orderPage(tree))return [];
  const lines=nativeOrderLines(tree);
  const cancels=lines.filter(l=>l.button && l.enabled && l.label==='取消订单');
  return orderMarks(lines,{plainTitles:true,orderKey}).flatMap(mark=>{
    if(!mark.item || mark.item.payable===false || !Number.isFinite(mark.footerY))return [];
    const buttons=cancels.filter(l=>Math.abs(l.y-mark.footerY)<=1);
    if(buttons.length!==1)return [];
    return [{...mark.item,y:buttons[0].y}];
  });
}
export function newCancellationTarget(rows,previous,receipt,created){
  const before=Array.isArray(previous)?{rows:previous,complete:previous.length===0}:previous;
  const matches=rows.filter(row=>matching(compareOrders([row],receipt)[0]));
  const exact=created?.key?matches.filter(row=>row.identity===created.key):[];
  if(exact.length===1 && !before.rows.some(r=>r.identity===created.key))return exact[0];
  if(!before.complete || matches.length!==1 || compareOrders(before.rows,receipt).some(sameOrder))return;
  const target=matches[0];
  if(target.identity && (created?.key && target.identity!==created.key || before.rows.some(r=>r.identity===target.identity)))return;
  return target;
}
export function hasNewUnpaid(before,after,receipt) {
  return compareOrders(after,receipt).filter(matching).length>compareOrders(before,receipt).filter(sameOrder).length;
}
// Some native empty-state text is absent from the accessibility snapshot.
// Only accept the exact pending status, never another tab's empty message.
export function emptyOrderEvidence(tree,lines) {
  const visible=[...tree.matchAll(/<XCUIElementType(\w+)\b[^>]*visible="true"[^>]*>/g)];
  const labels=visible.map(([tag])=>(tag.match(/\blabel="([^"]+)"/)??tag.match(/\bname="([^"]+)"/))?.[1]??'');
  if (!labels.includes('我的订单') || !labels.some(l=>/^待(付款|支付)$/.test(l)) ||
      labels.some(l=>/立即付款|立即支付|去支付|继续支付|应付款|应付金额|取消订单/.test(l)) ||
      visible.some(([,role])=>/Alert|Sheet|SecureTextField|Keyboard/.test(role)))return false;
  if(!orderPage(tree))return false;
  const buttons=visible.filter(([tag,role],i)=>role==='Button' && labels[i]==='去选课' && !tag.includes('enabled="false"'));
  if(buttons.length!==1)return false;
  if(arguments.length===1)return true;
  if(!Array.isArray(lines))return false;
  const text=lines.filter(line=>line.confidence>=0.75).map(line=>line.label.replace(/\s/g,''));
  return text.includes('我的订单') && text.some(t=>/^待(付款|支付)$/.test(t)) &&
    text.some(t=>/^您还没有待(付款|支付)订单$/.test(t)) && text.includes(labels[visible.indexOf(buttons[0])]) &&
    !text.some(t=>/立即付款|立即支付|去支付|继续支付|应付款|应付金额|取消订单/.test(t));
}

export function createPendingPayment({request,mobile,now,openMyTab,find,command,beginPage,note,recognize,navigation}) {
  const {wait}=paymentWeb(request,now);
  const {backToTabs}=navigation??createInAppNavigation({request,mobile,now,find,command,beginPage});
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
      // Optional navigation may leave the order list; unwind it in the same app session.
      return {...observation,tree,resetAfterRead:true};
    },beforeOrder?'未识别待支付列表或空态':'支付返回后未识别待支付列表或空态',24000);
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
          // Assertion review may re-run this read, never the navigation or submission.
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
    if(latest.status==='UNKNOWN'){
      await delay(1000);
      // Request a fresh list exactly once, outside the read-only review strategy.
      await backToTabs();
      firstRows=await open();
      await recheck();
    }
    if(latest.status==='PASS')return;
    const matched=latest.status==='UNKNOWN' && await request.reviewAssertion?.({allowedPage:orderPage,recheck,
      sourceHints:[['ios','GSNewOrderPayStateTableViewCell.m 应付款'],['ios','GSNewCourseOrderDetailView.m Items.count'],
        ['ios','GSCourseOrderViewController.m TotalPageCount'],['h5','ShortClassName'],['cases','function orderMarks']],
      assess:frame=>{
        const result=inspectOrders({...frame,previous:before.rows,receipt,baselineComplete:before.complete});
        const visible={rows:pendingRows(frame.tree,request.orderKey)??[],complete:false};
        const check=orderCheck(before,visible,receipt,undefined,created);
        const conflict=/^(identity-|order-fields-|pay-control-)/.test(latest.reason) || /^(identity-|order-fields-|pay-control-)/.test(check.reason);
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
  const source=()=>request('GET','/source',null,12000);
  const query=value=>request('POST','/elements',{using:'xpath',value});
  const button=(name,condition='')=>'//XCUIElementTypeButton[@visible="true" and @enabled="true" and (@label="'+name+'" or @name="'+name+'")'+condition+']';
  const empty=async tree=>emptyOrderEvidence(tree) && (pendingRows(tree)?.length===0 ||
    !!recognize && emptyOrderEvidence(tree,await recognize('ocr')));
  let cancellations=0;
  async function cancel(target){
    const key='cancel-order-'+(++cancellations);
    const buttons=await query(button('取消订单',' and @y="'+target.y+'"'));
    assert.equal(buttons.length,1,'无法唯一定位同一订单的取消按钮');
    const current=cancellableOrders(await source(),request.orderKey);
    assert.ok(current.some(row=>row.y===target.y && row.identity===target.identity && row.cents===target.cents &&
      JSON.stringify(row.labels)===JSON.stringify(target.labels)),'取消前订单位置或内容发生变化');
    await command(buttons[0][elementKey],'click');
    const confirm=await wait(async()=>{
      const labels=nativeOrderLines(await source()).map(l=>l.label);
      if(labels.includes('确定要取消转班吗？'))throw Error('不取消转班订单');
      if(!labels.includes('确定要取消订单吗？') || !labels.includes('取消'))return;
      const matches=await query(button('确定'));
      assert.ok(matches.length<=1,'取消订单的确认按钮不唯一');
      return matches[0];
    },'未出现取消购课订单的确认框',10000,{waitForTransition:true});
    const submit=()=>command(confirm[elementKey],'click');
    if(request.once)await request.once(key,submit,{verify:true});else await submit();
    const same=row=>target.identity && row.identity?target.identity===row.identity:
      target.cents===row.cents && JSON.stringify(target.labels)===JSON.stringify(row.labels);
    const before=current.filter(same).length;
    const result=await wait(async()=>{
      const tree=await source();
      if(!orderPage(tree) || tree.includes('确定要取消订单吗'))return;
      if(await empty(tree))return {empty:true};
      const rows=pendingRows(tree,request.orderKey);
      if(rows?.length && rows.filter(same).length<before)return {empty:false};
    },'取消后未核实目标订单消失，停止操作，不重复取消',18000,{waitForTransition:true});
    request.resolveWrite?.(key,'confirmed');
    note('已确认取消订单，目标记录已移除');
    return result.empty;
  }
  async function cancelNewOrder(previous,receipt){
    beginPage('取消本次新增订单',{pageId:'cancel-new-order',intent:'write',expected:'只取消已通过新增核验的目标订单'});
    const rows=cancellableOrders(await source(),request.orderKey);
    const created=rows.some(r=>r.identity)?await request.createdOrder?.(receipt.submittedAt):undefined;
    const target=newCancellationTarget(rows,previous,receipt,created);
    assert.ok(target,'无法唯一绑定新增订单及取消按钮，未取消任何订单');
    await cancel(target);
  }
  async function clearOrdersAndOpenCourseList() {
    const rows=await open(true,false);
    beginPage('建立待付款空态',{pageId:'pending-orders-clear',intent:'write',timeout:180000,expected:'逐笔确认取消购课订单后出现去选课'});
    let cleared=!rows.length;
    for(let i=0;!cleared && i<30;i++){
      const [target]=cancellableOrders(await source(),request.orderKey);
      assert.ok(target,'未找到可完整识别的待付款购课订单，停止清理');
      cleared=await cancel(target);
    }
    assert.ok(cleared && await empty(await source()),'未确认待付款空态及去选课入口');
    beginPage('待付款空态去选课',{intent:'navigate',expected:'H5 课程列表'});
    await command(await find('去选课','XCUIElementTypeButton'),'click');
  }

  return {
    clearOrdersAndOpenCourseList,cancelNewOrder,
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
      await backToTabs();
      if(enterCourseList)throw Object.assign(Error('当前已有待付款订单，空态入口用例跳过'),{code:'IOS_OPTIONAL_ABSENT'});
      if(rows.length && (Array.isArray(baseline) || (!baseline.complete && (!request.createdOrder || !request.orderKey))))
        throw Object.assign(Error('待付款基线不完整且无法用本次订单号核验，未发起订单。'),{code:'IOS_TEST_BLOCKED'});
      return baseline;
    },
    async verifyNew(previous,receipt) {
      await backToTabs();
      if(request.scanList && request.verificationSession){
        const firstRows=await open();
        await verifySnapshots(previous,receipt,firstRows);
        request.resolveWrite?.('place-order','confirmed');
        return;
      }
      if(!Array.isArray(previous) || previous.length!==0)
        throw Object.assign(Error('旧启动器没有完整待付款基线，仅明确空态可用于新增验证；请升级启动器。'),{code:'EVIDENCE_INCOMPLETE'});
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
