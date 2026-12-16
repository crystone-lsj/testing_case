import { setTimeout as delay } from 'node:timers/promises';

const clean = text => String(text ?? '').replace(/\s+|&#10;|&#xA;/g, '');
const title = '未能识别到题目';
const detail = '请确认照片包含当前题目的作答';
const names = node => clean(node.label || node.name);
const midX = node => node.x + node.width / 2;
const midY = node => node.y + node.height / 2;
const one = nodes => nodes.length === 1 ? nodes[0] : undefined;
const same = (a,b) => Math.abs(midX(a)-midX(b)) <= 2 && Math.abs(midY(a)-midY(b)) <= 2;

// Visual boxes use normalized coordinates. Require the whole dialog, not an isolated close label.
export function inspectUnrecognized(nodes, lesson, method = 'native', template = []) {
  nodes = nodes.filter(n => n.visible !== false);
  if (nodes.some(n => /Alert|Sheet|SecureTextField/.test(n.type) || /确认提交|支付密码|确认付款/.test(names(n)))) return;
  const byName = label => nodes.filter(n => names(n) === label);
  if (!byName(title).length || !byName(detail).length || !byName('重新拍照').length) return;
  const found = { method };
  const heading = clean(lesson).match(/第\d+讲/)?.[0];
  if (!heading || !byName(`${heading}专属探索`).length) return found;
  const buttons = nodes.filter(n => n.enabled !== false && (method !== 'native' || n.type === 'XCUIElementTypeButton'));
  const closes = buttons.filter(n => names(n) === '关闭');
  const retry = one(buttons.filter(n => names(n) === '重新拍照'));
  const close = closes.length ? one(closes) : one(template);
  if (!retry || !close || !close.width || !close.height || midX(close) >= midX(retry) ||
      Math.abs(midY(close)-midY(retry)) > Math.max(close.height,retry.height) ||
      !byName(title).some(n => midY(n) < midY(close)) || !byName(detail).some(n => midY(n) < midY(close))) return found;
  if (method !== 'native' && (midX(close) < .1 || midX(close) > .55 || midY(close) < .24 || midY(close) > .83)) return found;
  return { method: close.method ?? method, close };
}

// Only called after the original scenario submitted once. Never grant a pass for a dismissal.
export function optionalResultGuard({ before, topic, read, tap, locator = {}, clock = Date.now }) {
  const note = locator.note ?? (() => {});
  const started = clock();
  let lastCheck = -Infinity, lastOCR = -Infinity;
  async function probe(force) {
    const nodes = await read();
    const frame = nodes.find(n => n.type === 'XCUIElementTypeApplication');
    const native = inspectUnrecognized(nodes, before.lessonTitle);
    if (native?.close || !locator.recognize || !frame?.width || !frame.height ||
        nodes.some(n => /Alert|Sheet|SecureTextField/.test(n.type) || /确认提交|支付密码|确认付款/.test(names(n)))) return native;
    // An ambiguous native button cannot be resolved by hiding one of the matches in an OCR pass.
    if (native && nodes.some(n => n.type === 'XCUIElementTypeButton' && names(n) === '关闭')) return native;
    if (!force && !native && (clock() - started < 3500 || clock() - lastOCR < 6000)) return;
    lastOCR = clock();
    const lines = await locator.recognize('ocr');
    let match = inspectUnrecognized(lines, before.lessonTitle, 'ocr');
    if (match && !match.close) match = inspectUnrecognized(lines, before.lessonTitle, 'ocr', await locator.recognize('close'));
    if (match?.close) {
      const {x,y,width,height} = match.close;
      match.close = { x: frame.x + x*frame.width, y: frame.y + y*frame.height, width: width*frame.width, height: height*frame.height };
    }
    return match ?? native;
  }
  return async function check() {
    if (clock() - lastCheck < 1200) return;
    lastCheck = clock();
    const match = await probe(false).catch(() => undefined);
    if (!match) return;
    note(`专属探索「${title}」· ${match.method} · 属于已知业务反馈，停止等待判题，不由 AI 重拍或提交`);
    try { await locator.preserve?.(); } catch { note('未能保留识别失败现场'); }
    let outcome = !match.close ? '未确认原讲次或唯一关闭按钮，保留弹窗' : '缺少讲次或题目标识，保留弹窗';
    if (match.close && topic.key && before.classId && before.lessonId) {
      try {
        outcome = '复核时关闭按钮变化，保留弹窗';
        const fresh = await probe(true);
        if (fresh?.close && same(fresh.close, match.close)) {
          await tap(fresh.close);
          outcome = '已点击关闭，尚未确认返回';
          await delay(350);
          const after = await read();
          const heading = clean(before.lessonTitle).match(/第\d+讲/)?.[0];
          const question = clean(topic.title).match(/第\d+题/)?.[0];
          if (!after.some(n => names(n) === title) && after.some(n => names(n) === `${heading}专属探索`) &&
              question && after.some(n => names(n) === question)) outcome = '已关闭并核对原讲次及题号';
        }
      } catch { outcome = '未确认弹窗关闭结果'; }
    }
    note(`${outcome}，未产生判错结果，保留原断言`);
    throw Object.assign(Error(`专属探索返回「${title}」；${outcome}，未获得预期的判错结果，未重新拍照或提交。`), {code:'HW_TOPIC_UNRECOGNIZED'});
  };
}
