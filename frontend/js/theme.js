// Runs before the page paints so there is no light/dark flash. Choice is remembered; default follows the device.
(function () {
  var t = null;
  try { t = localStorage.getItem('cineshelf_theme'); } catch (e) { /* storage blocked */ }
  if (t !== 'light' && t !== 'dark') t = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', t);
})();
