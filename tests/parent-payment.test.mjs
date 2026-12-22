import test from 'node:test';
import assert from 'node:assert/strict';
import suite from '../cases/parent-payment.mjs';
import { assertReceipt,createOrderConfirmation,waitForUnpaidReturn } from '../pages/order-confirmation.mjs';
import { createPendingPayment,pendingRows,hasNewUnpaid } from '../pages/pending-payment.mjs';
import { checkoutOptions } from '../pages/checkout-options.mjs';
import { elementKey } from '../pages/payment-web.mjs';

const group=['春季数学'];
const receipt={courses:group,cents:8800};
const appId='com.student.learnwhat',wechat='com.tencent.xin',alipay='com.alipay.iphoneclient';
const makeFixture=method=>({method,bundleId:method==='微信支付'?wechat:alipay,timeoutSeconds:180,address:{}});
const fixtures=['微信支付','支付宝支付'].map(makeFixture);
function fakeApp(empty=true){
  const events=[];
  const action=(name,result)=>async(...args)=>{events.push(name);return result;};
  const app={
    pendingPayment:{async snapshot({enterCourseList}={}){events.push('before');return enterCourseList?[]:['existing'];},async verifyNew(previous,current){
      assert.deepEqual(previous,events.includes('pending-list')?[]:['existing']);assert.deepEqual(current,receipt);events.push('pending');
    }},openCartFromMy:action('my'),
    courseSelection:{openCartFromHome:action('home'),cartIsEmpty:action('empty?',empty),openListFromEmptyCart:action('empty-list'),
      openSampleList:action('sample'),waitForList:action('pending-list'),openShortCourseList:action('all-short'),
      addShortCourse:async()=>{events.push('short-detail','add-detail');return group[0];},addCourseFromList:action('add',group[0]),
      openCartFromDetail:action('detail-cart'),checkoutCart:action('checkout')},
    orderConfirmation:{manageAndSelect:action('manage',group),async withOrder(courses,run){assert.deepEqual(courses,group);events.push('confirm');return run();},
    exerciseOptions:action('address+benefit+coupon'),launchUnpaid:action('app-and-return',receipt)},
  };
  return {app,events};
}
const routes=['pending-list','home','my','sample','all-short','short-detail'];
test('all registered routes end at the same unpaid order assertion',async()=>{
  assert.equal(suite.cases.length,routes.length);
  assert.equal(new Set(suite.cases.map(c=>c.id)).size,routes.length);
  for(const [i,entry] of suite.cases.entries()) {
    const {app,events}=fakeApp();await entry.run(app,fixtures[i%2]);
    assert.deepEqual(events,['before',routes[i],...(i===1 || i===2?['empty?','empty-list']:[]),i===5?'add-detail':'add','detail-cart',
      'manage','checkout','confirm','address+benefit+coupon','app-and-return','pending']);
  }
});
test('a nonempty cart proceeds without attempting a second addition',async()=>{
  for(const entry of suite.cases.slice(1,3)) {
    const {app,events}=fakeApp(false);await entry.run(app,fixtures[0]);
    assert.ok(!events.includes('add'));assert.equal(events.at(-1),'pending');
  }
});
const tags=items=>items.map(label=>`<XCUIElementTypeStaticText visible="true" label="${label}"/>`).join('');
const pending=(...labels)=>pendingRows(tags(['我的订单','待付款',...labels]));
test('an old order, a different price or a pay button on a different course cannot pass',()=>{
  const old=pending('春季数学','共1个课程 应付款：¥88.00','立即支付');
  const empty=pending('您还没有待付款订单');
  assert.deepEqual(empty,[]);assert.ok(hasNewUnpaid(empty,old,receipt));assert.ok(!hasNewUnpaid(old,old,receipt));
  assert.ok(!hasNewUnpaid(empty,pending('春季数学','应付款：¥99','立即支付','语文','应付款：¥88','立即支付'),receipt));
  assert.equal(pending('春季数学','实付款：¥88','支付成功'),undefined);
  const unavailable=pending('春季数学','应付款：¥88');
  assert.equal(unavailable.length,1);assert.equal(unavailable[0].payable,false);
  assert.ok(!hasNewUnpaid(empty,unavailable,receipt));
});
const order={loaded:true,courses:group,paymentText:'立即支付 ¥88.00'};
test('reject paid, zero-price, unrelated course, amount mismatch and certification flows',()=>{
  assert.deepEqual(assertReceipt(order,group,8800),receipt);
  for(const diff of [{success:true},{paymentText:'立即支付 ¥0.00'},{courses:['语文']},{paymentText:'立即支付 ¥99'},{paymentText:'完成认证并支付'}]) {
    assert.throws(()=>assertReceipt({...order,...diff},group,8800));
  }
});
test('handoff requires observation of the expected channel followed by 学什么',async()=>{
  const wait=async(fn,msg)=>{for(let i=0;i<4;i++)if(await fn())return;throw Error(msg);};
  const attempt=(fixture,frames)=>waitForUnpaidReturn({...fixture,wait,active:async()=>frames.shift()});
  for(const fixture of fixtures) {
    await attempt(fixture,[appId,fixture.bundleId,fixture.bundleId,appId]);
    await assert.rejects(attempt(fixture,[appId,appId]),/未检测到/);
    await assert.rejects(attempt(fixture,[fixture.bundleId]),/人工不付款/);
    await assert.rejects(attempt(fixture,[fixture.bundleId===alipay?wechat:alipay]),/错误的支付渠道/);
  }
});

test('missing optional address and plan do not block the coupon branch or order',async()=>{
  const notes=[];
  const run=checkoutOptions({web:{evaluate:async()=>[]},read:async()=>({loaded:true,hasAddress:false,coupon:'无可用优惠券'}),begin(){},note:m=>notes.push(m)});
  await run();assert.equal(notes.length,3);
});

test('payment channel inspection reveals a lazy payment surface before declaring it absent',async()=>{
  let revealed=false;
  const request=async(method,path,body)=>{
    if(path==='/execute/sync'){
      if(body.script.includes('scrollIntoView')){revealed=true;return true;}
      if(body.script.includes('function readCheckout'))return {
        loaded:true,success:false,courses:group,semesters:[['春季']],subjectTags:[],
        paymentText:'立即支付 ¥88.00',totalText:'¥88.00',payEnabled:true,
        paymentLoading:false,paymentError:false,
        methods:revealed?[{name:'微信支付',disabled:false}]:[],method:'微信支付',
        agreed:false,agreements:[],hasAddress:false,addressText:'',contact:'',
        tuitionText:'¥88.00',coupon:'',couponButton:null,couponDisabled:false,couponPlanPending:false,
      };
      return true;
    }
    if(path==='/context')return;
    throw Error(`${method} ${path}`);
  };
  const page=createOrderConfirmation({request,beginPage(){}});
  assert.deepEqual(await page.inspectChannels(fixtures),['微信支付']);
  assert.equal(revealed,true);
});

test('confirmation pages may include the semester in the full title while the cart uses an abbreviation',()=>{
  const state={loaded:true,success:false,courses:['【线下】一年级寒假S'],semesters:[['寒假']],
    paymentText:'立即支付 ¥88.00',totalText:'¥88.00'};
  assert.doesNotThrow(()=>assertReceipt(state,['【线下】一年级S'],8800));
});

function checkoutHarness({methods=fixtures.map(f=>({name:f.method})),paymentError=false,agreement=false,back=order,external=wechat,paymentText=order.paymentText,submitError}={}) {
  const clicks=[],frames=[external,appId];let phase='ready';let channel='';let clock=0;
  const request=async(method,path,body)=>{
    if (path==='/context')return;
    if (path==='/contexts') return ['NATIVE_APP','WEBVIEW_1'];
    if(path==='/execute/sync') {
      const {script,args}=body;
      if(script.includes('function readCheckout'))return phase==='returned'?back:{...order,methods,paymentError,paymentText,method:channel,agreed:agreement,payEnabled:agreement};
      if(script.includes('exactText') || script.includes('css,expected')) return [{[elementKey]:args[1]??'submit'}];
      if(script.includes('document.visibilityState'))return true;
    }
    if(path.endsWith('/click')){
      const action=path.split('/')[2];clicks.push(action);
      if(action==='我已阅读并同意')agreement=true;
      else if(action==='submit'){assert.ok(agreement);if(submitError)throw submitError;phase='external';}
      else channel=action;
      return;
    }
    throw Error(path);
  };
  const mobile=async cmd=>{assert.equal(cmd,'activeAppInfo');const bundleId=frames.shift();if(bundleId===appId)phase='returned';return {bundleId};};
  return {clicks,page:createOrderConfirmation({request,mobile,now:()=>clock+=100,setStage(){},note(){}})};
}
test('the real checkout adapter selects both methods, agrees and submits exactly once before manual return',async()=>{
  for(const f of fixtures) {
    const {page,clicks}=checkoutHarness({external:f.bundleId});
    assert.deepEqual(await page.launchUnpaid(f,group),receipt);
    assert.deepEqual(clicks,[f.method==='微信支付'?'支付宝支付':'微信支付',f.method,'我已阅读并同意','submit']);
  }
});
test('no confirmation without agreement, no retry on wrong channel or wrong returned order',async()=>{
  for (const config of [{agreement:null},{external:alipay},{back:{...order,courses:['另一门课']}}]) {
    const {page,clicks}=checkoutHarness(config);
    await assert.rejects(page.launchUnpaid(fixtures[0],group));
    assert.equal(clicks.filter(c=>c==='submit').length,config.agreement===null?0:1);
  }
});

test('PAY-22/33: uncertain submit stops handoff without clicking twice; fixed wrong amount stops before the click',async()=>{
  const timeout=checkoutHarness({submitError:new Error('timeout')});
  await assert.rejects(timeout.page.launchUnpaid(fixtures[0],group),{code:'IOS_PAYMENT_HANDOFF'});
  assert.equal(timeout.clicks.filter(c=>c==='submit').length,1);
  const changed=checkoutHarness();
  await assert.rejects(changed.page.launchUnpaid({...fixtures[0],payableCents:8799},group),/支付金额与预期不符/);
  assert.ok(!changed.clicks.includes('submit'));
});

test('in one order, reuse the test address, switch to another, change plans, select and switch two coupons',async()=>{
  const events=[];
  const address={name:'测试',phone:'13800000000',region:['北京市','北京市','海淀区'],detail:'测试地址甲'};
  const rows=[address,{...address,detail:'地址乙'}].map((r,i)=>({...r,region:r.region.join(''),element:'address'+i}));
  const checks=[true,true];let plan=0,addr=0,applied=false;
  const web={
    wait:async(fn,msg)=>{const result=await fn();assert.ok(result,msg);return result;},
    evaluate:async fn=>{
      const code=String(fn);
      if(code.includes('order-benefit-plan'))return [0,1].map(i=>({el:'plan'+i,selected:i===plan,coupon:i===0}));
      if(code.includes('address-card_desc'))return rows;
      if(code.includes('address-page'))return true;
      throw Error(code);
    },
    native:async()=>events.push('native'),tap:async selector=>assert.ok(selector.includes('address-card')),
    click:async el=>{
      events.push(el);
      if(el.startsWith?.('plan'))plan=Number(el.at(-1));
      if(el.startsWith?.('address'))addr=Number(el.at(-1));
      if(el==='coupon')assert.equal(plan,0);
      if(el[elementKey]==='apply')applied=true;
      else if(el[elementKey])checks[el[elementKey]]= !checks[el[elementKey]];
    },
  };
  const request=async(method,path,body)=>{
    if(path==='/elements')return body.value.includes('icon_checkbox')?[0,1].map(i=>({[elementKey]:String(i)})):[{[elementKey]:'apply'}];
    const i=Number(path.split('/')[2]);return path.endsWith('selected')?checks[i]:'icon_checkbox_un';
  };
  const state=()=>({loaded:true,hasAddress:true,addressText:rows[addr].region+rows[addr].detail,contact:address.name+address.phone,
    paymentText:applied?'立即支付 ¥50.00':'立即支付 ¥100.00',totalText:applied?'¥50.00':'¥100.00',
    coupon:applied?'优惠券 -¥50.00':'优惠券 查看优惠券',couponButton:'coupon'});
  await checkoutOptions({web,request,read:async()=>state(),openOrder:async()=>state(),begin(){},note(){}})(address);
  assert.deepEqual(events.slice(0,6),['address0','address1','address0','plan1','plan0','coupon']);assert.deepEqual(checks,[false,true]);
});

test('create the specified address once when none exists and verify form fields, region and return',async()=>{
  const data={name:'测试',phone:'13800000000',region:['北京市','北京市','海淀区'],detail:'五道口'};
  const fields=[],regions=[];let saved=0;
  const web={
    wait:async(fn,msg)=>{const result=await fn();assert.ok(result,msg);return result;},
    tap:async selector=>{if(selector.includes('save'))saved++;},unique:async selector=>({[elementKey]:selector}),
    evaluate:async(fn,name)=>{
      if(String(fn).includes('van-cascader'))return name;
      if(String(fn).includes('address-card_desc')||String(fn).includes('order-benefit-plan'))return [];
      return true;
    },click:async region=>regions.push(region),
  };
  const request=async(method,path,{text})=>fields.push(text);
  await checkoutOptions({web,request,read:async()=>({loaded:true,hasAddress:true,addressText:'北京海淀区五道口',contact:data.name+data.phone}),begin(){},note(){}})(data);
  assert.deepEqual(fields,[data.name,data.phone,data.detail]);assert.deepEqual(regions,data.region);assert.equal(saved,1);
});

test('management changes a checkbox, exits without deleting and selects only the intended course',async()=>{
  let editing=false;const marks=[false,false],selected=[true,true];const clicks=[];
  const request=async(method,path,body)=>{
    if(path==='/context')return;
    if(path==='/contexts')return ['WEBVIEW_1'];
    if(path==='/execute/sync') {
      if(body.script.includes('lesson-row__check'))return ['语文','数学'].map((course,i)=>({el:{[elementKey]:String(i)},course,label:course,enabled:true,selected:(editing?marks:selected)[i]}));
      if(body.script.includes('css,expected'))return [{[elementKey]:body.args[1]??body.args[0]}];
      return true;
    }
    if(path.endsWith('/click')){
      const action=path.split('/')[2];clicks.push(action);
      if(action==='管理'||action==='退出管理')editing=action==='管理';
      else {const state=editing?marks:selected;state[action]=!state[action];}
    }
  };
  const page=createOrderConfirmation({request,setStage(){}});
  assert.deepEqual(await page.manageAndSelect('数学'),['数学']);
  assert.deepEqual(clicks,['管理','1','退出管理','0']);assert.deepEqual(selected,[false,true]);
});

test('different list and detail titles are allowed; the cart badge must increase by exactly one',async()=>{
  const {createCourseSelection}=await import('../pages/course-selection.mjs');
  for(const [name,count,expected] of [['秋季数学',1,true],['秋季数学',0,false],['秋季数学',2,false],['【线下】一年级寒假S',1,true]]) {
    const clicks=[];let clock=0;
    const request=async(method,path,body)=>{
      if(path==='/context')return;
      if(path==='/contexts')return ['WEBVIEW_1'];
      if(path.endsWith('/click')){clicks.push(path.split('/')[2]);return;}
      if(path==='/execute/sync') {
        if(body.script.includes('course-card__title'))return [{name:'秋季数学',el:{[elementKey]:'list'}}];
        if(body.script.includes('footer-tool__cart-count'))return clicks.includes('add')?{name,count,added:true}:{name,count:0,action:{[elementKey]:'add'}};
        return true;
      }
      throw Error(path);
    };
    const page=createCourseSelection({now:()=>clock+=20000,request,setStage(){}});
    const result=page.addCourseFromList();
    if(expected)assert.equal(await result,name);
    else await assert.rejects(result,/购物车角标/);
    assert.deepEqual(clicks,['list','add']);
  }
});

test('立即付款 is clicked once inside 学什么, followed by manual return and a new unpaid order',async()=>{
  for(const fixture of fixtures) {
    const paymentText='立即付款 ￥88.00';
    const {page,clicks}=checkoutHarness({paymentText,back:{...order,paymentText},external:fixture.bundleId});
    const current=await page.launchUnpaid(fixture,group);
    assert.equal(clicks.filter(c=>c==='submit').length,1);
    const previous=pending('您还没有待付款订单');
    const after=pending('春季数学','共1个课程 应付款：¥88.00','立即付款');
    assert.ok(hasNewUnpaid(previous,after,current));assert.ok(!hasNewUnpaid(after,after,current));
  }
  assert.deepEqual(assertReceipt({...order,paymentText:'立即付款',totalText:'¥88.00'},group,8800),receipt);
  assert.throws(()=>assertReceipt({...order,paymentText:'立即付款',totalText:'¥0.00'},group));
});

test('single rendered payment method replaces preferred channel and validates the actual external app',async()=>{
  for(const [preferred,actual] of [[fixtures[0],fixtures[1]],[fixtures[1],fixtures[0]]]){
    const options={methods:[{name:actual.method}],external:actual.bundleId};
    const {page,clicks}=checkoutHarness(options);
    assert.deepEqual(await page.launchUnpaid({...preferred,enabled:fixtures},group),receipt);
    assert.deepEqual(clicks,[actual.method,'我已阅读并同意','submit']);
    const blocked=checkoutHarness(options);
    await assert.rejects(blocked.page.launchUnpaid(preferred,group),{code:'IOS_TEST_BLOCKED'});
    assert.deepEqual(blocked.clicks,[]);
  }
});
test('zero-price and error states stop before any payment operation',async()=>{
  for(const options of [{methods:[],paymentText:'确认报名'},{methods:[],paymentError:true}]){
    const {page,clicks}=checkoutHarness(options);
    await assert.rejects(page.launchUnpaid(fixtures[0],group),/报名|加载失败/);
    assert.deepEqual(clicks,[]);
  }
});

test('pending empty checkout clicks once and skips with existing orders',async()=>{
  const ordersTree=tags(['我的订单','待付款']);
  for(const empty of [true,false]){
    const clicks=[],commands=[];
    const page=createPendingPayment({openMyTab:async()=>{},beginPage(){},note(){},find:async label=>label,
      navigation:{backToTabs:async()=>commands.push('back-to-tabs')},
      command:async id=>clicks.push(id),
      request:async()=>ordersTree+(empty?tags(['您还没有待付款订单']):tags(['春季数学','共1个课程 应付款：¥88.00','立即支付'])),
      mobile:async command=>{commands.push(command);return {bundleId:appId};}});
    if(empty){
      assert.deepEqual(await page.snapshot({enterCourseList:true}),[]);
      assert.deepEqual(clicks,['待付款','去选课']);assert.deepEqual(commands,[]);
    } else {
      await assert.rejects(page.snapshot({enterCourseList:true}),{code:'IOS_OPTIONAL_ABSENT'});
      assert.deepEqual(clicks,['待付款']);assert.deepEqual(commands,['back-to-tabs']);
    }
  }
});
