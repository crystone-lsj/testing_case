import assert from 'node:assert/strict';
import {parentPaymentSpecialTest as account} from './test-accounts.mjs';
import {loadScienceFixture} from '../requirements/parent-payment/checkout-fixture.mjs';
import {assertReceipt} from '../pages/order-confirmation.mjs';
import {safeCourse} from '../pages/order-evidence.mjs';
import {targetCartRow,scienceRowMatches,checkOrderIdentity,sameScienceCourse} from '../pages/science-course.mjs';

const offline='线下面授',online='在线网课';
const entry=(id,title,run)=>({id,title,account,dataMode:'none',run});
const listEntry=(id,title,open)=>entry(id,title+' → H5 课程列表并返回',async app=>{
  await open(app.courseSelection,app);
  await app.navigation.backToTabs();
});
async function emptyCart(app,home=false){
  if(home)await app.courseSelection.openCartFromHome();
  else await app.openCartFromMy();
  await app.courseSelection.clearCartForEmptyEntry();
}
async function science(app,mode){
  await app.courseSelection.openTermSubjectList('秋季课','科学思维');
  await app.courseSelection.selectCourseMode(mode);
}
async function add(app,options={}){
  const page=app.courseSelection;
  const detail=await page.addScienceCourse(options);
  await page.openCartFromDetail();
  const cart=await page.readCartEvidence();
  const target=targetCartRow(cart.rows,detail);
  if(options.replace)assert.ok(!cart.rows.some(row=>scienceRowMatches(row,options.replace)),'更换后仍存在原班级');
  app.note('已核对选课单：'+safeCourse(detail.course));
  return {...detail,cartName:target.course};
}
async function checkout(app,mode){
  const page=app.courseSelection;
  await science(app,mode);
  const detail=await add(app);
  const courses=await app.orderConfirmation.manageAndSelect(detail.cartName,detail);
  const cart=await page.readCartEvidence({quote:true});
  const target=targetCartRow(cart.rows,detail);
  assert.equal(target.selected,1,'目标班级必须勾选一个课段');
  assert.ok(cart.rows.every(row=>row===target || !row.selected),'存在其他勾选班级，停止结算');
  assert.deepEqual([target.course],courses,'结算前选课单课程变化');
  app.note('课程：'+safeCourse(detail.course)+'，详情 '+detail.detailCents+' 分，选课单左下角 '+cart.cents+' 分');
  await page.checkoutCart({expectedCourse:courses[0],singleGroup:true,detail});
  return {courses,detail};
}
const orderCase=(id,mode,{address=false,coupon=false}={})=>({
  id,account,dataMode:'required',title:'[需渠道] 秋季课 · 科学思维 · '+mode+'首课'+
    (address?' · 新增、设默认、切换并删除原地址':coupon?' · 核对优惠券并返回':'')+' → 结算、确认订单、立即支付、不付款返回、核对并取消新增订单',
  prepare:()=>loadScienceFixture(id,address),
  async run(app,fixture){
    const previous=await app.pendingPayment.snapshot();
    const {courses:cartCourses,detail}=await checkout(app,mode);
    const order=app.orderConfirmation;
    const receipt=await order.withOrder(cartCourses,async(courses=cartCourses)=>{
      if(address)await order.addressRegression(fixture.address);
      if(coupon){
        const before=await order.readState();
        if(before.couponButton && !before.couponDisabled)await order.checkCouponEntry(courses);
        else app.note('本单无可用优惠券入口，未覆盖选券，继续支付流程');
      }
      const state=await order.readState();
      checkOrderIdentity(state,detail);
      if(mode===online){
        assert.ok(state.hasAddress,'在线课缺少地址入口，未下单');
        if(!state.addressText || !state.contact)throw Object.assign(Error('在线课需预置有效收货地址，未下单'),{code:'IOS_OPTIONAL_ABSENT'});
      }
      const expected=assertReceipt(state,courses,fixture.payableCents);
      app.note('确认订单：'+expected.courses.map(safeCourse).join('、')+'，应付 '+expected.cents+' 分');
      return order.launchUnpaid({...fixture,payableCents:expected.cents},courses,detail);
    },detail);
    // The confirmation page can show the list alias. Verify and cancel by
    // the full identity from the same detail visit, never by a suffix.
    const pending={...receipt,courses:[detail.course]};
    await app.pendingPayment.verifyNew(previous,pending);
    await app.pendingPayment.cancelNewOrder(previous,pending);
  },
});

export default {
  id:'parent-payment-checkout-branches',title:'家长缴费回归（H5 入口、下单与交互）',
  continueOnFailure:true,restartBetweenCases:true,preserveCaseOrder:true,hybrid:true,preferFirstStudent:true,
  cases:[
    listEntry('h5-home-icons','首页金刚位 · 科学思维',page=>page.openHomeSubjectList('科学思维')),
    listEntry('h5-autumn','秋季课首卡',page=>page.openTermList('秋季课')),
    listEntry('h5-short','短期班 · 全部课程',page=>page.openShortCourseList()),
    listEntry('h5-home-cart','首页购物车空态',async(page,app)=>{
      await emptyCart(app,true);
      await page.openListFromEmptyCart();
    }),
    listEntry('h5-pending','待付款空态（逐笔取消已有购课订单）',async(page,app)=>{
      await app.pendingPayment.clearOrdersAndOpenCourseList();
      await page.waitForList();
    }),
    entry('science-mode-return','线上线下切换，首课详情返回保留模式及首课',async app=>{
      await science(app,online);
      await app.courseSelection.selectCourseMode(offline);
      await app.courseSelection.checkDetailReturn(offline);
    }),
    entry('science-service','客服页进入并返回原课程详情',async app=>{
      await science(app,offline);
      await app.courseSelection.checkService();
    }),
    entry('science-diagnosis','美育金刚位 → 诊断提示 → 放弃诊断并保留原详情',async app=>{
      await app.courseSelection.openHomeSubjectList('美育');
      await app.courseSelection.checkDiagnosis();
    }),
    entry('science-diagnosis-service','美育金刚位 → 诊断弹窗进入客服 → 返回原课程详情',async app=>{
      await app.courseSelection.openHomeSubjectList('美育');
      await app.courseSelection.checkDiagnosis({service:true});
    }),
    entry('science-navigation','线下课程详情 → 导航页 → 返回原课程详情',async app=>{
      await science(app,offline);
      await app.courseSelection.checkNavigation();
    }),
    entry('science-cart-detail','选课单详情 → 原班级 → 返回并保留课程',async app=>{
      await science(app,offline);
      const detail=await add(app);
      await app.courseSelection.checkCartDetail(detail);
    }),
    entry('science-replace','同卡同类型课程：记录原班、更换并核对新旧班级',async app=>{
      await science(app,offline);
      const first=await add(app);
      await app.navigation.backToTabs();
      await science(app,offline);
      const second=await add(app,{replace:first});
      assert.ok(!sameScienceCourse(second.course,first),'更换后仍是原课程');
    }),
    listEntry('h5-my-cart','我的选课单空态',async(page,app)=>{
      await emptyCart(app);
      await page.openListFromEmptyCart();
    }),
    orderCase('science-offline',offline),orderCase('science-online',online),
    orderCase('science-coupon',offline,{coupon:true}),
    orderCase('science-address',online,{address:true}),
  ],
};
