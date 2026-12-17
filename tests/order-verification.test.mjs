import test from 'node:test';
import assert from 'node:assert/strict';
import {orderCheck,orderViewport} from '../verification/parent-payment.mjs';
import {courseComparison} from '../pages/order-evidence.mjs';
const receipt={courses:['【线下】一年级寒假S'],subjectTags:['科学思维'],cents:210000};
const target={labels:['【线下】一年级寒假S–科学思维'],cents:210000};
const list=(...rows)=>({complete:true,rows});
test('same-price duplicates require increased multiplicity, only a positive subset can prove an increase',()=>{
  const a=list(target),b=list(target,target);
  assert.equal(orderCheck(a,b,receipt).status,'PASS');
  const first=orderCheck(a,a,receipt);
  assert.equal(first.status,'UNKNOWN');
  assert.equal(orderCheck(a,a,receipt,first).status,'FAIL');
  assert.equal(orderCheck({...a,complete:false},b,receipt).status,'UNKNOWN');
  assert.equal(orderCheck(a,{...b,complete:false,reason:'end-unconfirmed'},receipt).status,'PASS');
  assert.equal(orderCheck(a,{...a,complete:false,reason:'end-unconfirmed'},receipt).status,'UNKNOWN');
});
test('term, grade, badge, level, subject and amount mismatches cannot pass',()=>{
  for(const name of ['【面授】一年级寒假S','【线下】二年级寒假S','【线下】一年级暑假S','【线下】一年级寒假S+','【线下】一年级寒假S-美育']){
    assert.equal(courseComparison(receipt.courses[0],name,'科学思维'),'different');
  }
  for(const wrong of [{...target,cents:210001},{...target,labels:['【线下】一年级寒假S+']}]){
    const first=orderCheck(list(),list(wrong),receipt);
    assert.equal(orderCheck(list(),list(wrong),receipt,first).status,'FAIL');
  }
});
test('a transaction key binds only to its own card, never overrides a price mismatch or a historical identity',()=>{
  const labels=['我的订单','待付款','订单号：abcd123456',...target.labels,'共1个课程 应付款：¥2,100.00','立即支付'];
  const tree=labels.map((label,i)=>`<XCUIElementTypeStaticText visible="true" label="${label}" y="${50*i}" x="0" height="20"/>`).join('');
  const view=orderViewport({tree,height:800},id=>id==='abcd123456'?'masked':undefined);
  assert.doesNotMatch(JSON.stringify(view),/abcd123456/);
  const item=view.marks.at(-1).item;
  const before={complete:false,rows:[]},created={key:'masked',listed:true};
  const check=(row,base=before)=>orderCheck(base,list(row),receipt,undefined,created);
  assert.equal(check(item).reason,'network-and-ui');
  assert.equal(check({...item,cents:1}).status,'FAIL');
  assert.equal(check({...item,identity:'another'}).status,'UNKNOWN');
  assert.equal(check(item,list(item)).status,'UNKNOWN');
});

test('one summary may group multiple titles, split currency and duplicate controls without counting extra orders',async()=>{
  const {visualOrders}=await import('../pages/order-evidence.mjs');
  const lines=['立即支付','【在线】阅读','【在线】写作','共2个课程 应付款：','¥1,500.00','立即支付','立即支付','【在线】美育','应付款：¥88','立即支付'].map((label,y)=>({label,y,confidence:1}));
  assert.deepEqual(visualOrders(lines),[{labels:['【在线】阅读','【在线】写作'],cents:150000},{labels:['【在线】美育'],cents:8800}]);
  assert.deepEqual(visualOrders(lines.slice(0,4)),[]);
});
test('a later button never supplies payment evidence to an earlier total; preserve disabled buttons',async()=>{
  const {visualOrders}=await import('../pages/order-evidence.mjs');
  const lines=['【在线】阅读','应付款：¥88','【在线】阅读','应付款：¥88','立即支付','立即支付'].map((label,y)=>({label,y,confidence:1}));
  const rows=visualOrders(lines);assert.equal(rows.length,2);assert.equal(rows[0].payable,false);
  assert.notEqual(rows[1].payable,false);
  const before=list(rows[0]),after=list(rows[1]);
  assert.notEqual(orderCheck(before,after,{courses:['【在线】阅读'],cents:8800}).status,'PASS');
  Object.assign(lines[4],{button:true,enabled:false});assert.equal(visualOrders(lines)[1].payable,false);
});
