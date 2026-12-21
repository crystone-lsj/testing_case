import test from 'node:test';
import assert from 'node:assert/strict';
import {readdir,readFile} from 'node:fs/promises';
import {createInAppNavigation} from '../pages/in-app-navigation.mjs';
import {createPendingPayment} from '../pages/pending-payment.mjs';

const key='element-6066-11e4-a52e-4f735466cecf';
const node=(role,label='')=>`<XCUIElementType${role} visible="true" enabled="true" label="${label}"/>`;
const tabs=node('TabBar')+node('Button','选课')+node('Button','我的')+node('StaticText','我的订单');
const pending=node('StaticText','我的订单')+node('StaticText','待付款')+node('Button','icon_back');
const empty=pending+node('StaticText','您还没有待付款订单')+node('Button','去选课');
const added=pending+node('StaticText','【线下】寒假数学')+node('StaticText','共1个课程 应付款：¥88.00')+node('Button','立即支付');

function simulate(stack,{external=false,stuck=false}={}) {
  const actions=[];
  let currentContext='NATIVE_APP',clock=0;
  const request=async(method,path,body)=>{
    if(path==='/source'){
      assert.equal(currentContext,'NATIVE_APP');
      return stack[0].startsWith('<')?stack[0]:node('WebView');
    }
    if(path==='/contexts')return ['NATIVE_APP','WEBVIEW_1'];
    if(path==='/context'){currentContext=body.name;return;}
    if(path==='/execute/sync'){
      assert.equal(currentContext,'WEBVIEW_1');
      assert.match(body.script,/\.app-nav-bar .*\.back-btn/);
      return {title:stack[0],button:{[key]:`back:${stack[0]}`}};
    }
    assert.fail(`unexpected ${method} ${path}`);
  };
  const deps={request,now:()=>clock+=10000,beginPage(){},note(){},
    mobile:async name=>{
      assert.equal(name,'activeAppInfo');
      return {bundleId:external?'com.tencent.xin':'com.student.learnwhat'};
    },
    openMyTab:async()=>assert.equal(stack[0],tabs),find:async label=>label,
    command:async (id,action)=>{
      assert.equal(action,'click');actions.push(id);
      if(id==='待付款')stack.unshift(empty);
      else {
        assert.equal(id,currentContext==='NATIVE_APP'?'icon_back':`back:${stack[0]}`);
        if(!stuck)stack.shift();
      }
    }};
  return {deps,actions,navigation:createInAppNavigation(deps),context:()=>currentContext};
}

test('snapshot leaves only the pending page and preserves the original app session',async()=>{
  const stack=[tabs], f=simulate(stack);
  assert.deepEqual(await createPendingPayment(f.deps).snapshot(),[]);
  assert.deepEqual(f.actions,['待付款','icon_back']);
  assert.deepEqual(stack,[tabs]);
});

test('unwind H5 order, cart, detail and course list then the native page; stop at tabs',async()=>{
  const stack=['确认订单','选课单','班级详情','课程列表',empty,tabs],f=simulate(stack);
  await f.navigation.backToTabs();
  await f.navigation.backToTabs();
  assert.deepEqual(f.actions,['back:确认订单','back:选课单','back:班级详情','back:课程列表','icon_back']);
  assert.equal(f.context(),'NATIVE_APP');
  assert.deepEqual(stack,[tabs]);
});

test('external app, duplicate buttons, blocked page or unchanged page never trigger fallback actions',async()=>{
  for(const [screen,options,expected] of [
    [pending,{external:true},[]], [pending+node('Button','返回'),{},[]],
    [pending+node('Alert'),{},[]], [pending,{stuck:true},['icon_back']],
  ]){
    const f=simulate([screen,tabs],options);
    await assert.rejects(f.navigation.backToTabs(),{code:'RESTORE_FAILED'});
    assert.deepEqual(f.actions,expected);
  }
});

test('two WebViews with visible back buttons must not trigger a guessed tap',async()=>{
  const f=simulate(['确认订单',tabs]);
  const original=f.deps.request;
  f.deps.request=(method,path,body)=>path==='/contexts'?['WEBVIEW_1','WEBVIEW_2']:original(method,path,body);
  await assert.rejects(createInAppNavigation(f.deps).backToTabs(),{code:'RESTORE_FAILED'});
  assert.deepEqual(f.actions,[]);
  assert.equal(f.context(),'NATIVE_APP');
});

test('same title and WebView after a back action do not cause a second blind click',async()=>{
  const f=simulate(['课程列表','课程列表',tabs]);
  await assert.rejects(f.navigation.backToTabs(),{code:'RESTORE_FAILED'});
  assert.deepEqual(f.actions,['back:课程列表']);
});

test('after manual channel return, refresh an initially stale pending list once without replaying checkout',async()=>{
  const stack=['确认订单','选课单',tabs];
  const {deps,actions}=simulate(stack);
  const click=deps.command;
  deps.command=async(...args)=>{
    await click(...args);
    if(args[0]==='待付款' && actions.filter(a=>a==='待付款').length===2)stack[0]=added;
  };
  deps.request.scanList=assert.fail;
  deps.request.verificationSession=({strategies,verify})=>({run:async id=>verify(await strategies[id]())});
  await createPendingPayment(deps).verifyNew([],{courses:['【线下】寒假数学'],cents:8800});
  assert.deepEqual(actions,['back:确认订单','back:选课单','待付款','icon_back','待付款']);
});

test('all business scripts leave process lifecycle to the runner',async()=>{
  const root=new URL('../',import.meta.url);
  const paths=['app.mjs','suites.mjs'];
  for(const dir of ['cases','pages','verification','requirements']){
    for(const path of await readdir(new URL(`${dir}/`,root),{recursive:true})){
      if(/\.(?:mjs|js|cjs|ts)$/.test(path) && !/\.local\./.test(path))paths.push(`${dir}/${path}`);
    }
  }
  for(const path of paths){
    const source=await readFile(new URL(path,root),'utf8');
    assert.doesNotMatch(source,/\b(?:terminateApp|launchApp|activateApp|backgroundApp|relaunchApp|resetApp|closeApp)\b|\/appium\/app\/(?:launch|close|reset|background)\b|\/appium\/device\/(?:terminate_app|activate_app)\b/,
      `${path} 使用了进程生命周期命令。请改为页面导航；若该用例专测冷启动，请先单独审查并记录例外。`);
  }
});
