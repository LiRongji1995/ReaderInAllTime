// 读书笔记：查看（渲染 Markdown）与编辑
import { $, api, esc, toast } from './core.js';
import { queue } from './data.js';
import { renderMarkdown } from './markdown.js';

const sheet = () => $('#note-sheet');
let current = null;
let text = '';
let editing = false;

export async function openNote(item) {
  current = item;
  editing = !item.note && item._note == null;
  text = item._note ?? '';
  draw(item.note && item._note == null ? '<div class="spinner"></div>' : null);
  sheet().showModal();
  if (item.note && item._note == null) {
    try {
      text = (await api(`/api/note?id=${encodeURIComponent(item.id)}`)).markdown;
    } catch (e) {
      text = '';
      toast(`笔记读取失败：${e.message}`);
    }
    draw();
  }
}

function draw(body) {
  const title = `《${current.title}》笔记`;
  sheet().innerHTML = `
    <div class="sheet-h">
      <button type="button" data-act="close">关闭</button>
      <h3>${esc(title)}</h3>
      <button type="button" class="save" data-act="${editing ? 'save' : 'edit'}">${editing ? '保存' : '编辑'}</button>
    </div>
    <div class="sheet-b">${
      body ?? (editing
        ? `<textarea class="note-edit" id="note-text" placeholder="用 Markdown 写下你的笔记……\n\n1. 第一条\n2. 第二条">${esc(text)}</textarea>`
        : `<article class="md">${renderMarkdown(text) || '<p class="muted">还没有内容</p>'}</article>`)
    }</div>`;
  sheet().onclick = (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'close') sheet().close();
    if (act === 'edit') { editing = true; draw(); $('#note-text').focus(); }
    if (act === 'save') {
      const next = $('#note-text').value;
      if (next !== text) {
        queue({ type: 'note', id: current.id, markdown: next });
        toast(next.trim() ? '笔记已保存，稍后自动同步' : '笔记已清空');
      }
      text = next;
      editing = false;
      draw();
    }
  };
}
