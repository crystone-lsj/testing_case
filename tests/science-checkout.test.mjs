import test from 'node:test';
import assert from 'node:assert/strict';
import {scienceIdentity,sameScienceCourse,targetCartRow,checkOrderIdentity} from '../pages/science-course.mjs';
import {homeSubjects,homeGrade} from '../pages/home-subjects.mjs';
import suite from '../cases/checkout-branches.mjs';
import {homeIcons,scienceCandidate,createCourseSelection} from '../pages/course-selection.mjs';
import {cancellableOrders,newCancellationTarget,createPendingPayment} from '../pages/pending-payment.mjs';
import {assertReceipt,createOrderConfirmation} from '../pages/order-confirmation.mjs';
import {checkoutOptions} from '../pages/checkout-options.mjs';
import {createOrderReview} from '../pages/order-review.mjs';
import {elementKey} from '../pages/payment-web.mjs';

const run=(id,app,fixture={})=>suite.cases.find(c=>c.id===id).run(app,fixture);
const el=id=>({[elementKey]:id});
const wait=async(check,message)=>{const value=await check();assert.ok(value,message);return value;};
const receipt={courses:['科学甲'],cents:8800};
const state={courses:receipt.courses,loaded:true,payEnabled:true,paymentText:'立即支付 ¥88.00',totalText:'¥88.00'};
function mock(){
  const events=[];
  const step=(name,result)=>async()=>{events.push(name);return result;};
  let current;
  const app={note:s=>events.push(s),navigation:{backToTabs:step('tabs')},openCartFromMy:step('my-cart'),
    courseSelection:{
      openHomeSubjectList:async name=>events.push(name),openTermList:async term=>events.push(term),openShortCourseList:step('short'),
      openCartFromHome:step('home-cart'),clearCartForEmptyEntry:step('clear'),openListFromEmptyCart:step('list'),
      openTermSubjectList:async(term,subject)=>assert.deepEqual([term,subject],['秋季课','科学思维']),
      selectCourseMode:async mode=>events.push(mode),
      async addScienceCourse({replace}){
        current=replace?'科学乙':'科学甲';events.push(current);
        return {course:current,detailCents:10000};
      },
      openCartFromDetail:step('detail-cart'),readCartEvidence:async()=>({rows:[{course:'原有课程',selected:0},{course:current,selected:1}],cents:9000}),
      checkoutCart:async args=>{
        assert.equal(args.expectedCourse,'科学甲');assert.equal(args.singleGroup,true);assert.equal(args.detail.course,'科学甲');
        events.push('checkout');
      },
      checkCartDetail:step('detail-return'),checkService:step('service'),checkDiagnosis:step('diagnosis'),
    },
    pendingPayment:{snapshot:step('baseline',[]),verifyNew:step('verify'),cancelNewOrder:step('cancel')},
    orderConfirmation:{
      manageAndSelect:step('select',receipt.courses),withOrder:async(courses,fn)=>{events.push('confirm');return fn(courses);},
      checkCouponEntry:step('coupon'),readState:async()=>({...state,couponButton:true,hasAddress:true,addressText:'地区',contact:'测试'}),
      addressRegression:step('address'),launchUnpaid:async fixture=>{
        assert.equal(fixture.payableCents,8800);events.push('submit');return receipt;
      },
    }};
  return {app,events};
}

test('empty cart, diagnosis, service and cart detail are independent and never submit',async()=>{
  for(const [id,expected] of [['h5-home-cart','home-cart'],['h5-my-cart','my-cart'],
    ['science-service','service'],['science-diagnosis','diagnosis'],['science-cart-detail','detail-return']]){
    const {app,events}=mock();
    await run(id,app);
    assert.ok(events.includes(expected));
    if(id==='science-diagnosis')assert.deepEqual(events,['美育','diagnosis']);
    if(id.startsWith('h5-'))assert.deepEqual(events,[expected,'clear','list','tabs']);
    else assert.ok(!events.includes('clear'));
    assert.ok(!events.includes('submit'));
  }
});
test('offline, online, coupon and address paths record distinct prices and cancel only after verification',async()=>{
  for(const id of ['science-offline','science-online','science-coupon','science-address']){
    const {app,events}=mock();
    await run(id,app);
    assert.ok(events.includes(['science-offline','science-coupon'].includes(id)?'线下面授':'在线网课'));
    assert.equal(events.includes('coupon'),id==='science-coupon');
    assert.deepEqual(events.filter(e=>['clear','checkout','confirm','submit'].includes(e)),['checkout','confirm','submit']);
    assert.equal(events.includes('address'),id==='science-address');
    assert.match(events.join(' '),/科学甲.*10000 分.*9000 分.*科学甲.*8800 分/);
    assert.deepEqual(events.slice(-3),['submit','verify','cancel']);
    assert.equal(events.filter(v=>v==='submit').length,1);
  }
  const {app,events}=mock();
  app.pendingPayment.verifyNew=async()=>{throw Error('unproven');};
  await assert.rejects(run('science-online',app),/unproven/);
  assert.ok(!events.includes('cancel'));
});
test('address required and independent amount mismatches stop submission',async()=>{
  const {app,events}=mock();
  app.orderConfirmation.readState=async()=>state;
  await assert.rejects(run('science-online',app),/地址/);
  await assert.rejects(run('science-offline',app,{payableCents:9900}),/预期/);
  assert.ok(!events.includes('submit'));
});
test('replacement keeps first item until second add and rejects both items in cart',async()=>{
  const {app,events}=mock();
  await run('science-replace',app);
  assert.deepEqual(events.filter(v=>['clear','科学甲','科学乙','submit'].includes(v)),['科学甲','科学乙']);
  let count=0;
  app.courseSelection.readCartEvidence=async()=>({rows:++count===1?[{course:'科学甲'}]:[{course:'科学甲'},{course:'科学乙'}]});
  await assert.rejects(run('science-replace',app),/仍存在原班级/);
});
const node=(label,y,role='StaticText')=>'<XCUIElementType'+role+' visible="true" enabled="true" label="'+label+'" y="'+y+'" x="10" height="30"/>';
test('home icon bounds exclude same-name semester card; strict first course is not a subject-name search',()=>{
  const icons=node('科学思维',110)+node('新科目',120)+node('科学思维',380);
  assert.deepEqual(homeIcons(icons,{x:0,y:100,width:300,height:80}),['科学思维','新科目']);
  const rows=[{name:'甲',subject:'一'},{name:'乙',subject:'二',text:'诊断'},{name:'丙',subject:'一'}];
  assert.equal(scienceCandidate(rows),rows[0]);
  assert.equal(scienceCandidate(rows,{diagnosis:true}),rows[1]);
  const replace={course:'甲',subject:'一'};
  assert.equal(scienceCandidate(rows,{replace}),rows[2]);
  assert.throws(()=>scienceCandidate(rows.slice(0,2),{replace}),{code:'IOS_OPTIONAL_ABSENT'});
});
test('summer alias and science term both use the semester collection, not an identically named icon',async()=>{
  const paths=[];
  const page=createCourseSelection({setStage(){},request:async(_,path,body)=>{
    if(path==='/elements'){
      paths.push(body.value);
      return body.value.includes('暑期课')?[]:[el('one')];
    }
    if(path==='/source')return node('一年级',32,'Button');
    if(path==='/contexts')return ['WEBVIEW_1'];
    return true;
  }});
  await page.openTermList('暑期课');
  await page.openTermSubjectList('秋季课','科学思维');
  assert.ok(paths.some(p=>p.includes('暑假课')));
  assert.match(paths.at(-1),/CollectionView.*最早.*Cell.*科学思维/);
});
const header=node('我的订单',10)+node('待付款',45);
const card=(id,y)=>node('订单号：'+id,y)+node('【面授】科学甲',y+30)+node('共1个课程 应付款：¥88.00',y+60)+
  node('取消订单',y+100,'Button')+node('立即支付',y+100,'Button');
const old=header+card('old01',90);
const both=old+card('new02',290);
test('same-priced old orders and clipped or unrelated cancel controls cannot be mistaken for a new order',()=>{
  const rows=cancellableOrders(both,v=>v);
  const previous={complete:true,rows:rows.slice(0,1)};
  assert.equal(rows.length,2);
  assert.equal(newCancellationTarget(rows,previous,receipt),undefined);
  assert.equal(newCancellationTarget(rows,previous,receipt,{key:'new02'}).y,390);
  assert.equal(newCancellationTarget(rows,previous,receipt,{key:'old01'}),undefined);
  assert.equal(newCancellationTarget([rows[1]],[],{...receipt,cents:100}),undefined);
  assert.equal(cancellableOrders(old.replace('取消订单','其他')+node('取消订单',480,'Button')).length,0);
});
test('cancel only the matched footer, require purchase confirm text, check disappearance',async()=>{
  let tree=both;
  const clicks=[];
  const request=async(_,path,body)=>{
    if(path==='/source')return tree;
    assert.equal(path,'/elements');
    if(body.value.includes('取消订单')){
      assert.match(body.value,/@y="390"/);
      return [el('cancel-new')];
    }
    assert.match(body.value,/确定/);
    return [el('confirm')];
  };
  request.orderKey=v=>v;request.createdOrder=async()=>({key:'new02'});
  const page=createPendingPayment({request,note(){},beginPage(){},command:async id=>{
    clicks.push(id);
    tree=id==='cancel-new'?both+node('确定要取消订单吗？',200)+node('取消',240,'Button'):old;
  }});
  await page.cancelNewOrder({complete:true,rows:cancellableOrders(old,v=>v)},receipt);
  assert.deepEqual(clicks,['cancel-new','confirm']);
  assert.equal(tree,old);
});
test('coupon plan selected first; even an empty coupon list must be native, then return to same amount',async()=>{
  const actions=[];let native=false;
  const web={wait,native:async()=>{native=true;},click:async row=>{
    actions.push(row);
    if(row==='back')native=false;
  }};
  const read=async()=>({...state,coupon:'暂无可用',couponButton:actions.length?'open':'select',couponPlanPending:!actions.length});
  const request=async(_,path,{value})=>value.includes('我的优惠券')?(native?['title']:[]):['back'];
  const review=createOrderReview({web,request,begin(){},assertReceipt,read,openOrder:async()=>assert.ok(!native)});
  await review.checkCouponEntry(receipt.courses);
  assert.deepEqual(actions,['select','open','back']);
});
test('address regression persists new default and deletes only the original selection, not another address',async()=>{
  const data={name:'测试',phone:'13800000000',region:['北京市','北京市','海淀区'],detail:'五道口'};
  const row=(element,detail)=>({...data,region:data.region.join(''),detail,element});
  const original=row('original','甲'),other=row('other','乙'),target=row('target',data.detail);
  let rows=[other,original],selected=original,marked,managing=false,checked=false;
  const read=async()=>({loaded:true,hasAddress:true,contact:data.name+data.phone,addressText:selected.region+selected.detail});
  const web={wait,unique:async css=>el(css),evaluate:async(fn,name)=>{
    const script=String(fn);
    if(script.includes('address-card_desc'))return rows.map(r=>({...r,selected:r===selected,marked:r===marked,isDefault:r===target}));
    if(script.includes('van-cascader'))return name;
    if(script.includes('default input'))return checked;
    return true;
  },tap:async(css,text)=>{
    if(css.includes('form__default'))checked=true;
    if(css.includes('page__save')){assert.ok(checked);rows.push(target);selected=target;}
    if(text==='管理')managing=true;
    if(text==='退出管理')managing=false;
    if(css.includes('van-dialog__confirm')){assert.equal(marked,original);rows=rows.filter(r=>r!==marked);}
  },click:async id=>{
    if(data.region.includes(id))return;
    const item=rows.find(r=>r.element===id);
    if(managing)marked=item;else selected=item;
  }};
  const options=checkoutOptions({web,read,begin(){},request:async()=>{},note(){}});
  await options.addressRegression(data);
  assert.deepEqual(rows,[other,target]);
  assert.equal(selected,target);assert.ok(!managing);
  await assert.rejects(options.addressRegression(data),{code:'IOS_OPTIONAL_ABSENT'});
});

test('cart empty preparation only confirms a matching count and never sends a second delete',async()=>{
  for(const count of [0,1,2]){
    const writes=[];
    const request=async(method,path,body)=>{
      if(path==='/contexts')return ['WEBVIEW_1'];
      if(path==='/context')return;
      if(path.includes('/click')){writes.push(path);return;}
      assert.equal(path,'/execute/sync');
      if(body.script.includes('css,expected')){
        const css=body.args[0];
        if(css.includes('aria-checked') && !writes.some(w=>w.includes('manage-all')))return [];
        return [el(css)];
      }
      if(body.script.includes("return 'empty'"))return count?'ready':'empty';
      if(body.script.includes('delete-dialog h2'))return '确认删除'+count+'个课程?';
      if(body.script.includes('class-block') && body.script.includes('length'))return 1;
      return true;
    };
    const page=createCourseSelection({request,note(){},setStage(){}});
    if(count===2)await assert.rejects(page.clearCartForEmptyEntry(),/删除数量/);
    else await page.clearCartForEmptyEntry();
    assert.equal(writes.filter(w=>w.includes('delete-dialog-actions')).length,count===1?1:0);
    if(!count)assert.deepEqual(writes,[]);
  }
});
test('pending empty setup follows the real empty entry only after cancellation and stops on a transfer prompt',async()=>{
  for(const transfer of [false,true]){
    const clicks=[];
    let tree=old;
    const driver=async(_,path,body)=>{
      if(path==='/source')return tree;
      if(body.value.includes('取消订单'))return [el('cancel')];
      return [el('confirm')];
    };
    const page=createPendingPayment({request:driver,note(){},beginPage(){},openMyTab:async()=>{},find:async name=>name,
      command:async id=>{
        clicks.push(id);
        if(id==='cancel')tree+=node(transfer?'确定要取消转班吗？':'确定要取消订单吗？',220)+node('取消',270,'Button');
        if(id==='confirm')tree=header+node('您还没有待付款订单',200)+node('去选课',260,'Button');
      }});
    if(transfer)await assert.rejects(page.clearOrdersAndOpenCourseList(),/不取消转班/);
    else await page.clearOrdersAndOpenCourseList();
    assert.deepEqual(clicks,transfer?['待付款','cancel']:['待付款','cancel','confirm','去选课']);
  }
});

test('full detail identity binds selected mode, observed grade and the complete list abbreviation',()=>{
  const first={mode:'线下面授',grade:'一年级',name:'秋季S'};
  const detail=scienceIdentity(first,{course:'【线下】一年级秋季S',code:'班一'});
  assert.equal(detail.course,'【线下】一年级秋季S');
  assert.equal(detail.shortName,'秋季S');
  assert.ok(sameScienceCourse('秋季S',detail));
  assert.ok(sameScienceCourse('[面授] 一年级秋季S',detail));
  assert.ok(!sameScienceCourse('春季S',detail));
  assert.ok(!sameScienceCourse('【在线】一年级秋季S',detail));
  for(const course of ['秋季S','【线下】二年级秋季S','【在线】一年级秋季S','【线下】一年级春季S','【线下】一年级秋季A'])
    assert.throws(()=>scienceIdentity(first,{course}),/列表与详情/);
  const full='【在线】三年级秋季S';
  for(const name of ['秋季S',full]){
    assert.equal(scienceIdentity({mode:'在线网课',grade:'三年级',name},{course:full}).shortName,'秋季S');
  }
  assert.throws(()=>scienceIdentity({...first,grade:undefined},detail),/年级/);
  const rows=[{name:'秋季S'},{name:'秋季A'}];
  assert.equal(scienceCandidate(rows,{replace:detail}),rows[1]);
});

const iconNode=(name,x,y=202)=>'<XCUIElementTypeStaticText visible="true" label="'+name+'" x="'+x+'" y="'+y+'" width="65" height="14"/>';
const iconPage=(labels,flat=false)=>node('一年级',40,'Button')+
  (flat?'':'<XCUIElementTypeScrollView visible="true" x="0" y="160" width="390" height="70">')+
  labels.map((name,i)=>iconNode(name,i*77-2)).join('')+
  (flat?'':'</XCUIElementTypeScrollView>')+node('入学诊断',260)+node('附近校区',260)+
  node('秋季课',340,'Button')+node('科学思维',400)+node('美育',410);
test('GSHomeSubjectView labels can overhang; neither services nor lower names are icons',()=>{
  for(const flat of [false,true]){
    const source=iconPage(['科学思维','美育','演说家','新科目','邀请有礼'],flat);
    assert.equal(homeGrade(source),'一年级');
    assert.deepEqual(homeSubjects(source).icons.map(n=>n.name),['科学思维','美育','演说家','新科目']);
  }
  assert.equal(homeSubjects(node('秋季课',340,'Button')+node('科学思维',400)),undefined);
  assert.equal(homeGrade(node('一年级',40,'Button')+node('二年级',50,'Button')),undefined);
});
test('home visits each course icon by its current row, or only the 美育 icon for diagnosis',async()=>{
  for(const single of [false,true]){
    const clicks=[],titles=[];let backs=0;
    const labels=['科学思维','美育','演说家','邀请有礼'];
    const page=createCourseSelection({setStage(){},note(){},request:async(_,path,body)=>{
      if(path==='/source')return iconPage(labels);
      if(path==='/elements'){
        if(body.value.includes('选课'))return [el('home')];
        assert.doesNotMatch(body.value,/CollectionView|更多/);
        assert.match(body.value,/@y="202"/);
        return [el(labels.find(name=>body.value.includes(name)))];
      }
      if(path.endsWith('/click'))clicks.push(path.split('/')[2]);
      if(path==='/contexts')return ['WEBVIEW_1'];
      if(body?.script?.includes('function listReady'))titles.push(body.args[0]);
      return true;
    }});
    if(single)await page.openHomeSubjectList('美育');
    else await page.openAllHomeSubjectLists(async()=>backs++);
    const expected=single?['美育']:labels.slice(0,3);
    assert.deepEqual(clicks,['home',...expected]);
    assert.deepEqual(titles,expected.map(name=>'一年级'+name));
    assert.equal(backs,single?0:3);
  }
});
test('agent navigation requires destination evidence and cannot replay even if the old icon lingers',async()=>{
  let clicked=false,scriptClicks=0,postReads=0;
  const request=async(_,path,body)=>{
    if(path==='/source')return iconPage(['美育']);
    if(path==='/elements')return body.value.includes('选课')?[el('home')]:clicked?[el('stale')]:[];
    if(path.endsWith('/click'))scriptClicks++;
    if(path==='/contexts')return clicked?['WEBVIEW_1']:[];
    if(body?.script?.includes('function listReady')){
      assert.equal(body.args[0],'一年级美育');postReads++;return true;
    }
  };
  request.attempt=async(_,execute,probe,target)=>{
    if(!target?.navigation)return execute();
    assert.equal(target.text,'美育');
    assert.equal(await probe(),undefined);
    clicked=true;
    return probe({destinationOnly:true});
  };
  await createCourseSelection({request,setStage(){}}).openHomeSubjectList('美育');
  assert.equal(scriptClicks,1); // bottom tab only
  assert.equal(postReads,1);
});
test('美育 chooses the marked course, dismisses diagnosis and proves the same class without adding',async()=>{
  const clicks=[];
  let detailReads=0;
  const request=async(_,path,body)=>{
    if(path==='/source')return iconPage(['科学思维','美育','演说家']);
    if(path==='/elements')return [el(body.value.includes('选课')?'home':'美育')];
    if(path.endsWith('/click')){clicks.push(path.split('/')[2]);return;}
    if(path==='/contexts')return ['WEBVIEW_1'];
    if(path==='/context')return;
    const script=body.script;
    if(script.includes("active:el.classList"))return [{name:'在线网课',active:true},{name:'线下面授',active:false}];
    if(script.includes("return 'ready'"))return 'ready';
    if(script.includes('el:strict?'))return [
      {name:'秋季A',text:'普通课',el:el('ordinary')},{name:'秋季S',text:'需要诊断',el:el('marked')}];
    if(script.includes('detailCents')){detailReads++;return {course:'【在线】一年级秋季S',code:'班二'};}
    if(script.includes('诊断后'))return [el('diagnosis')];
    if(script.includes('放弃诊断'))return el('dismiss');
    return true;
  };
  const page=createCourseSelection({request,setStage(){},note(){}});
  await run('science-diagnosis',{courseSelection:page});
  assert.deepEqual(clicks,['home','美育','marked','diagnosis','dismiss']);
  assert.equal(detailReads,2);
});

test('switching mode and returning from full detail rechecks the abbreviated list title',async()=>{
  let mode,reads=0;
  const request=async(_,path,body)=>{
    if(path==='/source')return node('一年级',20,'Button');
    if(path==='/elements')return [el('native')];
    if(path==='/contexts')return ['WEBVIEW_1'];
    if(path.endsWith('/click')){
      if(path.includes('面授') || path.includes('网课'))mode=path.split('/')[2];
      return;
    }
    if(path==='/context' || path.endsWith('/selected'))return true;
    if(body.script.includes('const tabs='))return {element:el(body.args[1])};
    if(body.script.includes('el:strict?')){reads++;return [{name:'秋季S',text:'秋季S',el:el('first')}];}
    if(body.script.includes('detailCents'))return {course:'【线下】一年级秋季S',code:'班一'};
    if(body.script.includes('css,expected'))return [el('back')];
    return true;
  };
  const page=createCourseSelection({request,setStage(){},note(){}});
  await run('science-mode-return',{courseSelection:page});
  assert.equal(mode,'线下面授');assert.equal(reads,2);
});

test('美育 diagnosis opens only the dialog service action and returns from the separate Qiyu WebView',async()=>{
  const {runInNewContext}=await import('node:vm');
  for(const text of ['进入客服','在线客服']){
    const clicks=[];
    let service=false,context,detailReads=0;
    const visible={getClientRects:()=>[{}]};
    const button=name=>({...visible,...el(name),textContent:name});
    const dialog={...visible,innerText:'请联系在线客服进行诊断',querySelectorAll:()=>[button('放弃诊断'),button(text)]};
    const root={...visible,querySelector:css=>{
      if(css==='.app-nav-bar .title')return button('在线客服');
      if(css==='iframe.service-frame')return {...visible,getAttribute:()=>'/mock'};
    },querySelectorAll:()=>[button('service-back')]};
    const request=async(_,path,body)=>{
      if(path==='/source')return iconPage(['美育']);
      if(path==='/elements'){
        if(body.value.includes('客服中心'))return [];
        return [el(body.value.includes('选课')?'home':'美育')];
      }
      if(path==='/contexts')return service?['WEBVIEW_detail','WEBVIEW_service']:['WEBVIEW_detail'];
      if(path==='/context'){context=body.name;return;}
      if(path.endsWith('/click')){
        const id=path.split('/')[2];clicks.push(id);
        if(id===text)service=true;
        if(id==='service-back'){assert.equal(context,'WEBVIEW_service');service=false;}
        return;
      }
      const script=body.script;
      if(script.includes('active:el.classList'))return [{name:'线下面授',active:true}];
      if(script.includes("return 'ready'"))return 'ready';
      if(script.includes('el:strict?'))return [{name:'秋季S',text:'需要诊断',el:el('course')}];
      if(script.includes('detailCents')){detailReads++;return {course:'【线下】一年级秋季S',code:'original'};}
      if(script.includes('诊断后'))return [el('diagnosis')];
      if(script.includes('toService') || script.includes("querySelector('.qiyu-service')")){
        const document={querySelector:()=>context==='WEBVIEW_service'?root:null,querySelectorAll:()=>[dialog]};
        return runInNewContext('(function(){'+script+'})(...args)',{document,args:body.args,getComputedStyle:()=>({visibility:'visible'})});
      }
      if(script.includes('css,expected')){
        assert.match(body.args[0],/qiyu-service.*back-btn/);
        return [el('service-back')];
      }
      return true;
    };
    const page=createCourseSelection({request,setStage(){},note(){}});
    await run('science-diagnosis-service',{courseSelection:page});
    assert.deepEqual(clicks,['home','美育','course','diagnosis',text,'service-back']);
    assert.equal(detailReads,2);
  }
});

test('navigation finds a course with coordinates, uses native map back and rejects the wrong class on return',async()=>{
  for(const scenario of ['pass','wrong-code','absent']){
    const clicks=[];
    let course,returned=false,map=false;
    const request=async(_,path,body)=>{
      if(path==='/source')return node('一年级',32,'Button');
      if(path==='/elements'){
        if(body.value.includes('驾车')){
          assert.match(body.value,/公交/);assert.match(body.value,/步行/);
          return map?[el('routes')]:[];
        }
        return [el(body.value.includes('icon_back')?'map-back':'native')];
      }
      if(path==='/contexts')return ['WEBVIEW_1'];
      if(path==='/context' || path.endsWith('/selected'))return true;
      if(path.endsWith('/click')){
        const id=path.split('/')[2];clicks.push(id);
        if(id==='first' || id==='second')course=id;
        if(id==='导航')map=true;
        if(id==='map-back'){assert.ok(map);map=false;returned=true;}
        return;
      }
      const script=body.script;
      if(script.includes('const tabs='))return {selected:true};
      if(script.includes('el:strict?'))return ['first','second'].map(id=>({name:'秋季S',el:el(id)}));
      if(script.includes('detailCents'))return {course:'【线下】一年级秋季S',code:returned && scenario==='wrong-code'?'other':course};
      if(script.includes('css,expected'))return [el(body.args[1]??'detail-back')];
      if(script.includes("==='导航'"))return course==='second' && scenario!=='absent'?1:0;
      return true;
    };
    const page=createCourseSelection({request,setStage(){},note(){}});
    const result=run('science-navigation',{courseSelection:page});
    if(scenario==='wrong-code')await assert.rejects(result,/未返回原课程详情/);
    else if(scenario==='absent')await assert.rejects(result,{code:'IOS_OPTIONAL_ABSENT'});
    else await result;
    assert.deepEqual(clicks.filter(id=>id!=='native'),['first','detail-back','second',...(scenario==='absent'?['detail-back']:['导航','map-back'])]);
  }
});

test('only 科学思维, 秋季课首卡 and 短期班全部课程 remain as direct home list entries',async()=>{
  const {app,events}=mock();
  const ids=suite.cases.map(c=>c.id);
  assert.deepEqual(ids.filter(id=>id.startsWith('h5-')&&!['h5-home-cart','h5-my-cart','h5-pending'].includes(id)),
    ['h5-home-icons','h5-autumn','h5-short']);
  for(const id of ids.slice(0,3))await run(id,app);
  assert.deepEqual(events,['科学思维','tabs','秋季课','tabs','short','tabs']);
});

test('separate title and semester must belong to the same cart block and order card',()=>{
  const target={course:'【线下】一年级秋季S',shortName:'秋季S',subject:'科学思维'};
  const good={course:'【线下】一年级S',semester:'秋季',subject:'科学思维'};
  const wrong=[{...good,semester:'春季'},{...good,course:'【在线】一年级S'},{...good,subject:'美育'},
    {...good,course:'【线下】二年级S'},{...good,course:'【线下】一年级A'},{...good,semester:''}];
  assert.equal(targetCartRow([...wrong,good],target),good);
  assert.throws(()=>targetCartRow(wrong,target),/不存在或不唯一/);
  assert.throws(()=>targetCartRow([good,good],target),/不存在或不唯一/);
  const quote={courses:[good.course],semesters:[['秋季下 第14～15次课']],subjectTags:['科学思维']};
  checkOrderIdentity(quote,target);
  assert.throws(()=>checkOrderIdentity({...quote,semesters:[['秋季上','寒假下']]},target),/学期/);
  assert.throws(()=>checkOrderIdentity({...quote,courses:[good.course,good.course]},target),/只能包含/);
});

test('mixed cart reaches the real checkout, order and single pay adapters without management or deletion',async()=>{
  for(const title of ['去结算','立即结算']){
    const clicks=[],events=[],marks=[true,false,true];
    const cartName='【线下】一年级S';
    const target={course:'【线下】一年级秋季S',shortName:'秋季S',code:'classA',subject:'科学思维',detailCents:60000};
    const rows=()=>['春季','秋季','秋季'].map((semester,i)=>({
      course:i===2?'【在线】一年级S':cartName,semester,subject:'科学思维',classIndex:i,selected:marks[i],enabled:true,el:el('row'+i)
    }));
    const method='微信支付',bundleId='com.tencent.xin';
    const frames=[bundleId,'com.student.learnwhat'];
    let agreed=false,channel,submitted=false;
    const request=async(_,path,body)=>{
      if(path==='/context')return;
      if(path==='/contexts')return ['WEBVIEW_1'];
      if(path.endsWith('/click')){
        const id=path.split('/')[2];clicks.push(id);
        if(id.startsWith('row'))marks[+id[3]]=!marks[+id[3]];
        else if(id==='checkout')assert.deepEqual(marks,[false,true,false]);
        else if(id===method)channel=method;
        else if(id==='我已阅读并同意')agreed=true;
        else if(id==='pay'){assert.ok(agreed && channel===method && !submitted);submitted=true;}
        else assert.fail('unexpected action: '+id);
        return;
      }
      assert.equal(path,'/execute/sync');
      const {script,args}=body;
      if(script.includes('needPrice,withDetail'))return {rows:rows().map(row=>({...row,selected:+row.selected})),cents:48500};
      if(script.includes('lesson-row__check'))return rows();
      if(script.includes('css,expected')){
        const [css,label]=args;
        if(css.includes('shopping-cart-page__checkout'))return [el('checkout')];
        if(css.includes('order-confirm-page__pay'))return [el('pay')];
        return [el(label)];
      }
      if(script.includes('el=>el.textContent.trim()'))return title;
      if(script.includes('function readCheckoutSurface')){assert.ok(clicks.includes('checkout'));events.push('order');return 'order';}
      if(script.includes('function readCheckout')){
        assert.ok(events.includes('order'));
        return {...state,courses:[cartName],semesters:[['秋季下 第14～15次课']],subjectTags:['科学思维'],
          paymentText:'立即支付 ¥485.00',totalText:'¥485.00',methods:[{name:method}],method:channel,agreed};
      }
      return true;
    };
    const config={request,note(){},setStage(){},mobile:async()=>({bundleId:frames.shift()})};
    const app={note(){},courseSelection:{...createCourseSelection(config),
      openTermSubjectList:async()=>{},selectCourseMode:async()=>{},addScienceCourse:async()=>target,openCartFromDetail:async()=>{}},
      orderConfirmation:createOrderConfirmation(config),pendingPayment:{
        snapshot:async()=>[],verifyNew:async(_,result)=>{
          assert.ok(submitted);assert.deepEqual(result.courses,[target.course]);assert.equal(result.cents,48500);events.push('verified');
        },cancelNewOrder:async()=>events.push('cancelled'),
      }};
    await run('science-offline',app,{method,bundleId,timeoutSeconds:30});
    assert.deepEqual(clicks,['row0','row2','row1','checkout',method,'我已阅读并同意','pay']);
    assert.deepEqual(events,['order','verified','cancelled']);
  }
});

test('an absent coupon entry still finishes payment; any extra selected course blocks checkout',async()=>{
  const {app,events}=mock();
  app.orderConfirmation.readState=async()=>state;
  await run('science-coupon',app);
  assert.ok(!events.includes('coupon'));assert.ok(events.includes('submit'));
  events.length=0;
  app.courseSelection.readCartEvidence=async()=>({rows:[{course:'科学甲',selected:1},{course:'原有班级',selected:1}]});
  await assert.rejects(run('science-offline',app),/存在其他勾选班级/);
  assert.ok(!events.some(e=>['submit','clear','checkout'].includes(e)));
});
