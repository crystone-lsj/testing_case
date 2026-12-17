import assert from 'node:assert/strict';
import { elementKey } from './payment-web.mjs';

// Keep addresses and phone numbers local. Return only the fields needed for comparison.
export function checkoutOptions({web,request,read,openOrder,begin,note}) {
  const {wait,tap,evaluate}=web;
  const addressEntry='.order-confirm-page__address-card,.order-confirm-page__add-address';
  const list=()=>evaluate(()=>[...document.querySelectorAll('main.address-page article.address-card')].map(card=>({
    element:card.querySelector('.address-card_desc'),detail:card.querySelector('.address-card_desc')?.textContent.trim(),
    region:card.querySelector('.address-card__region')?.textContent.replace(/\s/g,''),
    name:card.querySelector('.address-card__contact-row span')?.textContent.trim(),
    phone:card.querySelector('.address-card__contact-row span:nth-child(2)')?.textContent.trim(),
    selected:card.classList.contains('address-card--selected'),
  })));
  async function openAddresses() {
    begin('收货地址','地址卡片或空列表');
    await tap(addressEntry);
    await wait(()=>evaluate(()=>!!document.querySelector('main.address-page .address-card') ||
      document.querySelector('.address-page__state')?.innerText.includes('暂无地址')),'未读到地址列表或空状态');
    return list();
  }
  async function choose(card) {
    await web.click(card.element);
    await wait(async()=>{
      const s=await read();return s.loaded && s.addressText.endsWith(card.detail) && s.contact.includes(card.name);
    },'确认订单未正确回填所选地址');
  }
  async function createAddress(data) {
    begin('新增地址','选择地区并保存测试收货信息',{pageId:'address-form',intent:'write'});
    await tap('.address-page__add');
    await web.unique('.address-form-page__save:disabled');
    await tap('.address-form__region');
    for (const label of data.region) {
      const option=await wait(()=>evaluate(name=>{
        const choices=[...document.querySelectorAll('.van-cascader__options .van-cascader__option')].filter(el=>{
          const rect=el.getBoundingClientRect();
          return rect.width && rect.x>=0 && rect.x<innerWidth && !el.closest('[aria-hidden="true"]') && !el.classList.contains('van-cascader__option--selected');
        });
        const match=choices.filter(el=>el.innerText.trim()===name || (name==='北京市' && /^(北京|市辖区)$/.test(el.innerText.trim())));
        return match.length===1 && match[0];
      },label),'地区选择器没有匹配的省市区');
      await web.click(option);
    }
    await wait(()=>evaluate(()=>/北京.*海淀区/.test(document.querySelector('.address-form__region')?.textContent)),'地址地区没有回填北京海淀区');
    for(const [css,value] of [['.address-form__field--contacts input',data.name],['.address-form__field--phone input',data.phone],['.address-form__field--address textarea',data.detail]]) {
      const input=await web.unique(css);
      await request('POST',`/element/${input[elementKey]}/value`,{text:value});
    }
    const save=()=>tap('.address-form-page__save:not(:disabled)');
    if(request.once)await request.once('save-address',save,{verify:true});
    else await save();
    await wait(async()=>{
      const s=await read();
      return s.loaded && s.addressText.includes('海淀区') && s.addressText.endsWith(data.detail) && s.contact.includes(data.name) && s.contact.endsWith(data.phone.slice(-4));
    },'新增地址未回填到确认订单');
    request.resolveWrite?.('save-address','confirmed');
    note('新增地址并核对回填成功');
  }
  async function addresses(data) {
    const original=await read();
    if(!original.hasAddress)return note('本单未展示地址入口，跳过地址分支');
    assert.ok(data?.name && /^1\d{10}$/.test(data.phone) && data.detail && data.region?.length===3,'请填写本地测试收货信息');
    const rows=await openAddresses();
    const matching=rows.filter(r=>r.name===data.name && r.detail===data.detail && /北京.*海淀区/.test(r.region) &&
      (r.phone===data.phone || (r.phone?.includes('*') && r.phone.endsWith(data.phone.slice(-4)))));
    assert.ok(matching.length<=1,'存在重复测试地址，请核对测试数据');
    if (!matching.length) await createAddress(data);
    else {
      await choose(matching[0]);
      note('复用已有测试地址，未重复新增');
    }
    if (rows.length+(matching.length?0:1)>1) {
      const other=(await openAddresses()).find(r=>!r.selected && r.detail && (r.detail!==data.detail || r.name!==data.name));
      assert.ok(other,'未定位到另一可区分的收货地址');
      await choose(other);
      note('已切换已有地址并核对回填');
    } else note('本单仅一个地址，未执行切换');
  }
  async function benefits() {
    begin('确认订单优惠方案','切换可用方案并核对选中状态');
    const plans=()=>evaluate(()=>[...document.querySelectorAll('.order-benefit-plan[role="radio"]')].map(plan=>({
      el:plan.querySelector('.order-benefit-plan__header'),selected:plan.getAttribute('aria-checked')==='true',
      disabled:plan.getAttribute('aria-disabled')==='true',coupon:!!plan.querySelector('.order-benefit-plan__coupon'),
    })));
    const initial=await plans();
    if(initial.length<2 || initial.every(p=>p.disabled))return note('本单无可切换的优惠方案');
    const other=initial.findIndex(p=>!p.selected && !p.disabled);
    assert.ok(other>=0,'没有可切换的优惠方案');
    const select=async i=>{
      const before=await plans();
      if(!before[i].selected)await web.click(before[i].el);
      await wait(async()=>{
        const current=await plans();return current[i]?.selected && !current[i].disabled && current.filter(p=>p.selected).length===1;
      },'切换优惠方案后未更新选中状态');
    };
    await select(other);note('已切换优惠方案');
    const couponPlan=initial.findIndex(p=>p.coupon);
    if(couponPlan>=0 && couponPlan!==other)await select(couponPlan);
  }
  const nativeQuery=value=>request('POST','/elements',{using:'xpath',value});
  const couponCells='//XCUIElementTypeCell[@visible="true" and not(ancestor::XCUIElementTypeWebView)]';
  const controls=`${couponCells}//XCUIElementTypeButton[@visible="true" and @enabled="true" and (contains(@name,"icon_checkbox_") or contains(@label,"icon_checkbox_"))]`;
  async function couponButtons() {
    const items=[];
    for(const el of await nativeQuery(controls)) {
      const path=`/element/${el[elementKey]}`;
      const name=await request('GET',`${path}/attribute/name`);
      const selected=await request('GET',`${path}/selected`);
      items.push({el,selected:selected===true || /checkbox_already/.test(name)});
    }
    return items;
  }
  async function coupons() {
    const state=await read();
    if(!state.coupon || /暂无可用|无可用|不可用|没有可用/.test(state.coupon))return note('本单未提供可用优惠券');
    begin('我的优惠券','选择并切换可用优惠券');
    await web.click(state.couponButton);
    await web.native();
    const initial=await wait(async()=>{const buttons=await couponButtons();return buttons.length && buttons;},'未找到原生可用优惠券');
    const select=async index=>{
      const change=async i=>{
        const current=await couponButtons();
        assert.equal(current.length,initial.length,'优惠券列表发生变化');
        const expected=!current[i].selected;
        await web.click(current[i].el);
        await wait(async()=>{const rows=await couponButtons();return rows.length===initial.length && rows[i].selected===expected;},'优惠券状态未变化');
      };
      if(!(await couponButtons())[index].selected)await change(index);
      for(let i=0;i<initial.length;i++)if(i!==index && (await couponButtons())[i].selected)await change(i);
      const result=await couponButtons();
      assert.ok(result[index].selected && result.filter(b=>b.selected).length===1,'未确认唯一选中优惠券');
    };
    await select(0);
    if(initial.length>1)await select(1);
    const apply=await nativeQuery('//XCUIElementTypeButton[@visible="true" and @enabled="true" and (@label="使用" or @name="使用") and not(ancestor::XCUIElementTypeWebView)]');
    assert.equal(apply.length,1,'无法唯一定位优惠券使用按钮');await web.click(apply[0]);
    await openOrder();
    await wait(async()=>/[¥￥]\s*[\d,.]*[1-9]/.test((await read()).coupon),'确认订单未回填优惠券抵扣');
    note(initial.length>1?'已选择并切换优惠券，核对回填':'只有一张可用券，已选中并核对回填');
  }
  return async function exerciseOptions(address) {
    await addresses(address);
    await benefits();
    await coupons();
  };
}
