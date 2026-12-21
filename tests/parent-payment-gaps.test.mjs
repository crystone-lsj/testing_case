import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {suites} from '../suites.mjs';
import branches from '../cases/checkout-branches.mjs';
import {validateCheckoutBranch} from './checkout-page-fixtures.mjs';
import {loadScienceFixture} from '../requirements/parent-payment/checkout-fixture.mjs';
import {readCheckoutSurface,createCourseSelection} from '../pages/course-selection.mjs';
import {elementKey} from '../pages/payment-web.mjs';
import {createCartRegression,assertCartFixture,assertOrderGroup} from '../pages/cart-regression.mjs';
import {createOrderReview,expectedPayable} from '../pages/order-review.mjs';
import {assertReceipt,amount} from '../pages/order-confirmation.mjs';
import {checkoutOptions} from '../pages/checkout-options.mjs';

const readOnly=JSON.parse(await readFile(new URL('./checkout-page-fixtures.json',import.meta.url)));
const el=id=>({[elementKey]:id});
const wait=async(fn,message)=>{const result=await fn();assert.ok(result,message);return result;};
const base=(course,cents)=>({loaded:true,courses:[course],payEnabled:true,agreed:true,
  totalText:`¥${(cents/100).toFixed(2)}`,paymentText:`立即支付 ¥${(cents/100).toFixed(2)}`});

test('retired checkout fixtures remain page tests only; active IDs unique',()=>{
  assert.ok(branches.cases.every(c=>!(c.id in readOnly) && !c.id.startsWith('branch-')));
  const ids=suites.flatMap(suite=>suite.cases.map(c=>c.id));
  assert.equal(ids.length,new Set(ids).size);
  for(const [id,fixture] of Object.entries(readOnly))validateCheckoutBranch(id,fixture);
  for(const [id,change] of [['enrollment-overlap',{expectedActions:['继续缴费']}],['cart-online-target',{target:'未选班级'}],
    ['order-coupon-exact',{targetCoupon:'其他券'}],['order-price-delivery',{price:{tuition:10000}}],['order-agreement',{payableCents:0}]]){
    assert.throws(()=>validateCheckoutBranch(id,{...readOnly[id],...change}));
  }
});

test('PAY-34/35: exact action sets reject contradictory, missing, disabled and repeated actions',t=>{
  let actions=[];
  const before=[globalThis.document,globalThis.getComputedStyle];
  t.after(()=>{[globalThis.document,globalThis.getComputedStyle]=before;});
  globalThis.getComputedStyle=()=>({visibility:'visible'});
  globalThis.document={querySelectorAll:()=>actions.map(entry=>({textContent:entry.name??entry,disabled:entry.disabled,getClientRects:()=>[1]}))};
  const hard=['放弃缴费','前去转班'];
  for(actions of [['放弃缴费','继续缴费'],['前去转班'],['放弃缴费'],['放弃缴费','放弃缴费'],['放弃缴费',{name:'前去转班',disabled:true}]]){
    assert.equal(readCheckoutSurface(hard),'invalid-enrollment');
  }
  actions=['放弃缴费'];assert.equal(readCheckoutSurface(actions),'enrollment-blocked');
  actions=['添加学员','继续缴费'];assert.equal(readCheckoutSurface(['继续缴费','添加学员']),'enrollment-review');
});

function makeCart(config){
  return {checkoutEnabled:true,pending:false,popup:null,cards:config.cards.map(({name,subject,lessons})=>({name,subject,
    blocks:[{term:'春季',rows:lessons.map(title=>({title,checked:'true',disabled:false}))}]}))};
}
function cartHarness(config,{wrongRange=false,warning=true}={}){
  const state=makeCart(config),clicks=[];
  let context='NATIVE_APP',order=null;
  const rows=()=>state.cards.flatMap(card=>card.blocks.flatMap(b=>b.rows));
  const request=async(method,path,body)=>{
    if(path==='/contexts')return ['WEBVIEW_cart'];
    if(path==='/context'){context=body.name;return;}
    if(path==='/execute/sync'){
      if(body.script.includes('function cartState'))return structuredClone(state);
      if(body.script.includes('css,expected'))return [el(body.args[0])];
      if(body.script.includes('order-course-card__lesson'))return structuredClone(order);
      if(body.script.includes('lesson-row__check'))return rows().map((_,i)=>el(`check-${i}`));
      return true;
    }
    const action=path.match(/^\/element\/(.+)\/click$/)?.[1];clicks.push(action);
    assert.equal(method,'POST');assert.ok(!action.includes('page__pay'),'专项禁止发起订单');
    if(action.startsWith('check-')){
      const i=Number(action.slice(6));
      if(config.upperCents){
        if(i===0 && rows()[0].checked==='true')rows().forEach(row=>row.checked='false');
        else if(i===1 && rows()[0].checked==='false')state.lowerBlocked=warning;
        else rows()[i].checked='true';
        state.checkoutEnabled=rows()[0].checked==='true';
        state.checkoutDisabled=!state.checkoutEnabled;
        state.total=rows()[1].checked==='true'?'150.00':'30.00';
      }else rows()[i].checked='false';
    }else if(action.includes('page__checkout')){
      if(!config.online){order={...base(config.cards[0].name,config.payableCents),courses:config.cards.map(c=>c.name),cards:config.cards};return;}
      state.popup={title:'请分步结算以下课程',groups:config.cards.flatMap((card,i)=>rows()[i].checked==='true'?[{cards:[card],buttons:1}]:[])};
    }else if(action.includes('nth-child')){
      const i=Number(action.match(/nth-child\((\d+)\)/)[1])-1;
      const card=structuredClone(state.popup.groups[i].cards[0]);
      if(wrongRange)card.lessons=['春季第2～16次课'];
      order={...base(card.name,config.payableCents),cards:[card]};state.popup=null;
    }else if(action.includes('aria-label="关闭"'))state.popup=null;
    else if(action.includes('back-btn'))order=null;
    else assert.fail(`unexpected action: ${action}`);
  };
  let clock=0;
  return {page:createCartRegression({request,now:()=>clock+=30000,setStage(){}}),clicks,context:()=>context};
}

test('PAY-02/03: aggregated card order, class names, subjects and lesson order are all checked',()=>{
  const {cards}=readOnly['cart-layout'];
  const state=makeCart({cards});
  state.cards[0].blocks=cards[0].lessons.map(title=>({term:title.slice(0,2),rows:[{title:title.slice(2),checked:'true',disabled:false}]}));
  assertCartFixture(state,cards);
  for(const mutate of [s=>s.cards.reverse(),s=>s.cards[0].subject='物理',s=>s.cards[0].blocks.reverse(),s=>s.cards[0].blocks[0].rows[0].checked='false']){
    const changed=structuredClone(state);mutate(changed);assert.throws(()=>assertCartFixture(changed,cards));
  }
});

test('PAY-04/13: deselecting upper also clears lower; blocked lower requires observable feedback',async()=>{
  const fixture=readOnly['cart-sections'];
  const ok=cartHarness(fixture);await ok.page.selection(fixture);
  assert.deepEqual(ok.clicks,['check-0','check-1','check-0','check-1']);
  await assert.rejects(cartHarness(fixture,{warning:false}).page.selection(fixture),/联动/);
});

test('PAY-05/06/07: same cart switches to online-only without losing choices',async()=>{
  const fixture=readOnly['cart-mixed-to-online'];const f=cartHarness(fixture);
  await f.page.mixedToOnline(fixture);
  assert.equal(f.clicks.filter(action=>action.startsWith('check-')).length,1);
  assert.equal(f.clicks.filter(action=>action.includes('关闭')).length,2);
  const expected=fixture.cards.map(c=>[c]);
  const groups=expected.map(cards=>({cards,buttons:1}));
  assert.throws(()=>assertOrderGroup({title:'请分步结算以下课程',groups:groups.reverse()},expected),/分组/);
});

test('PAY-15/16/17: regular merge, single online and non-first group all return without payment',async()=>{
  for(const id of ['cart-multi-regular','cart-single-online','cart-online-target']){
    const fixture=readOnly[id], f=cartHarness(fixture);
    await f.page.confirmGroup(fixture);
    assert.ok(f.clicks.at(-1).includes('back-btn'));assert.equal(f.context(),'NATIVE_APP');
    if(id==='cart-online-target')assert.match(f.clicks[1],/nth-child\(3\)/);
  }
  const fixture=readOnly['cart-online-target'], bad=cartHarness(fixture,{wrongRange:true});
  await assert.rejects(bad.page.confirmGroup(fixture),/课段/);
  assert.equal(bad.context(),'NATIVE_APP');
});

const review=deps=>createOrderReview({amount,assertReceipt,begin(){},web:{wait},...deps});
test('PAY-08/20/21: independent price rejects two identical wrong prices and incorrect delivery mode',async()=>{
  const f=readOnly['order-price-delivery'];assert.equal(expectedPayable(f.price),8900);
  const run=diff=>review({read:async()=>({...base(f.course,8900),tuitionText:'¥100',coupon:'优惠券 -¥10',hasAddress:true,addressText:'测试',...diff})}).reviewPrice(f);
  await run({});
  await assert.rejects(run(base(f.course,9900)),/金额与预期不符/);
  await assert.rejects(run({hasAddress:false}),/寄送属性/);
  await assert.rejects(run({coupon:'优惠券 -¥50'}),/优惠券金额/);
  assert.throws(()=>expectedPayable({...f.price,coins:1.1}));
});

function couponHarness(names,{wrongPrice=false,forget=false}={}) {
  const config=readOnly['order-coupon-exact'];let saved=[...names],chosen=[],native=false;
  const actions=[];
  const request=async(method,path,body)=>{
    if(path.endsWith('/selected'))return chosen.includes(path.split('/')[2]);
    assert.equal(path,'/elements');
    const xpath=body.value;
    if(xpath.includes('我的优惠券'))return native?[el('title')]:[];
    if(xpath.includes('icon_checkbox_'))return names.filter(name=>!xpath.includes('StaticText') || xpath.includes(`"${name}"`)).map(el);
    return [el(xpath.includes('使用')?'apply':'back')];
  };
  const web={wait,native:async()=>{},async click(button){
    const id=button[elementKey];actions.push(id);
    if(id==='open'){chosen=[...saved];native=true;}
    else if(id==='apply'){saved=forget?[names.find(n=>n!==config.targetCoupon)]:[...chosen];native=false;}
    else if(id==='back')native=false;
    else chosen=chosen.filter(name=>name!==id);
  }};
  const read=async()=>{
    const coupon=saved.length===2?60:wrongPrice?10:50;
    return {...base(config.course,(100-coupon)*100),coupon:`优惠券 -¥${coupon}.00`,couponButton:el('open')};
  };
  return {actions,run:()=>review({web,read,request,openOrder:async()=>assert.equal(native,false)}).exactCoupon(config)};
}
test('PAY-32: reversing coupon order does not change which coupon is used, and stale selection fails',async()=>{
  const {couponNames,targetCoupon}=readOnly['order-coupon-exact'];
  for(const names of [couponNames,[...couponNames].reverse()]){
    const f=couponHarness(names);await f.run();
    assert.deepEqual(f.actions,['open',couponNames[0],'back','open',couponNames[0],'apply','open','back']);
    assert.ok(!f.actions.includes(targetCoupon));
  }
  await assert.rejects(couponHarness(couponNames,{wrongPrice:true}).run(),/回填/);
  await assert.rejects(couponHarness(couponNames,{forget:true}).run(),/勾选状态/);
});

test('a single enabled benefit plan does not attempt to select a disabled alternative',async()=>{
  const notes=[];
  await checkoutOptions({web:{evaluate:async()=>[{selected:true},{disabled:true}]},read:async()=>({}),note:m=>notes.push(m),begin(){}})();
  assert.ok(notes.some(m=>m.includes('无可切换')));
});

test('PAY-25: read the agreement, return and restore original checkbox without submitting',async()=>{
  const fixture=readOnly['order-agreement'];
  for(const discover of [false,true])for(const start of [true,false]){
    let opened=false,agreed=start,toggles=0;
    const web={wait,native:async()=>{},tap:async(selector,label)=>{
      if(selector.endsWith(' a')){assert.equal(label,`《${fixture.agreementTitle}》`);opened=true;}
      else{assert.equal(label,'我已阅读并同意');agreed=!agreed;toggles++;}
    },click:async button=>{assert.equal(button[elementKey],'back');opened=false;}};
    const request=async(_,path,body)=>{
      assert.equal(path,'/elements');
      if(body.value.includes('返回'))return [el('back')];
      return opened?[el('title')]:[];
    };
    const read=async()=>({...base(fixture.course,fixture.payableCents),agreements:[`《${fixture.agreementTitle}》`],agreed});
    await review({web,request,read,openOrder:async()=>assert.ok(!opened)}).reviewAgreement(discover?{course:fixture.course,discover}:fixture);
    assert.equal(agreed,start);assert.equal(toggles,2);
  }
});

test('PAY-20: clearing address disables save; cancellation must leave order address and amount intact',async()=>{
  const fixture=readOnly['order-address-cancel'];
  for(const discover of [false,true])for(const leak of [false,true]){
    let cleared=false,returned=false;
    const web={wait,tap:async path=>{
      if(path.endsWith('back-btn'))returned=true;
      else assert.ok(path.endsWith('__address-card'));
    },unique:async selector=>el(selector.endsWith('textarea')?'textarea':'valid'),
    evaluate:async fn=>String(fn).includes('address-card__edit')?[{address:'测试地址',contact:'模拟收件人',edit:el('edit')}]:cleared,
    click:async item=>assert.equal(item[elementKey],'edit')};
    const request=async(_,path)=>{assert.equal(path,'/element/textarea/clear');cleared=true;};
    const read=async()=>({...base(fixture.course,fixture.payableCents),addressText:returned&&leak?'':'测试地址',contact:'模拟收件人'});
    const result=review({web,request,read,openOrder:async()=>assert.ok(returned)}).cancelAddressEdit(discover?{course:fixture.course,discover}:fixture);
    if(leak)await assert.rejects(result,/错误回填/);else await result;
    assert.ok(cleared && returned);
  }
});

test('checkout suite: auto cases precede every required setup; absent or invalid fixtures stay local to the case',async()=>{
  const ids=branches.cases.map(c=>c.id);
  assert.equal(ids.length,17);assert.equal(branches.continueOnFailure,true);
  const plan=await readFile(new URL('../requirements/parent-payment/test-plan.md',import.meta.url),'utf8');
  let cursor=-1;
  for(const id of ids){
    const position=plan.indexOf('`'+id+'`');
    assert.ok(position>cursor,'测试计划未按顺序记录 '+id);cursor=position;
  }
  assert.deepEqual(ids.slice(-4),['science-offline','science-online','science-coupon','science-address']);
  assert.ok(branches.cases.slice(0,-4).every(c=>c.dataMode==='none' && !c.prepare));
  const sample=JSON.parse(await readFile(new URL('../requirements/parent-payment/checkout-fixture.example.json',import.meta.url)));
  const read=async()=>JSON.stringify(sample);
  await assert.rejects(loadScienceFixture('science-online',false,read),/启用/);
  sample.payment.wechat.enabled=true;
  assert.equal((await loadScienceFixture('science-online',false,read)).method,'微信支付');
  await assert.rejects(loadScienceFixture('science-address',true,read),/scienceAddress/);
  sample.scienceAddress.phone='13800000000';
  assert.equal((await loadScienceFixture('science-address',true,read)).address.detail,'五道口');
  sample.entries['science-online']={course:'改选其他课'};
  await assert.rejects(loadScienceFixture('science-online',false,read),/固定首课/);
  await assert.rejects(loadScienceFixture('science-offline',false,async()=>'{'),/JSON/);
  await assert.rejects(loadScienceFixture('science-online',false,async()=>{throw Error('ENOENT');}),/配置 payment/);
});

test('auto review: absence is not success, wrong agreement title and price changes are failures',async()=>{
  const fixture={course:'甲',discover:true};
  const page=fields=>review({read:async()=>({...base('甲',10000),...fields})});
  await assert.rejects(page({agreements:[],agreed:null}).reviewAgreement(fixture),{code:'IOS_OPTIONAL_ABSENT'});
  await assert.rejects(page({agreements:['《其他协议》']}).reviewAgreement(fixture),/标题/);
  await assert.rejects(page({}).cancelAddressEdit(fixture),{code:'IOS_OPTIONAL_ABSENT'});
  await assert.rejects(page({totalText:'¥89.00'}).reviewAgreement(fixture),/金额与结算明细/);
  await assert.rejects(page({}).cancelAddressEdit({course:'甲',payableCents:8800}),/金额与预期/);
});
