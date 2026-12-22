import assert from 'node:assert/strict';
import { poll } from './poll.mjs';

export const elementKey='element-6066-11e4-a52e-4f735466cecf';
export const cleanCourse = name => String(name??'').replace(/春季|暑期|暑假|秋季|寒假|\s+/g,'');
export function paymentWeb(request,now=Date.now) {
  const switchTo=name=>request('POST','/context',{name},12000);
  const native=()=>switchTo('NATIVE_APP');
  const evaluate=(fn,...args)=>(request.read??request)('POST','/execute/sync',{script:`return (${fn.toString()})(...arguments);`,args},8000);
  const click=element=>request('POST',`/element/${element[elementKey]}/click`,{});
  const wait=poll(request,now);
  async function open(selector) {
    await wait(async()=>{
      const contexts=await request('GET','/contexts',null,10000);
      for(const id of contexts.filter(c=>c.startsWith('WEBVIEW'))) {
        try {
          await switchTo(id);
          if(await evaluate(css=>document.visibilityState!=='hidden' && [...document.querySelectorAll(css)].some(el=>el.getClientRects().length),selector))return true;
        } catch(error) {
          if(!['no such window','no such frame','stale element reference'].includes(error.webdriverError)) throw error;
        }
        await native();
      }
    },`未找到可见的 ${selector} 页面`,18000,{waitForTransition:true});
  }
  async function reveal(selector) {
    return wait(async()=>{
      const state=await evaluate(css=>{
        if(document.visibilityState==='hidden')return false;
        const visible=el=>el && getComputedStyle(el).visibility!=='hidden' &&
          getComputedStyle(el).display!=='none' && el.getClientRects().length;
        const target=[...document.querySelectorAll(css)].find(visible);
        if(target){
          const rect=target.getBoundingClientRect();
          if(rect.top<0 || rect.bottom>innerHeight || rect.left<0 || rect.right>innerWidth)
            target.scrollIntoView({block:'center',inline:'nearest'});
          return {found:true};
        }
        // Payment methods are lazy-rendered below the first viewport. When
        // they are not in the DOM yet, move the largest scrollable container
        // by one viewport and let the next poll observe the newly rendered UI.
        const candidates=[document.scrollingElement,...document.querySelectorAll('main,section,div')]
          .filter(el=>el && el.scrollHeight>el.clientHeight+2 &&
            (el===document.scrollingElement || /auto|scroll/.test(getComputedStyle(el).overflowY)));
        const container=candidates.sort((a,b)=>(b.scrollHeight-b.clientHeight)-(a.scrollHeight-a.clientHeight))[0];
        if(!container)return {found:false,moved:false};
        const before=container.scrollTop;
        const maximum=container.scrollHeight-container.clientHeight;
        container.scrollTop=Math.min(maximum,before+Math.max(320,Math.round(container.clientHeight*.8)));
        return {found:false,moved:container.scrollTop>before};
      },selector);
      // Older request adapters return a boolean from execute/sync. Preserve
      // that contract while live WebViews return the richer scroll state.
      return state===true || state?.found===true ? true : undefined;
    },`未找到可滚动到的 ${selector} 页面区域`,10000,{waitForTransition:true});
  }
  async function find(selector,exactText) {
    return evaluate((css,expected,viewport)=>{
      if(document.visibilityState==='hidden')return [];
      return [...document.querySelectorAll(css)].filter(el=>{
        if(!el.getClientRects().length || getComputedStyle(el).visibility==='hidden' ||
          (expected!=null && el.textContent.trim()!==expected))return false;
        if(!viewport)return true;
        const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
        return x>=0 && x<innerWidth && y>=0 && y<innerHeight && el.contains(document.elementFromPoint(x,y));
      });
    },selector,exactText??null,Boolean(request.searchable?.()));
  }
  async function unique(selector,exactText) {
    return wait(async()=>{
      const matches=await find(selector,exactText);
      assert.ok(matches.length<=1,`无法唯一定位 ${selector}`);
      return matches[0];
    },`页面未找到 ${exactText??selector}`,18000,{target:{surface:'web',selector:selector.replaceAll(':not(:disabled)',''),text:exactText}});
  }
  return {wait,evaluate,open,reveal,find,native,unique,click,tap:async(css,label)=>click(await unique(css,label))};
}
