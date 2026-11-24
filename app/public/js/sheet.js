// 底部弹层：点空白处、下拉、Esc 都能关闭；打开时锁住背后的页面且不改变滚动位置；可以叠加（笔记盖在详情上）
const stack = [];
let savedY = 0;

function lock() {
  if (stack.length !== 1) return;
  savedY = window.scrollY;
  document.body.style.top = `-${savedY}px`;
  document.body.classList.add('locked');
}
function unlock() {
  if (stack.length) return;
  document.body.classList.remove('locked');
  document.body.style.top = '';
  window.scrollTo(0, savedY);
}

/**
 * openSheet({ html, tall, onMount(sheetEl, api), onClose, canDismiss() })
 * 返回 { el, close, render(html) }
 */
export function openSheet({ html = '', tall = false, onMount, onClose, canDismiss } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  wrap.style.zIndex = 20 + stack.length * 2;
  wrap.innerHTML = `<div class="scrim"></div><div class="sheet ${tall ? 'tall' : ''}" role="dialog" aria-modal="true"><div class="grabber"></div><div class="sheet-inner" style="display:contents"></div></div>`;
  const sheet = wrap.querySelector('.sheet');
  const inner = wrap.querySelector('.sheet-inner');
  document.getElementById('sheets').appendChild(wrap);
  let closed = false;

  const api = {
    el: sheet,
    render(h) { inner.innerHTML = h; if (onMount) onMount(sheet, api); },
    close(force = false) {
      if (closed) return;
      if (!force && canDismiss && !canDismiss()) return;
      closed = true;
      document.activeElement?.blur?.();
      wrap.classList.remove('open');
      stack.splice(stack.indexOf(api), 1);
      setTimeout(() => { wrap.remove(); unlock(); }, 300);
      onClose?.();
    },
  };
  stack.push(api);
  lock();
  if (html) api.render(html);
  requestAnimationFrame(() => requestAnimationFrame(() => wrap.classList.add('open')));
  setTimeout(() => { if (!closed) wrap.classList.add('open'); }, 80); // 页面在后台时 rAF 会暂停

  wrap.querySelector('.scrim').addEventListener('click', () => api.close());

  // 下拉关闭：从把手或标题栏往下拖
  let startY = null, dy = 0;
  const begin = (e) => {
    if (!e.target.closest('.grabber, .sheet-h') || e.target.closest('button, input')) return;
    startY = e.touches ? e.touches[0].clientY : e.clientY; dy = 0;
    sheet.classList.add('dragging');
  };
  const move = (e) => {
    if (startY == null) return;
    dy = Math.max(0, (e.touches ? e.touches[0].clientY : e.clientY) - startY);
    sheet.style.transform = `translateY(${dy}px)`;
  };
  const end = () => {
    if (startY == null) return;
    startY = null;
    sheet.classList.remove('dragging');
    sheet.style.transform = '';
    if (dy > 110) api.close();
  };
  sheet.addEventListener('touchstart', begin, { passive: true });
  sheet.addEventListener('touchmove', move, { passive: true });
  sheet.addEventListener('touchend', end);
  sheet.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') begin(e); });
  window.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') move(e); });
  window.addEventListener('pointerup', (e) => { if (e.pointerType === 'mouse') end(); });
  return api;
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && stack.length) stack[stack.length - 1].close();
});

export const openSheets = () => stack.length;
