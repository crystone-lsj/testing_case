// Only local checks see field values. Never return a field, screenshot or XML to the planner.
const timeout = error => ['TimeoutError','AbortError'].includes(error.name);
const key='element-6066-11e4-a52e-4f735466cecf';
const fieldType=secure=>secure?'XCUIElementTypeSecureTextField':'XCUIElementTypeTextField';
export function loginState(tree,phone,password){
  const field=secure=>{
    const matches=[...tree.matchAll(new RegExp(`<${fieldType(secure)}\\b[^>]*>`, 'g'))].filter(([tag])=>tag.includes('visible="true"'));
    if(matches.length!==1)return;
    return matches[0][0].match(/\bvalue="([^"]*)"/)?.[1]??'';
  };
  const account=field(false),secret=field(true);
  const buttons=[...tree.matchAll(/<XCUIElementTypeButton\b[^>]*>/g)].filter(([tag])=>/\b(?:label|name)="登录"/.test(tag) && tag.includes('visible="true"'));
  const blocked=/<XCUIElementType(?:Alert|Sheet)\b[^>]*visible="true"/.test(tree);
  return {form:!blocked && buttons.length===1 && account!==undefined && secret!==undefined,
    phoneMatches:!!phone && account?.replace(/\s/g,'')===phone,
    phoneEmpty:account===''||account==='请输入手机号',passwordEmpty:secret===''||secret==='请输入密码',
    passwordReady:!!password && !!secret && (secret===password || /^[•●*·]+$/u.test(secret) && [...secret].length===[...password].length),
    enabled:buttons.length===1 && buttons[0][0].includes('enabled="true"')};
}

export async function passwordLogin({tree,phone,password,request,find,beginPage,setStage,now,note,review,authorize,readStartupAlert}){
  if(!phone||!password)throw Error('未登录，请先配置用例对应的测试账号和密码。');
  beginPage('密码登录',{pageId:'password-login',phase:'startup',timeout:120000,expected:'登录表单通过本地核对'});
  const read=async()=>loginState(await request('GET','/source',null,15000),phone,password);
  let state=loginState(tree,phone,password);
  if(!state.form){
    setStage('切换密码登录');
    await readStartupAlert();
    if(!tree.includes('XCUIElementTypeSecureTextField')){
      const switcher=await find('密码登录','XCUIElementTypeButton');
      await request('POST',`/element/${switcher}/click`,{});
    }
    state=await read();
  }
  if(!state.form)throw Error('密码登录表单未确认，停止输入');
  await authorize?.('password-login',state);
  async function fill(secure){
    const name=secure?'密码':'手机号';
    const deadline=now()+(secure?45000:30000);
    const remaining=()=>{
      const left=deadline-now();
      if(left<=0)throw new DOMException('输入阶段超时','TimeoutError');
      return left;
    };
    setStage(`定位${name}输入框`);
    const rows=await request('POST','/elements',{using:'-ios predicate string',value:`visible == 1 AND type == "${fieldType(secure)}"`},remaining());
    if(rows.length!==1||!rows[0][key])throw Error(`${name}输入框不唯一`);
    const send=(op,body={})=>request('POST',`/element/${rows[0][key]}/${op}`,body,remaining());
    if(!(secure?state.passwordEmpty:state.phoneEmpty)){
      setStage(`清空${name}`);await send('clear');
    }
    // XCUITest setValue focuses the element. Avoid an extra focus and empty clear.
    setStage(`输入${name}`);
    const applied=s=>s.form && s.phoneMatches && (!secure || s.passwordReady && s.enabled);
    try{
      await send('value',{text:secure?password:phone});
      setStage(`核对${name}输入结果`);
      state=await read();
    }catch(error){
      if(!timeout(error)||!review)throw error;
      setStage(`超时复核${name}输入结果`);
      state=await review(async source=>loginState(source,phone,password),applied);
      if(!state || !applied(state))throw error;
      note(`${name}命令超时，已核对原生会话及输入结果，不重复输入`);
      await authorize?.(secure?'resume-password':'resume-phone',state);
      state=await read();
    }
    if(!applied(state))throw Error(`${name}输入结果未通过本地复核，停止登录`);
  }
  if(!state.phoneMatches)await fill(false);
  await fill(true);
  setStage('核对登录按钮并发起登录');
  const login=await find('登录','XCUIElementTypeButton');
  beginPage('处理登录结果',{pageId:'login-result',phase:'startup',timeout:90000,expected:'学员列表或已登录首页'});
  await request('POST',`/element/${login}/click`,{},30000);
}
