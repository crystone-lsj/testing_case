import {poll} from './poll.mjs';

const appId = 'com.student.learnwhat';
const elementKey = 'element-6066-11e4-a52e-4f735466cecf';
const backNames = /^(?:返回|后退|Back|backBtn|icon[ _]back|icon[ _]white[ _]back|pc[ _]back[ _]icon)(?:\.png)?$/i;
const stopped = message => Object.assign(new Error(message), {code:'RESTORE_FAILED'});

// Only operate on the current page. Do not expose page contents or query parameters in logs.
function nativeSurface(tree) {
  const nodes = [...tree.matchAll(/<XCUIElementType(\w+)\b[^>]*\bvisible="true"[^>]*>/g)]
    .map(([tag,type])=>({type, enabled:!tag.includes('enabled="false"'),
      label:tag.match(/\blabel="([^"]+)"/)?.[1] || tag.match(/\bname="([^"]+)"/)?.[1]}));
  if (nodes.some(n=>['Alert','Sheet','SecureTextField','Keyboard'].includes(n.type))) return;
  const has = label => nodes.some(n=>n.label===label);
  const tabs = has('我的') && (has('选课') || has('学习'));
  const back = nodes.filter(n=>n.type==='Button' && n.enabled && backNames.test(n.label));
  if (tabs && !back.length && (has('我的订单') || nodes.some(n=>n.type==='TabBar') || has('学习') && has('选课'))) {
    return {key:'tabs'};
  }
  if (nodes.some(n=>n.type==='WebView')) return {key:'web'};
  if (back.length!==1) return;
  const title = has('我的订单') ? '我的订单' : nodes.find(n=>n.type==='StaticText' && n.label)?.label;
  return {key:`native:${title??''}`, label:back[0].label};
}

// Executed in the current WebView. The real header implements the route's own
// router/bridge back mode. Never force history.back() or close the container.
function webSurface() {
  if (document.visibilityState==='hidden') return null;
  const visible = node => node.getClientRects().length && getComputedStyle(node).visibility!=='hidden';
  if ([...document.querySelectorAll('[role="dialog"],.van-overlay,.van-dialog,.van-popup')].some(visible)) return null;
  const buttons = [...document.querySelectorAll('.app-nav-bar .left-area .back-btn')].filter(node=>{
    if (!visible(node)) return false;
    const rect=node.getBoundingClientRect();
    return node.contains(document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2));
  });
  if (buttons.length!==1) return null;
  const button=buttons[0];
  const title=button.closest('.app-nav-bar').querySelector('.title')?.textContent.trim();
  if (!title) return null;
  return {title,button};
}

export function createInAppNavigation({request,mobile,find,command,beginPage=()=>{},now=Date.now}) {
  const wait=poll(request,now,300);
  const context=name=>request('POST','/context',{name},8000);
  async function foreground() {
    if ((await mobile('activeAppInfo'))?.bundleId!==appId) throw stopped('学什么不在前台，停止返回操作。');
  }
  async function inspect() {
    await foreground();
    const current=nativeSurface(await request('GET','/source',null,12000));
    if (current?.key!=='web') return current;
    const contexts=await request('GET','/contexts',null,12000);
    const matches=[];
    for (const id of contexts.filter(name=>name.startsWith('WEBVIEW'))) {
      try {
        await context(id);
        const page=await (request.read??request)('POST','/execute/sync',{script:`return (${webSurface.toString()})();`,args:[]},8000);
        if (page?.button?.[elementKey]) matches.push({key:`web:${id}:${page.title}`,context:id,button:page.button[elementKey]});
      } catch (error) {
        if (!['no such window','no such frame','stale element reference'].includes(error.webdriverError)) throw error;
      } finally { await context('NATIVE_APP'); }
    }
    if (matches.length===1) return matches[0];
  }
  async function unwind() {
    beginPage('逐页返回主导航',{intent:'navigate',timeout:60000,expected:'学什么底部导航可见'});
    let previous;
    for (let depth=0;depth<=8;depth++) {
      const page=await wait(async()=>{
        const next=await inspect();
        return next && next.key!==previous && next;
      },'无法确认当前页的唯一返回入口或返回后的新页面',8000,{waitForTransition:true,localReview:true});
      if (page.key==='tabs') return;
      if (depth===8) throw stopped('返回层数超限，未到达主导航。');
      await foreground();
      if (page.context) {
        try {
          await context(page.context);
          await command(page.button,'click');
        } finally { await context('NATIVE_APP'); }
      } else {
        const id=await find(page.label,'XCUIElementTypeButton',true,true);
        if (!id) throw stopped('原生返回按钮已不可操作。');
        await command(id,'click');
      }
      previous=page.key;
    }
  }
  async function backToTabs() {
    try { await unwind(); }
    catch (error) {
      if (error.code==='RESTORE_FAILED' || error.webdriverError) throw error;
      throw Object.assign(new Error(`应用内返回失败：${error.message}`,{cause:error}),{code:'RESTORE_FAILED'});
    }
  }
  return {backToTabs};
}
