(() => {
  const abrirPanel = (hash) => {
    if (!['#navidad-partidos', '#navidad-posiciones'].includes(hash)) return;
    const panel = document.getElementById(hash.slice(1));
    if (panel) panel.open = true;
  };
  abrirPanel(window.location.hash);
  window.addEventListener('hashchange', () => abrirPanel(window.location.hash));
  document.addEventListener('click', (event) => {
    const link = event.target.closest('a[href^="#"]');
    if (link) abrirPanel(link.getAttribute('href'));
  });
})();
