import test from 'node:test';
import assert from 'node:assert/strict';
import {readCheckoutSurface,requireDirectCheckout,createCourseSelection} from '../pages/course-selection.mjs';
import {verifySplitCheckout} from '../pages/split-checkout.mjs';
import {amount,assertReceipt,createOrderConfirmation} from '../pages/order-confirmation.mjs';
import {hasNewUnpaid,pendingRows} from '../pages/pending-payment.mjs';
import {orderCheck} from '../verification/parent-payment.mjs';
import {elementKey} from '../pages/payment-web.mjs';

const receipt={courses:['寒假数学'],cents:8800};
const order={loaded:true,courses:receipt.courses,paymentText:'立即支付 ¥88.00',totalText:'¥88.00'};

test('confirmation and pending orders cannot use a different term or an order with extra courses',()=>{
  assert.deepEqual(assertReceipt(order,receipt.courses),receipt);
  assert.throws(()=>assertReceipt({...order,courses:['春季数学']},receipt.courses),/课程不一致/);
  assert.throws(()=>assertReceipt({...order,totalText:'¥89.00'},receipt.courses),/金额与结算明细不一致/);
  assert.throws(()=>assertReceipt({...order,enrollmentGuard:true},receipt.courses),/报名冲突/);
  assert.equal(amount('￥1,120.00'),112000);
  for(const bad of ['¥1,00.00','¥120.001','¥1.2.3'])assert.equal(amount(bad),null);
  for(const labels of [['春季数学'],['寒假数学','英语']]){
    const row={labels,cents:8800};
    assert.equal(hasNewUnpaid([],[row],receipt),false);
    const after={rows:[row],complete:true};
    const before={rows:[],complete:true};
    assert.equal(orderCheck(before,after,receipt,undefined).status,'UNKNOWN');
  }
});

test('a different tab and a clipped payment button cannot produce a successful unpaid assertion',()=>{
  const labels=['我的订单','待付款','全部','【线下】寒假数学','共1个课程 应付款：¥88','立即支付'];
  const tree=labels.map(label=>`<XCUIElementTypeStaticText visible="true" selected="${label==='全部'}" label="${label}"/>`).join('');
  assert.equal(pendingRows(tree),undefined);
  const before={rows:[],complete:false};
  const after={rows:[{labels:receipt.courses,cents:8800,identity:'expected',payable:false,payabilityObserved:false}],complete:false};
  assert.equal(orderCheck(before,after,receipt,undefined,{key:'expected'}).reason,'pay-control-unobserved');
});

test('enrollment guard or split is not a confirmation page; no secondary navigation is taken',async()=>{
  for(const [surface,actions] of [['enrollment-blocked',['放弃缴费','前去转班']],['enrollment-review',['继续缴费','添加学员']]]){
    const oldDoc=globalThis.document, oldStyle=globalThis.getComputedStyle;
    try {
      globalThis.document={querySelectorAll:()=>actions.map(textContent=>({textContent,getClientRects:()=>[1]}))};
      globalThis.getComputedStyle=()=>({visibility:'visible'});
      assert.equal(readCheckoutSurface(),surface);
    } finally {globalThis.document=oldDoc;globalThis.getComputedStyle=oldStyle;}
    assert.throws(()=>requireDirectCheckout(surface),{code:'IOS_TEST_BLOCKED'});
    const clicks=[];
    const request=async(_,route,body)=>{
      if(route==='/contexts')return ['WEBVIEW_1'];
      if(route==='/context')return;
      if(route==='/execute/sync'){
        if(body.script.includes('readCheckoutSurface'))return surface;
        if(body.script.includes('aria-checked="true"'))return ['目标班'];
        if(body.script.includes('css,expected'))return [{[elementKey]:'checkout'}];
        return true;
      }
      assert.equal(route,'/element/checkout/click');clicks.push(route);
    };
    const page=createCourseSelection({request,setStage(){}});
    await page.checkoutCart({expectedCourse:'目标班',expectedGuard:surface});
    assert.equal(clicks.length,1);
  }
  assert.throws(()=>requireDirectCheckout('split'),{code:'IOS_TEST_BLOCKED'});
  assert.throws(()=>requireDirectCheckout('quote-error'),/报价失败/);
  assert.doesNotThrow(()=>requireDirectCheckout('order'));
});

function cartHarness(mode) {
  const clicks=[];
  let editing=false;
  const selected=[true,true];
  const rows=[{course:'数学',semester:'春季',classIndex:0},{course:'数学',semester:mode==='ambiguous'?'春季':'寒假',classIndex:1}];
  const marks=[false,false];
  const request=async(_,path,body)=>{
    if(path==='/context')return;
    if(path==='/contexts')return ['WEBVIEW_1'];
    if(path==='/execute/sync'){
      if(body.script.includes('lesson-row__check'))return rows.map((row,i)=>({...row,el:{[elementKey]:String(i)},enabled:true,selected:(editing?marks:selected)[i],label:row.semester}));
      if(body.script.includes('css,expected'))return [{[elementKey]:body.args[1]??body.args[0]}];
      return true;
    }
    const id=path.split('/')[2];clicks.push(id);
    if(id==='管理'||id==='退出管理')editing=id==='管理';
    else {const state=editing?marks:selected;state[id]=!state[id];}
  };
  return {page:createOrderConfirmation({request,setStage(){}}),clicks,selected};
}

test('cart selection preserves the requested semester and does not choose between ambiguous same-term classes',async()=>{
  const {page,clicks,selected}=cartHarness('different');
  assert.deepEqual(await page.manageAndSelect('寒假数学'),['数学']);
  assert.deepEqual(clicks,['管理','1','退出管理','0']);
  assert.deepEqual(selected,[false,true]);
  const ambiguous=cartHarness('ambiguous');
  await assert.rejects(ambiguous.page.manageAndSelect('春季数学'),/无法唯一定位/);
  assert.deepEqual(ambiguous.clicks,['管理']);
});

function splitHarness({regular,online,reverse=false,dropLesson=false}) {
  const cards=[...regular,...online].map(name=>({name,lessons:[{checked:'true',disabled:false,label:'第一段'}]}));
  cards[0].lessons.push({checked:'false',disabled:true,label:'禁用段'});
  const groups=[...(regular.length?[regular]:[]),...(reverse?[...online].reverse():online).map(name=>[name])];
  const clicks=[];let shown=false;let context='NATIVE_APP';
  const request=async(_,path,body)=>{
    if(path==='/contexts')return ['WEBVIEW_1'];
    if(path==='/context'){context=body.name;return;}
    if(path==='/execute/sync'){
      if(body.script.includes('readSurface'))return {ready:true,cards,dialog:shown?{title:'请分步结算以下课程',
        groups:groups.map(names=>({checkout:1,cards:names.map(name=>({name,selectedLessons:dropLesson?2:1}))}))}:null};
      if(body.script.includes('css,expected'))return [{[elementKey]:body.args[0].includes('aria-label')?'close':'cart-checkout'}];
      return true;
    }
    const id=path.split('/')[2];
    assert.ok(['close','cart-checkout'].includes(id),'禁止点击分组结算，更不能下单');
    clicks.push(id);shown=id==='cart-checkout';
  };
  return {request,clicks,get context(){return context;}};
}

test('mixed and online-only split checks order, selected lesson count and close without creating orders',async()=>{
  const online=['在线B','在线A'];
  for(const regular of [['常规A','常规B'],[]]){
    const fixture={regular,online};
    const harness=splitHarness(fixture);
    await verifySplitCheckout(harness.request,Date.now,fixture);
    assert.deepEqual(harness.clicks,['cart-checkout','close']);
    assert.equal(harness.context,'NATIVE_APP');
    for(const diff of [{reverse:true},{dropLesson:true}]){
      const wrong=splitHarness({...fixture,...diff});
      await assert.rejects(verifySplitCheckout(wrong.request,Date.now,fixture),/班级、课段数量或在线组顺序不符/);
      assert.equal(wrong.context,'NATIVE_APP');
    }
  }
});
