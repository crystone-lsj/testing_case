export const subjects=/^(科学思维|思维|美育|演说家|数学|语文|英语|环球|科学|物理|化学|发明|通鉴|历史|宇宙|地理|自然|生物|礼法|道德与法治|编程|面授课|在线课)$/;
// GSHomeSubjectView uses a paging UIScrollView of tappable views with UILabels.
// The labels overhang their items by 6pt; use centers, not the left edge.
const grade=/^(?:[一二三四五六七八九十\d]+年级|[初高][一二三]|幼儿园|幼小衔接|学前班|[大中小]班)$/;
const nonCourse=/^(更多|收起|邀请有礼|客服|报名指引|入学诊断|预约试听|附近校区|攒班意向)$/;
const boundary=/^(入学诊断|预约试听|附近校区|攒班意向|短期班|(?:春季|暑期|暑假|秋季|寒假)课|最早.*开课)$/;
function nodes(source){
  const result=[];
  for(const [tag,role] of source.matchAll(/<XCUIElementType(StaticText|Button|ScrollView|Application)\b[^>]*>/g)){
    if(!tag.includes('visible="true"') || tag.includes('enabled="false"'))continue;
    const attr=Object.fromEntries([...tag.matchAll(/\b(\w+)="([^"]*)"/g)].map(([,k,v])=>[k,v]));
    const name=(attr.label||attr.name||'').trim();
    const {x,y,width,height}=attr;
    result.push({role,name,x:+x,y:+y,width:+width||0,height:+height||0});
  }
  return result;
}
export function homeGrade(source){
  const grades=new Set(nodes(source).filter(n=>n.role==='Button' && grade.test(n.name)).map(n=>n.name));
  if(grades.size===1)return [...grades][0];
}
const inside=(n,r)=>n.x+n.width/2>=r.x && n.x+n.width/2<r.x+r.width &&
  n.y+n.height/2>=r.y && n.y+n.height/2<r.y+r.height;
export function homeIcons(source,rect){
  return nodes(source).filter(n=>n.role==='StaticText' && inside(n,rect)).map(n=>n.name);
}
export function homeSubjects(source,knownRect){
  const all=nodes(source);
  const bottom=Math.min(...all.filter(n=>boundary.test(n.name) && n.y>0).map(n=>n.y));
  const top=Math.max(0,...all.filter(n=>n.role==='Button' && grade.test(n.name) && n.y>=0).map(n=>n.y));
  const texts=all.filter(n=>n.role==='StaticText' && n.name && n.y>top && n.y<bottom);
  const anchors=texts.filter(n=>subjects.test(n.name) || n.name==='邀请有礼');
  const horizontal=all.filter(n=>n.role==='ScrollView' && n.width>n.height && n.height>0 && n.y>=top &&
    n.y+n.height<=bottom+2);
  const scrolls=horizontal.filter(n=>anchors.some(a=>inside(a,n)));
  // Subsequent pages may consist entirely of dynamically named subjects.
  let rect=scrolls.sort((a,b)=>a.height-b.height)[0]??knownRect;
  if(!rect && !anchors.length && Number.isFinite(bottom)){
    // A new set of configured names can be identified by the item grid alone.
    const grids=horizontal.filter(r=>{
      const items=texts.filter(n=>inside(n,r));
      const rows=new Set(items.map(n=>n.y));
      return items.length>=2 && rows.size<=2 && [...rows].every(y=>items.filter(n=>n.y===y).length<=5) &&
        items.every(n=>n.height>=12 && n.height<=16 && n.name.length<=10);
    });
    if(grids.length===1)rect=grids[0];
  }
  if(!rect && anchors.length && Number.isFinite(bottom)){
    // Flattened WDA tree: restrict discovery to the subject row(s) above the service area.
    const screen=all.find(n=>n.role==='Application');
    const y=Math.min(...anchors.map(n=>n.y))-4;
    rect={x:0,y,width:screen?.width||Math.max(...texts.map(n=>n.x+n.width),1)+1,height:bottom-y};
  }
  if(!rect)return;
  const entries=texts.filter(n=>inside(n,rect)).sort((a,b)=>a.y-b.y||a.x-b.x);
  if(!entries.length || entries.length>10)return;
  const icons=entries.filter(n=>!nonCourse.test(n.name));
  return {rect,icons,count:entries.length,key:JSON.stringify(entries.map(n=>n.name))};
}
