import assert from 'node:assert/strict';

const compact=value=>String(value??'').normalize('NFKC').replace(/[\s\u200b]/g,'');
const badges={'线下面授':'【线下】','在线网课':'【在线】'};
const full=value=>compact(value).replace(/^(?:【(线下|面授|在线|线上)】|\[(线下|面授|在线|线上)\])/,(_,a,b)=>
  /线下|面授/.test(a??b)?'【线下】':'【在线】');

export function scienceIdentity({mode,grade,name},detail){
  const badge=badges[mode],year=compact(grade),listed=full(name);
  assert.ok(badge && year && listed,'缺少已选授课方式、年级或列表课程名');
  const prefix=badge+year;
  if(listed.startsWith('【'))assert.ok(listed.startsWith(prefix),'列表全名与当前模式或年级不符');
  const short=listed.startsWith(prefix)?listed.slice(prefix.length):listed;
  assert.ok(short,'列表课程简称为空');
  assert.equal(full(detail.course),prefix+short,'列表与详情课程不一致（授课方式 + 年级 + 简称）');
  return {...detail,mode,grade,shortName:short,listName:name};
}

// Only reuse aliases established by the same detail visit. Never strip a term.
export function sameScienceCourse(value,target){
  const name=full(value);
  return !!name && (name===full(target.course) || name===compact(target.shortName));
}
export function assertSingleScienceCourse(names,target,message){
  assert.ok(names.length===1 && sameScienceCourse(names[0],target),message);
}

// The cart and confirmation group titles omit the semester. Bind the separate
// semester to its own class block, never borrow it from another row.
const term=/秋季|春季|寒假|暑假|暑期/;
export function scienceRowMatches(row,target){
  const expected=full(target.course);
  const season=expected.match(term)?.[0];
  const rendered=full(row.course);
  const separate=compact(row.semester).match(term)?.[0];
  if(target.subject && row.subject && compact(row.subject)!==compact(target.subject))return false;
  if(season && separate && separate!==season)return false;
  if(sameScienceCourse(rendered,target))return true;
  return !!season && separate===season && rendered===expected.replace(term,'');
}

export function targetCartRow(rows,target){
  const matches=rows.filter(row=>scienceRowMatches(row,target));
  assert.equal(matches.length,1,'选课单目标班级不存在或不唯一（核对授课方式、年级、学期、级别和科目）');
  return matches[0];
}

export function checkOrderIdentity(state,target){
  assert.equal(state.courses.length,1,'确认订单只能包含目标课程');
  const lessons=state.semesters?.[0]??[];
  for(const semester of lessons.length?lessons:['']){
    assert.ok(scienceRowMatches({course:state.courses[0],semester,subject:state.subjectTags?.[0]},target),
      '确认订单的课程、学期或科目与目标不符');
  }
}
