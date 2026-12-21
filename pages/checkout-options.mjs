import assert from 'node:assert/strict';
import { elementKey } from './payment-web.mjs';

// Keep addresses and phone numbers local. Return only the fields needed for comparison.
export function checkoutOptions({web,request,read,openOrder,begin,note}) {
  const {wait,tap,evaluate}=web;
  const addressEntry='.order-confirm-page__address-card,.order-confirm-page__add-address';
  const list=()=>evaluate(()=>[...document.querySelectorAll('main.address-page article.address-card')].map(card=>({
    element:card.querySelector('.address-card_desc'),marked:card.classList.contains('address-card--manage-selected'),detail:card.querySelector('.address-card_desc')?.textContent.trim(),
    region:card.querySelector('.address-card__region')?.textContent.replace(/\s/g,''),
    name:card.querySelector('.address-card__contact-row span')?.textContent.trim(),
    phone:card.querySelector('.address-card__contact-row span:nth-child(2)')?.textContent.trim(),
    selected:card.classList.contains('address-card--selected'),
    isDefault:!!card.querySelector('.address-card__tag--default'),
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
      const s=await read();
      const address=String(s.addressText).replace(/\s/g,'');
      const contact=String(s.contact).replace(/\s/g,'');
      return s.loaded && card.detail && address.endsWith(card.detail.replace(/\s/g,'')) &&
        Boolean(card.region) && address.startsWith(card.region) && Boolean(card.name) &&
        contact.replace(/\d{3}[\d*]+\d{4}$/,'')===card.name.replace(/\s/g,'') && checkPhone(contact,card.phone);
    },'确认订单未正确回填所选地址');
  }
  const checkPhone=(value,phone)=>{
    const visible=phone?.replace(/\s/g,'');
    return /^\d{11}$/.test(visible)?value.endsWith(visible) || /\*/.test(value) && value.endsWith(visible.slice(-4)):
      /^\d{3}\*+\d{4}$/.test(visible) && (value.endsWith(visible) || new RegExp(`${visible.slice(0,3)}\\d{4}${visible.slice(-4)}$`).test(value));
  };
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
    if(data.makeDefault){
      const checked=await evaluate(()=>document.querySelector('.address-form__default input')?.checked===true);
      if(!checked)await tap('.address-form__default','默认地址');
      await wait(()=>evaluate(()=>document.querySelector('.address-form__default input')?.checked===true),'默认地址未勾选');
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
  const validAddress=data=>data?.name && /^1\d{10}$/.test(data.phone) && data.detail && data.region?.length===3;
  const isTarget=(r,data)=>r.name===data.name && r.detail===data.detail && /北京.*海淀区/.test(r.region) &&
    (r.phone===data.phone || (r.phone?.includes('*') && checkPhone(data.phone,r.phone)));
  async function addresses(data) {
    if(!(await read()).hasAddress)return note('本单未展示地址入口，跳过地址分支');
    if(!validAddress(data))return note('未配置测试地址，跳过地址分支');
    const rows=await openAddresses();
    const matches=rows.filter(r=>isTarget(r,data));
    assert.ok(matches.length<=1,'存在重复测试地址，请核对测试数据');
    if(!matches.length)await createAddress(data);
    else await choose(matches[0]);
    if(rows.length>matches.length){
      const other=(await openAddresses()).find(r=>!r.selected && r.detail && !isTarget(r,data));
      assert.ok(other,'未定位到另一可区分的收货地址');
      await choose(other);
      const primary=(await openAddresses()).filter(r=>isTarget(r,data));
      assert.equal(primary.length,1,'未能唯一定位测试地址');
      await choose(primary[0]);
      note('切换地址并恢复测试地址成功');
    }
  }
  async function addressRegression(data){
    const state=await read();
    assert.ok(state.hasAddress,'指定在线课缺少地址入口');
    const absent=message=>Object.assign(Error(message),{code:'IOS_OPTIONAL_ABSENT'});
    if(!state.addressText)throw absent('请预置一个允许删除的原收货地址');
    const rows=await openAddresses();
    if(rows.some(r=>isTarget(r,data)))throw absent('指定新地址已存在，未重复新增或删除；请复原专项数据');
    const originals=rows.filter(r=>r.selected);
    assert.equal(originals.length,1,'无法唯一识别原选中地址');
    const old=originals[0];
    const compact=s=>String(s??'').replace(/\s/g,'');
    const same=r=>['name','phone','region','detail'].every(k=>r[k] && r[k]===old[k]);
    assert.ok(rows.filter(same).length===1 && compact(state.addressText)===compact(old.region+old.detail) &&
      compact(state.contact).replace(/\d{3}[\d*]+\d{4}$/,'')===compact(old.name) &&
      checkPhone(compact(state.contact),old.phone),'原地址与确认订单不一致或不唯一，未操作');
    const one=(items,predicate)=>{
      const matches=items.filter(predicate);
      assert.equal(matches.length,1,'无法唯一绑定收货地址');
      return matches[0];
    };
    const target=items=>{
      const row=one(items,r=>isTarget(r,data));
      assert.ok(row.isDefault && items.filter(r=>r.isDefault).length===1,'新地址未成为唯一默认地址');
      return row;
    };
    await createAddress({...data,makeDefault:true});
    // 保存直接回订单。显式切回原地址再选新地址，不把自动回填写成切换成功。
    const fresh=await openAddresses();
    target(fresh);
    await choose(one(fresh,same));
    await choose(target(await openAddresses()));
    const current=await openAddresses();
    assert.ok(target(current).selected,'新增地址未保持选中');
    assert.ok(!one(current,same).selected,'禁止删除仍被选中的地址');
    begin('删除原收货地址','只删除进入本用例时订单选中的旧地址',{pageId:'address-delete',intent:'write'});
    await tap('.address-page__actions button','管理');
    await web.unique('.address-page__delete');
    await web.click(one(await list(),same).element);
    await wait(async()=>{const marked=(await list()).filter(r=>r.marked);return marked.length===1 && same(marked[0]);},'未选中原地址');
    await tap('.address-page__delete:not(:disabled)','删除');
    await web.unique('.address-delete-dialog .van-dialog__message','确认删除已选择的地址吗?');
    const remove=()=>tap('.address-delete-dialog .van-dialog__confirm','删除');
    if(request.once)await request.once('delete-original-address',remove,{verify:true});else await remove();
    await wait(async()=>{
      const after=await list();
      return after.length===current.length-1 && !after.some(same) && target(after);
    },'删除后仍有原地址或新默认地址丢失',18000,{waitForTransition:true});
    request.resolveWrite?.('delete-original-address','confirmed');
    await tap('.address-page__actions button','退出管理');
    await web.unique('.address-page__add');
    await choose(target(await list()));
    const persisted=await openAddresses();
    assert.ok(!persisted.some(same),'重新打开后原地址仍存在');
    await choose(target(persisted));
    note('新增、设默认、切换、删除原地址及最终回填已核对');
  }
  async function benefits() {
    begin('确认订单优惠方案','切换可用方案并核对选中状态');
    const plans=()=>evaluate(()=>[...document.querySelectorAll('.order-benefit-plan[role="radio"]')].map(plan=>({
      el:plan.querySelector('.order-benefit-plan__header'),selected:plan.getAttribute('aria-checked')==='true',
      disabled:plan.getAttribute('aria-disabled')==='true',coupon:!!plan.querySelector('.order-benefit-plan__coupon'),
    })));
    const initial=await plans();
    if(initial.filter(p=>!p.disabled).length<2)return note('本单无可切换的优惠方案');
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
    const couponPlan=initial.findIndex(p=>p.coupon && !p.disabled);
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
  const payCents=state=>{
    const text=String(state?.paymentText??state?.totalText??'');
    const match=text.match(/[¥￥]\s*([\d,]+(?:\.\d{1,2})?)/);
    return match?Math.round(Number(match[1].replaceAll(',',''))*100):null;
  };
  async function coupons() {
    const state=await read();
    if(!state.coupon || !state.couponButton || /暂无可用|无可用|不可用|没有可用/.test(state.coupon))return note('本单未提供可用优惠券，跳过优惠券切换');
    const before=payCents(state);
    begin('我的优惠券','选择并切换可用优惠券，返回确认订单核对立即支付金额');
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
    const returned=await openOrder();
    const after=await read();
    assert.ok(after?.loaded!==false,'返回确认订单后页面未加载');
    assert.ok(after?.coupon && /[¥￥]\s*[\d,.]*[1-9]/.test(after.coupon),'确认订单未回填优惠券抵扣');
    const returnedCents=payCents(returned),afterCents=payCents(after);
    assert.ok(returnedCents!==null && afterCents!==null,'返回确认订单后未读到立即支付金额');
    assert.equal(returnedCents,afterCents,'返回确认订单后立即支付金额不稳定');
    note(`已切换优惠券并返回确认订单，立即支付金额 ${before??'未知'} → ${afterCents} 分`);
  }
  async function exerciseOptions(address) {
    await addresses(address);
    await benefits();
    await coupons();
  }
  return Object.assign(exerciseOptions,{addressRegression});
}
