import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const channels={
  alipay:{method:'支付宝支付',bundleId:'com.alipay.iphoneclient'},
  wechat:{method:'微信支付',bundleId:'com.tencent.xin'},
};
export async function loadUnpaidFixture(id,channel) {
  const path=new URL('./checkout-fixture.local.json',import.meta.url);
  const config=JSON.parse(await readFile(path,'utf8').catch(()=>{throw Error('请按示例配置本地缴费测试数据。');}));
  return paymentFixture(config,id,channel);
}

function paymentFixture(config,id,channel){
  const enabled=Object.entries(channels).flatMap(([key,identity])=>{
    const settings=config.payment?.[key];
    if(settings?.enabled!==true)return [];
    const timeoutSeconds=settings.timeoutSeconds??180;
    assert.ok(Number.isInteger(timeoutSeconds) && timeoutSeconds>=30 && timeoutSeconds<=300,'人工返回等待时间应为 30～300 秒。');
    return [{...identity,timeoutSeconds}];
  });
  assert.ok(channels[channel] && enabled.length,'请先在本地测试配置启用至少一个渠道的未付款跳转验证。');
  const {course,payableCents}=config.entries?.[id]??{};
  assert.ok(course===undefined || typeof course==='string' && course.trim().length,'目标班级不能为空。');
  assert.ok(payableCents===undefined || Number.isSafeInteger(payableCents)&&payableCents>0,'期望金额应为正整数分。');
  return {...(enabled.find(c=>c.method===channels[channel].method)??enabled[0]),enabled,course,payableCents,
    address:config.testAddress};
}

export async function loadScienceFixture(id,address=false,read=readFile) {
  const path=new URL('./checkout-fixture.local.json',import.meta.url);
  const raw=await read(path,'utf8').catch(()=>{throw Error('请按 checkout-fixture.example.json 配置 payment 渠道');});
  let config;
  try {config=JSON.parse(raw);}catch {throw Error('请检查 checkout-fixture.local.json 的 JSON 格式');}
  const result=paymentFixture(config,id,id==='science-online'?'alipay':'wechat');
  assert.ok(!result.course,'固定首课用例不允许指定其他班级，请移除 entries.'+id+'.course');
  const data=address?config.scienceAddress:undefined;
  if(address)assert.ok(typeof data?.name==='string' && data.name.trim() && typeof data.phone==='string' && /^1\d{10}$/.test(data.phone) &&
    typeof data.detail==='string' && data.detail.trim() && Array.isArray(data.region) &&
    data.region.join('/')==='北京市/北京市/海淀区','请配置 scienceAddress 的姓名、手机号、北京海淀区及详细地址');
  return {...result,address:data};
}
