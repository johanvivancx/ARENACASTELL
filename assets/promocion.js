/* Muestra la promoción vigente antes del primer dibujo de la página.
   Después, app.js la confirma con las fechas y tarifas del servidor. */
(() => {
  const hoy = new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);
  document.querySelectorAll("[data-desde][data-hasta]").forEach((el) => {
    const vigente = hoy >= el.dataset.desde && hoy <= el.dataset.hasta;
    el.hidden = !vigente;
    const habitual = el.parentElement.querySelector(":scope > [data-sin-promo]");
    if (habitual) habitual.hidden = vigente;
  });
})();
