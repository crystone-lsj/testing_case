import test from 'node:test';
import assert from 'node:assert/strict';
import { createCourseSelection } from '../pages/course-selection.mjs';
import { elementKey } from '../pages/payment-web.mjs';

function element(id,textContent='',extra={}) {
  return {[elementKey]:id,textContent,getClientRects:()=>[{}],...extra};
}

// Run the actual injected WebView scripts. Cancel leaves the detail visible until back is clicked.
function fixture({labels=['诊断后添加','添加选课单'],dialogText='请先参加入学诊断',stuck=false,backStuck=false,short=false}={}) {
  let view=short?'home':'list',revision=0,index=0,clock=0;
  const clicks=[];
  const title=i=>`课程${i+1}`;
  const document={
    visibilityState:'visible',
    querySelectorAll(css) {
      if(css.includes('article.bx-course-card') && view==='list')return labels.map((_,i)=>
        element(`open-${i}-${revision}`,'',{querySelector:()=>element('title',title(i))}));
      if(css.includes('.bx-confirm-dialog') && view==='dialog')return [element('dialog','',{
        innerText:dialogText,querySelectorAll:()=>[element('confirm','去诊断'),element('cancel','取消')],
      })];
      if(css.includes('.back-btn') && view==='detail') return [element('back')];
      if(css.includes('.class-detail-footer') && view==='detail')return [this.querySelector('.class-detail-footer')];
      return [];
    },
    querySelector(css) {
      if(view!=='detail')return null;
      if(css==='.h5-class-detail-page')return element('detail','',{querySelector:this.querySelector.bind(this)});
      if(css==='.summary-title')return element('title',title(index));
      if(css==='.class-detail-footer')return element('footer','',{
        querySelectorAll:()=>[element('action',labels[index])],
        querySelector:()=>labels[index]==='已添加选课单'?element('badge','1'):null,
      });
      return null;
    },
  };
  const request=async(method,path,body)=>{
    if(path==='/context')return;
    if(path==='/contexts')return ['WEBVIEW_1'];
    if(path==='/execute/sync') {
      const evaluate=new Function('document','getComputedStyle',`return function(){${body.script}}`);
      return evaluate(document,()=>({visibility:'visible'}))(...body.args);
    }
    if(path==='/elements' && short) {
      if(body.value.includes('去查看'))return view==='home'?labels.map((_,i)=>element(`open-${i}-${revision}`)):[];
      return [element(body.value.includes('短期班')?'short':'home')];
    }
    if (path.endsWith('/click')) {
      const id=path.split('/')[2];clicks.push(id);
      if(id==='short'||id==='home')return;
      if(id.startsWith('open-')) {
        assert.equal(view,short?'home':'list');
        assert.equal(id.split('-')[2],String(revision),'must re-locate after returning');
        index=Number(id.split('-')[1]);view='detail';
      } else if(id==='action') {
        assert.equal(view,'detail');
        if(labels[index].startsWith('诊断'))view='dialog';
        else labels[index]='已添加选课单';
      } else if(id==='cancel') {
        assert.equal(view,'dialog');if(!stuck)view='detail';
      } else if(id==='back') {
        assert.equal(view,'detail');if(!backStuck)view=short?'home':'list';revision++;
      } else assert.fail(`unexpected click ${id}`);
      return;
    }
    throw Error(path);
  };
  return {clicks,page:createCourseSelection({request,now:()=>clock+=20000,setStage(){}})};
}

test('first course -> diagnosis -> cancel -> explicit back -> fresh second course -> add',async()=>{
  const {page,clicks}=fixture();
  assert.equal(await page.addCourseFromList(),'课程2');
  assert.deepEqual(clicks,['open-0-0','action','cancel','back','open-1-1','action']);
});
test('an explicitly configured course is tried first',async()=>{
  const {page,clicks}=fixture();
  assert.equal(await page.addCourseFromList({course:'课程2'}),'课程2');
  assert.deepEqual(clicks,['open-1-0','action']);
});
test('an already added first course is skipped and the next eligible course is tried',async()=>{
  const {page,clicks}=fixture({labels:['已添加选课单','添加选课单']});
  assert.equal(await page.addCourseFromList(),'课程2');
  assert.deepEqual(clicks,['open-0-0','back','open-1-1','action']);
});
test('short course detail also requires a separate back tap before choosing another native card',async()=>{
  const {page,clicks}=fixture({short:true});
  assert.equal(await page.addShortCourse(),'课程2');
  assert.deepEqual(clicks,['home','short','open-0-0','action','cancel','back','open-1-1','action']);
});
test('all courses require diagnosis: cancel and return once per course, then block',async()=>{
  const {page,clicks}=fixture({labels:['诊断后添加','诊断后报名']});
  await assert.rejects(page.addCourseFromList(),{code:'IOS_TEST_BLOCKED'});
  assert.deepEqual(clicks,['open-0-0','action','cancel','back','open-1-1','action','cancel','back']);
});
test('unrelated dialogs are left alone and an unclosed dialog prevents back',async()=>{
  for(const options of [{stuck:true},{dialogText:'支付提示'}]) {
    const {page,clicks}=fixture(options);
    await assert.rejects(page.addCourseFromList(),/诊断/);
    assert.deepEqual(clicks,options.stuck?['open-0-0','action','cancel']:['open-0-0','action']);
  }
});
test('each season opens the first card of the selected collection',async()=>{
  for(const season of ['春季课','暑期课','秋季课','寒假课']) {
    const clicks=[];
    const page=createCourseSelection({setStage(){},request:async(method,path,body)=>{
      if(path==='/elements') {
        if(body.value.includes('CollectionView'))return [element('first'),element('second')];
        return [element(body.value.includes(season)?'season':'home')];
      }
      if(path.endsWith('/click'))clicks.push(path.split('/')[2]);
      if(path==='/contexts')return ['WEBVIEW_1'];
      if(path==='/execute/sync'||path.endsWith('/selected'))return true;
    }});
    await page.openTermList(season);
    assert.deepEqual(clicks,['home','season','first']);
  }
});

test('a back tap without an actual return must not open another course',async()=>{
  const {page,clicks}=fixture({backStuck:true});
  await assert.rejects(page.addCourseFromList(),/未找到可见/);
  assert.deepEqual(clicks,['open-0-0','action','cancel','back']);
});

const nativeEntry=(label,y,role='StaticText')=>`<XCUIElementType${role} visible="true" enabled="true" label="${label}" y="${y}"/>`;
test('only one visible homepage entry is sampled, with the first seasonal card as fallback',async()=>{
  const tab=nativeEntry('寒假课',700,'Button');
  const lower=nativeEntry('科学思维',800);
  for(const [tree,expected] of [
    [nativeEntry('美育',450)+nativeEntry('演说家',450)+tab+lower,['home','美育']],
    [nativeEntry('邀请有礼',450)+tab+lower,['home','寒假课','first']],
    [nativeEntry('演说家',450),['home','演说家']],
  ]) {
    const clicks=[];
    const page=createCourseSelection({setStage(){},note(){},request:async(method,path,body)=>{
      if(path==='/source')return tree;
      if(path==='/elements') {
        if(body.value.startsWith('//XCUIElementTypeCollectionView'))return [element('first'),element('second')];
        if(body.value.includes('"选课"'))return [element('home')];
        return [element(body.value.match(/@label="([^"]+)"/)[1])];
      }
      if(path.endsWith('/click'))clicks.push(path.split('/')[2]);
      if(path==='/contexts')return ['WEBVIEW_1'];
      if(path==='/execute/sync'||path.endsWith('/selected'))return true;
    }});
    await page.openSampleList();assert.deepEqual(clicks,expected);
  }
});
test('absence of all optional entries is a skip, with no click on a promotion or short-course entry',async()=>{
  const clicks=[];let now=0;
  const page=createCourseSelection({now:()=>now+=10000,setStage(){},request:async(method,path)=>{
    if(path==='/elements')return [element('home')];
    if(path.endsWith('/click'))clicks.push(path);
    if(path==='/source')return nativeEntry('邀请有礼',450)+nativeEntry('短期班',700,'Button');
  }});
  await assert.rejects(page.openSampleList(),{code:'IOS_OPTIONAL_ABSENT'});
  assert.equal(clicks.length,1);
});
