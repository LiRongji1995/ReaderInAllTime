// 在首屏绘制前应用主题，避免闪一下
(function () {
  var t = 'auto';
  try { t = localStorage.getItem('rit.theme') || 'auto'; } catch (e) {}
  if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
})();
