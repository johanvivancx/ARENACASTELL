/* Pestañas de torneos. Sin JavaScript todos los apartados quedan visibles y los enlaces funcionan. */
(() => {
  // Enlaces antiguos que ya no tienen un apartado propio.
  const alias = {'mundial-proxima-fecha': 'mundial-resultados'};
  const groups = [...document.querySelectorAll('[data-pestanas]')].map((nav) => {
    const tabs = [...nav.querySelectorAll('a[href^="#"]')];
    return {nav, tabs, panels: tabs.map((tab) => document.getElementById(tab.hash.slice(1)))};
  }).filter((group) => group.panels.every(Boolean));

  const select = (group, index) => {
    group.tabs.forEach((tab, i) => {
      tab.setAttribute('aria-selected', String(i === index));
      tab.tabIndex = i === index ? 0 : -1;
      group.panels[i].hidden = i !== index;
    });
    // En el celular la pestaña activa debe quedar a la vista dentro de su barra.
    const tab = group.tabs[index];
    group.nav.scrollLeft = tab.offsetLeft - (group.nav.clientWidth - tab.offsetWidth) / 2;
  };

  for (const group of groups) {
    group.nav.setAttribute('role', 'tablist');
    group.tabs.forEach((tab, i) => {
      const panel = group.panels[i];
      tab.setAttribute('role', 'tab');
      tab.id = `pestana-${panel.id}`;
      tab.setAttribute('aria-controls', panel.id);
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', tab.id);
      tab.addEventListener('click', (event) => {
        if (event.ctrlKey || event.metaKey || event.shiftKey) return;
        event.preventDefault();
        event.stopPropagation();
        select(group, i);
        history.replaceState(null, '', tab.hash);
      });
      tab.addEventListener('keydown', (event) => {
        const last = group.tabs.length - 1;
        const next = {ArrowRight: i === last ? 0 : i + 1, ArrowLeft: i === 0 ? last : i - 1, Home: 0, End: last}[event.key];
        if (event.key === ' ') { event.preventDefault(); tab.click(); return; }
        if (next === undefined) return;
        event.preventDefault();
        group.tabs[next].click();
        group.tabs[next].focus();
      });
    });
    select(group, 0);
  }

  // Abre el apartado de un enlace directo, incluso si está dentro del historial plegado.
  const open = (hash) => {
    const id = alias[hash.slice(1)] || hash.slice(1);
    for (const group of groups) {
      const index = group.panels.findIndex((panel) => panel.id === id);
      if (index < 0) continue;
      const details = group.nav.closest('details');
      if (details) details.open = true;
      select(group, index);
      group.nav.scrollIntoView({block: 'start'});
      return true;
    }
    return false;
  };
  open(location.hash);
  // Las fotos y tablas mueven la página al cargar: se reubica una vez, salvo que la persona ya se haya movido.
  let moved = false;
  for (const type of ['wheel', 'touchstart', 'keydown', 'pointerdown']) window.addEventListener(type, () => { moved = true; }, {once: true, passive: true});
  window.addEventListener('load', () => setTimeout(() => { if (!moved && location.hash) open(location.hash); }, 300));
  window.addEventListener('hashchange', () => open(location.hash));
  document.addEventListener('click', (event) => {
    const link = event.target.closest('a[href^="#"]');
    if (link && open(link.hash)) {
      event.preventDefault();
      history.replaceState(null, '', link.hash);
    }
  });

  // Señala en el índice el torneo que se está viendo.
  const index = [...document.querySelectorAll('[data-indice] a')];
  const sections = index.map((link) => document.getElementById(link.hash.slice(1)));
  if (index.length && sections.every(Boolean) && 'IntersectionObserver' in window) {
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        index.forEach((link, i) => {
          if (sections[i] !== entry.target) { link.removeAttribute('aria-current'); return; }
          link.setAttribute('aria-current', 'true');
          const bar = link.parentElement;
          bar.scrollLeft = link.offsetLeft - (bar.clientWidth - link.offsetWidth) / 2;
        });
      }
    }, {rootMargin: '-30% 0px -65% 0px'});
    sections.forEach((section) => observer.observe(section));
  }

  const more = document.querySelector('.posiciones-mas');
  if (more) {
    more.hidden = false;
    more.addEventListener('click', () => {
      const full = more.getAttribute('aria-pressed') !== 'true';
      more.setAttribute('aria-pressed', String(full));
      more.textContent = full ? 'Ver tabla resumida' : 'Ver todas las columnas';
      document.getElementById('navidad-posiciones').classList.toggle('tabla-completa', full);
    });
  }
})();
