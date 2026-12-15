// Accessibility fallback when the installed build exposes no inspectable WebViews.
const text = node => (node.label || node.name || '').replace(/\s+/g, '');
const button = 'XCUIElementTypeButton';
const label = 'XCUIElementTypeStaticText';
const matches = (nodes, name, type = label) => nodes.filter(node => node.type === type && text(node) === name.replace(/\s+/g, ''));
const blocked = message => Object.assign(Error(message), { code: 'IOS_TEST_BLOCKED' });
function unique(nodes, description) {
  if (nodes.length > 1) throw blocked(`无法唯一定位${description}`);
  const node = nodes[0];
  if (node?.enabled && node.width > 0 && node.height > 0 && Number.isFinite(node.x + node.y)) return node;
}
export function nativeHomeworkEntry(nodes, course, kind, exercise) {
  if (!matches(nodes, '课程详情').length || !matches(nodes, course).length) return;
  const entries = [];
  let lesson, group;
  for (const node of nodes.filter(item => item.type === button)) {
    const title = text(node);
    const header = title.match(/^第\d+讲/);
    if (header) { lesson = header[0]; group = undefined; continue; }
    if (title.includes('巩固练习')) group = 'required';
    if (title.includes('进阶挑战')) group = 'optional';
    if (!lesson || group !== kind) continue;
    const name = title.match(/^(专属探索|自我巩固|课堂落实|温故知新)/)?.[0];
    if (kind === 'optional' ? name !== '专属探索' || !/(去挑战|继续挑战|去完成|去查看|查看详情|已完成)$/.test(title)
      : !name || name === '专属探索' || (exercise && name !== exercise) || !/(去提交|去完成)$/.test(title)) continue;
    if (unique([node], name)) entries.push({ course, lesson, name, node, native: true });
  }
  return entries[0];
}

export function nativePracticeCapture(nodes, lesson, exercise) {
  if (!/^第\d+讲$/.test(lesson) || !matches(nodes, `${lesson}巩固练习`).length ||
      nodes.some(node => /Alert|Sheet/.test(node.type))) return;
  const buttons = nodes.filter(node => node.type === button);
  const cards = buttons.filter(node => /^(自我巩固|课堂落实|温故知新)/.test(text(node)));
  const pending = cards.filter(node => !/已提交|批改中|判题中|已批改|已完成|待订正/.test(text(node)));
  if (!pending.length || !text(pending[0]).startsWith(exercise) ||
      pending.filter(node => text(node).startsWith(exercise)).length !== 1) return;
  return unique(buttons.filter(node => /^拍照提交(?:\+\d+)?$/.test(text(node)) ||
    text(node) === `去提交${exercise}`), '当前练习的拍照按钮');
}

export function nativeHomework({ read, tap, wait, beginPage, swipe, locator = {} }) {
  const locate = (name, nodes) => unique(matches(nodes, name), name);
  function allCoursesEntry(nodes) {
    if (!locator.resolve) return locate('全部课程', nodes);
    const app = nodes.find(n => n.type === 'XCUIElementTypeApplication');
    const items = nodes.filter(n => [label,button].includes(n.type) && (!app || n.y < app.y + app.height * 0.28));
    const result = locator.resolve(items.map(n => ({...n, near: app && n.x > app.width / 2})),
      { text: '全部课程', aliases: ['所有课程','查看全部课程'], fuzzy: true });
    if (result.ambiguous) throw blocked('学习页存在多个全部课程入口');
    if (result.method && result.method !== 'text') locator.note?.(`全部课程 · 原生 ${result.method}`);
    return items[result.index];
  }
  async function learning() {
    await wait(async () => allCoursesEntry(await read()), '未找到学习页「全部课程」入口');
    return { native: true };
  }
  async function allCourses() {
    const target = allCoursesEntry(await read());
    if (!target) throw blocked('学习页入口已变化');
    beginPage('全部课程', { timeout: 80000, expected: '课程筛选与列表' });
    await tap(target);
    await wait(async () => {
      const nodes = await read();
      return locate('全部课程', nodes) && nodes.some(node => /^(全部|已结束|进行中|已结课|已退班|暂无课程)$/.test(text(node)));
    }, '未确认全部课程列表');
    return { native: true, allCourses: true };
  }
  async function course(name) {
    for (let n = 0; n < 12; n++) {
      const nodes = await read();
      if (!locate('全部课程', nodes)) throw blocked('已离开全部课程列表');
      const card = locate(name, nodes);
      if (card) {
        beginPage('课程详情', { timeout: 80000, expected: '指定课程讲次列表' });
        await tap(card);
        await wait(async () => {
          const detail = await read();
          return locate(name, detail) && locate('课程详情', detail) && detail.some(node => node.type === button && /^第\d+讲/.test(text(node)));
        }, '未确认指定课程和讲次列表');
        console.log(`全部课程 → ${name}（原生控件）`);
        return { native: true };
      }
      if (nodes.some(node => /^(已经到底啦|暂无课程|没有更多数据了)$/.test(text(node)))) break;
      await swipe();
    }
    throw blocked(`全部课程中未找到「${name}」`);
  }
  async function find(kind, name, exercise) {
    const picked = await wait(async () => nativeHomeworkEntry(await read(), name, kind, exercise), '未找到当前课程中已展开讲次的作业入口');
    return { picked };
  }
  async function enter(kind, picked) {
    const entry = nativeHomeworkEntry(await read(), picked.course, kind, picked.name);
    if (!entry || entry.lesson !== picked.lesson || entry.name !== picked.name) throw blocked('课程、讲次或作业入口已变化');
    await tap(entry.node);
  }
  return { learning, allCourses, course, find, enter };
}
