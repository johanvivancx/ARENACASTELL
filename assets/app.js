// Lógica del sitio
"use strict";
document.documentElement.classList.add("js", "auth-pending");
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

// Calcula la ruta base
const siteRoot = new URL("../", document.currentScript.src);

// Construye enlaces internos
const pageHref = (name) =>
  new URL(name === "index.html" ? name : `pages/${name}`, siteRoot).href;
const page = document.body.dataset.page;
const query = new URLSearchParams(location.search);
let session = { usuario: null, csrf: null };
let sessionCheckedAt = 0;
let catalog = null;
let currentOrder = null;
let historyData = null;
let reportData = null;
let schoolData = null;
const mailStates = {
  LOCAL: "Aviso guardado",
  PENDIENTE: "Pendiente de envío",
  ENVIADO: "Enviado",
  ERROR: "Requiere revisión",
  CANCELADO: "Envío cancelado",
};
let availabilityRequest = 0;
let manualAvailabilityRequest = 0;

// Da formato al dinero
const money = (value) =>
  new Intl.NumberFormat("es-EC", { style: "currency", currency: "USD" }).format(
    Number(value || 0),
  );

// En los precios anunciados se omiten los centavos cuando son cero ($23, no $23,00)
const priceLabel = (value) => (Number.isInteger(Number(value)) ? `$${Number(value)}` : money(value));

// Mantiene la vista previa alineada con la tarifa que calcula el servidor.
function hourlyPromoApplies(day, type = "HORA") {
  return type === "HORA" && Boolean(hourlyPromoFor(day));
}

function hourlyPromoFor(day) {
  return [catalog?.promocion_octubre, catalog?.promocion_diciembre]
    .find((promo) => day && promo && day >= promo.desde && day <= promo.hasta);
}

function reservationRate(court, type, day) {
  if (hourlyPromoApplies(day, type)) return Number(hourlyPromoFor(day).tarifa_hora);
  return Number(court?.[{ HORA: "tarifa_hora", EVENTO: "tarifa_evento", CUMPLEANOS: "tarifa_cumpleanos" }[type]]);
}

function showOctoberPromo() {
  if (!catalog) return;
  const promo = catalog.promocion_octubre;
  const campaignIsCurrent = Boolean(promo && catalog.hoy >= promo.desde && catalog.hoy <= promo.hasta);
  $$("[data-october-promo]").forEach((el) => { el.hidden = !campaignIsCurrent; });
  if (campaignIsCurrent) {
    const days = Math.round((Date.parse(`${catalog.promocion_octubre.hasta}T12:00:00-05:00`) - Date.parse(`${catalog.hoy}T12:00:00-05:00`)) / 86400000);
    $$("[data-promo-days]").forEach((el) => {
      el.textContent = days === 0 ? "Último día de promoción." : `Quedan ${days + 1} días, contando hoy.`;
    });
  }
}

function showDecemberPromo() {
  const promo = catalog?.promocion_diciembre;
  const active = Boolean(promo && catalog.hoy >= promo.desde && catalog.hoy <= promo.hasta);
  $$("[data-december-promo]").forEach((el) => { el.hidden = !active; });
}

function initHome() {
  if (page !== "home" || !catalog) return;
  const next = new Date(`${catalog.hoy}T12:00:00-05:00`);
  next.setUTCDate(next.getUTCDate() + 1);
  const tomorrow = next.toISOString().slice(0, 10);
  $$("[data-reservation-day]").forEach((link) => {
    const date = link.dataset.reservationDay === "tomorrow" ? tomorrow : catalog.hoy;
    if (date > catalog.limite) { link.hidden = true; return; }
    link.href = `pages/informacion_reservas.html?tipo=HORA&fecha=${encodeURIComponent(date)}`;
  });
}

// Escapa texto peligroso
const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ],
  );

// Da formato a fechas
const dates = (value) =>
  value
    ? new Intl.DateTimeFormat("es-EC", {
        dateStyle: "medium",
        timeZone: "America/Guayaquil",
      }).format(
        new Date(value.length === 10 ? `${value}T12:00:00-05:00` : value),
      )
    : "—";

// Da formato a horas
const times = (value) =>
  new Intl.DateTimeFormat("es-EC", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Guayaquil",
    hour12: false,
  }).format(new Date(value));
const kinds = {
  RESERVA: "Reserva de cancha",
  TORNEO: "Inscripción de torneo",
  ESCUELA: "Escuela Súper Chaca",
  MENSUALIDAD: "Mensualidad Súper Chaca",
};
const methods = {
  TRANSFERENCIA: "Transferencia bancaria",
  EFECTIVO: "Efectivo en cancha",
  TARJETA: "Tarjeta de crédito/débito",
  DEBITO: "Tarjeta de débito",
  CREDITO: "Tarjeta de crédito",
};
const events = {
  HORA: "Cancha por hora",
  CUMPLEANOS: "Cumpleaños",
  EVENTO: "Evento deportivo",
};
const expenseCategories = {
  RESERVAS: "Reservas",
  TORNEOS: "Torneos",
  SUPER_CHACA: "Súper Chaca",
};

// Construye listas de datos
const detailList = (pairs) =>
  `<dl>${pairs.map(([key, value]) => `<div><dt>${esc(key)}</dt><dd>${esc(value)}</dd></div>`).join("")}</dl>`;

// Habla con el servidor
async function api(path, data) {
  const options = {
    method: data === undefined ? "GET" : "POST",
    headers: { Accept: "application/json" },
    credentials: "same-origin",
  };
  if (data !== undefined) {
    options.headers["Content-Type"] = "application/json";
    options.headers["X-CSRF-Token"] = session.csrf || "";
    options.body = JSON.stringify(data);
  }
  let response;
  try {
    response = await fetch(`/api${path}`, options);
  } catch {
    throw new Error(
      "No hay conexión con el servidor. Abre el proyecto mediante Python para guardar datos en PostgreSQL.",
    );
  }
  let body;
  try {
    body = await response.json();
  } catch {
    throw new Error(
      "Esta vista necesita el servidor Python del proyecto; consulta las instrucciones de inicio.",
    );
  }
  if (!response.ok) {
    if (response.status === 401) {
      session = { usuario: null, csrf: session.csrf };
      updateSessionUI();
      void refreshSessionUI();
    }
    const error = new Error(body.error || "No se pudo completar la operación.");
    error.status = response.status;
    throw error;
  }
  return body;
}

// Muestra mensajes visibles
function showMessage(text, type = "error") {
  const host = $("#form-message") || $("#connection-message");
  if (!host) return;
  host.hidden = false;
  host.className = `notice ${type}`;
  host.textContent = text;
  if (host.id === "form-message") host.focus();
}

// Limpia mensajes anteriores
function clearMessage() {
  if ($("#form-message")) $("#form-message").hidden = true;
}

// Valida el siguiente enlace
function safeNext(fallback = "mis_reservas_inscripciones.html") {
  const candidate = query.get("next");
  if (!candidate) return pageHref(fallback);
  try {
    const url = new URL(candidate, location.href);
    const relative = url.pathname.slice(siteRoot.pathname.length);
    const localPage =
      relative === "index.html" || /^pages\/[a-z_]+\.html$/.test(relative);
    return url.origin === siteRoot.origin &&
      url.pathname.startsWith(siteRoot.pathname) &&
      localPage
      ? url.href
      : pageHref(fallback);
  } catch {
    return pageHref(fallback);
  }
}

// Construye acceso seguro
function loginHref() {
  const next =
    page === "home" ? pageHref("index.html") + location.search : location.href;
  return `${pageHref("iniciar_sesion.html")}?next=${encodeURIComponent(next)}`;
}

// Conserva la página actual, con sus datos, al entrar o crear la cuenta
function updateLoginLinks() {
  $$("[data-login-link]").forEach((el) => (el.href = loginHref()));
  $$("[data-register-link]").forEach(
    (el) =>
      (el.href = loginHref().replace(
        "iniciar_sesion.html",
        "registrarse.html",
      )),
  );
}

// Actualiza el menú personal
function updateSessionUI() {
  const user = session.usuario;
  $$("[data-admin-link]").forEach((el) => (el.hidden = user?.rol !== "ADMIN"));
  $$("[data-history-link]").forEach((el) => (el.hidden = !user));
  const account = $("[data-account-link]");
  if (account) {
    account.href = user ? pageHref("mi_perfil.html") : loginHref();
    $("span", account).textContent = user ? "Mi cuenta" : "Iniciar sesión";
  }
  document.documentElement.classList.remove("auth-pending");
  if ($("#auth-gate")) $("#auth-gate").hidden = Boolean(user);
  $$("[data-session-only]").forEach((el) => (el.hidden = !user));
  updateLoginLinks();
  if (query.get("next") && ["login", "register"].includes(page))
    $$(".auth-foot a").forEach(
      (el) => (el.href += `?next=${encodeURIComponent(safeNext())}`),
    );
  $$("[data-profile]").forEach(
    (input) =>
      (input.value =
        user?.[input.dataset.profile] || "Inicia sesión para completar"),
  );
}

// Valida cédulas ecuatorianas
function validCedula(value) {
  if (
    !/^[0-9]{10}$/.test(value) ||
    +value.slice(0, 2) < 1 ||
    +value.slice(0, 2) > 24 ||
    +value[2] > 5
  )
    return false;
  const sum = [...value.slice(0, 9)].reduce((total, digit, index) => {
    let n = +digit * (index % 2 === 0 ? 2 : 1);
    return total + (n > 9 ? n - 9 : n);
  }, 0);
  return (10 - (sum % 10)) % 10 === +value[9];
}
$$("[data-cedula]").forEach((input) => {
  input.addEventListener("input", () => {
    input.setCustomValidity("");
    input.removeAttribute("aria-invalid");
  });
  input.addEventListener("change", () => {
    const invalid = input.value && !validCedula(input.value);
    input.setCustomValidity(
      invalid ? "Revisa la cédula ecuatoriana de 10 dígitos." : "",
    );
    input.setAttribute("aria-invalid", String(Boolean(invalid)));
  });
});
$$("[data-show-password]").forEach((button) =>
  button.addEventListener("click", () => {
    const input = document.getElementById(button.dataset.showPassword);
    const visible = input.type === "password";
    input.type = visible ? "text" : "password";
    button.setAttribute("aria-pressed", String(visible));
    button.setAttribute(
      "aria-label",
      visible ? "Ocultar contraseña" : "Mostrar contraseña",
    );
  }),
);
if (page === "register" || page === "reset") {
  const input = $("#password");
  if (input) input.autocomplete = "new-password";
}
const menu = $(".menu-toggle");
menu?.addEventListener("click", () => {
  const expanded = menu.getAttribute("aria-expanded") !== "true";
  menu.setAttribute("aria-expanded", String(expanded));
  menu.setAttribute("aria-label", expanded ? "Cerrar menú" : "Abrir menú");
  $("#main-nav").classList.toggle("open", expanded);
});
document.addEventListener("keydown", (event) => {
  if (
    event.key === "Escape" &&
    menu?.getAttribute("aria-expanded") === "true"
  ) {
    menu.click();
    menu.focus();
  }
});
$$("[data-print]").forEach((button) =>
  button.addEventListener("click", () => window.print()),
);

// Lee datos del formulario
function formData(form) {
  const data = Object.fromEntries(new FormData(form));
  $$("input[type=checkbox]", form).forEach(
    (input) => (data[input.name] = input.checked),
  );
  return data;
}

// Conecta formularios con acciones
function bindForm(id, action) {
  const form = $(id);
  if (!form) return;
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearMessage();
    if (form.dataset.busy === "true") return;
    const submit = event.submitter || $("[type=submit]", form);
    const label = submit.innerHTML;
    form.dataset.busy = "true";
    submit.disabled = true;
    submit.textContent = "Procesando…";
    let outcome;
    try {
      await boot;
      outcome = await action(formData(form), form, event.submitter);
    } catch (error) {
      showMessage(error.message);
      if (error.status === 401 && $("#auth-gate"))
        $("#auth-gate").hidden = false;
    } finally {
      form.dataset.busy = "false";
      submit.disabled = form.dataset.locked === "true" || submit.hidden;
      submit.innerHTML = outcome?.submitLabel || label;
      if (form.id === "payment-form") renderPaymentMethod();
    }
  });
}

// Exige una sesion activa
function needUser() {
  if (!session.usuario) {
    const error = new Error(
      "Primero inicia sesión o crea tu cuenta para continuar.",
    );
    error.status = 401;
    throw error;
  }
}

// Abre el paso de pago
function goPayment(result) {
  location.href = `${pageHref("pagos.html")}?orden=${encodeURIComponent(result.id)}`;
}

bindForm("#login-form", async (data) => {
  session = await api("/auth/login", data);
  location.href = safeNext();
});
bindForm("#register-form", async (data) => {
  session = await api("/auth/register", data);
  location.href = safeNext("mi_perfil.html");
});
bindForm("#forgot-form", async (data) => {
  const result = await api("/auth/forgot", data);
  showMessage(result.message, "success");
});
bindForm("#reset-form", async (data) => {
  data.token = new URLSearchParams(location.hash.slice(1)).get("token") || "";
  const result = await api("/auth/reset", data);
  showMessage(result.message, "success");
  $("#reset-form").hidden = true;
  history.replaceState(null, "", location.pathname);
});
bindForm("#profile-form", async (data) => {
  needUser();
  const result = await api("/profile", data);
  session = await api("/session");
  updateSessionUI();
  $("#password_actual").value = "";
  fillProfile();
  showMessage(result.message, "success");
});
$$("[data-logout]").forEach((button) =>
  button.addEventListener("click", async () => {
    try {
      await api("/auth/logout", {});
      location.href = pageHref("index.html");
    } catch (error) {
      showMessage(error.message);
    }
  }),
);
bindForm("#reservation-form", async (data) => {
  needUser();
  if (!data.hora)
    throw new Error("Selecciona una hora disponible antes de continuar.");
  goPayment(await api("/reservations", data));
});
bindForm("#tournament-form", async (data) => {
  needUser();
  const result = await api("/tournaments", data);
  const destination = result.gratuita ? "confirmacion.html" : "informacion_torneos_pago.html";
  location.href = `${pageHref(destination)}?orden=${encodeURIComponent(result.id)}`;
});
bindForm("#school-form", async (data) => {
  needUser();
  data.cedula = data.cedula_alumno;
  goPayment(await api("/school", data));
});
bindForm("#payment-form", async (data) => {
  needUser();
  if (!currentOrder)
    throw new Error("Abre el pago desde una operación de Mi actividad.");
  const result = await api(`/orders/${currentOrder.id}/pay`, data);
  location.href = `${pageHref("confirmacion.html")}?orden=${encodeURIComponent(result.id)}`;
});
bindForm("#player-form", async (data) => {
  needUser();
  const error = checkPlayer(true);
  if (error) {
    error.focus();
    return {};
  }
  const editing = Boolean(data.jugador_id);
  if (playerPhoto !== null) data.foto = playerPhoto.split(",")[1] || "";
  try {
    await api(`/teams/${teamData.id}/${editing ? "update" : "players"}`, data);
  } catch (failure) {
    if (failure.status === 401) throw failure;
    playerStatus(failure.message, "error");
    return {};
  }
  const name = data.nombre.trim();
  await loadTeam();
  selectPlayer(null, data.cedula);
  playerStatus(editing ? `Datos de ${name} corregidos.` : `${name} ya está en el equipo.`, "good");
  if (!editing && !$("#nombre").disabled) $("#nombre").focus();
  return { submitLabel: esc($("#player-submit").dataset.label) };
});
bindForm("#report-filter", async (data) => {
  await loadReports(data);
});

// Resume la reserva elegida
function reservationSummary() {
  if (!catalog || !$("#reservation-form")) return;
  const court = catalog.canchas.find(
    (c) => String(c.id) === $("#cancha_id").value,
  );
  const type = $("#tipo_evento").value;
  const rate = reservationRate(court, type, $("#fecha").value);
  const promoNote = $("#reservation-promo-note");
  if (promoNote) {
    const promo = hourlyPromoFor($("#fecha").value);
    promoNote.hidden = !hourlyPromoApplies($("#fecha").value, type);
    if (!promoNote.hidden) promoNote.textContent = `Promoción aplicada: ${money(promo.tarifa_hora)} por hora.`;
  }
  const hour = $("input[name=hora]:checked")?.value;
  $("#summary-total").textContent = money(
    Number(rate) * Number($("#horas").value),
  );
  $("#summary-details").innerHTML = detailList([
    ["Servicio", events[type]],
    ["Día", dates($("#fecha").value)],
    ["Hora", hour || "Por seleccionar"],
    ["Duración", `${$("#horas").value} h`],
    ["Tarifa por hora", money(rate)],
  ]);
  $("#inline-total").textContent = $("#summary-total").textContent;
  $("#inline-summary").textContent = `${dates($("#fecha").value)}, ${hour || "elige la hora"}, ${$("#horas").value} h`;
  // La selección queda en la dirección para recuperarla después de iniciar sesión.
  const url = new URL(location.href);
  url.searchParams.set("tipo", type);
  url.searchParams.set("fecha", $("#fecha").value);
  url.searchParams.set("horas", $("#horas").value);
  if (hour) url.searchParams.set("hora", hour);
  else url.searchParams.delete("hora");
  history.replaceState(null, "", url);
  updateLoginLinks();
}

// Hora elegida antes de iniciar sesión; solo se recupera una vez y si sigue libre
let requestedHour = query.get("hora");

// Carga horarios disponibles
async function loadSlots() {
  if (!$("#fecha")?.value) return;
  const request = ++availabilityRequest;
  $("#time-slots").replaceChildren();
  $("#availability-status").textContent = "Consultando horarios…";
  reservationSummary();
  try {
    const slots = await api(
      `/availability?fecha=${encodeURIComponent($("#fecha").value)}&cancha=${$("#cancha_id").value}&horas=${$("#horas").value}`,
    );
    if (request !== availabilityRequest) return;
    $("#time-slots").innerHTML = slots.horarios
      .map(
        (slot) =>
          `<label class="slot"><input type="radio" name="hora" value="${esc(slot.hora)}" ${slot.disponible ? "required" : "disabled"} aria-label="${esc(slot.hora)} ${slot.disponible ? "disponible" : "no disponible"}"><span>${esc(slot.hora)}<small>${slot.disponible ? "Disponible" : "No disponible"}</small></span></label>`,
      )
      .join("");
    const count = slots.horarios.filter((slot) => slot.disponible).length;
    $("#availability-status").textContent = count
      ? `${count} horarios disponibles para la duración elegida.`
      : "No hay horarios disponibles. Prueba otro día o una duración menor.";
    $$("input[name=hora]").forEach((input) => {
      input.addEventListener("change", reservationSummary);
      if (input.value === requestedHour && !input.disabled) input.checked = true;
    });
    requestedHour = null;
    reservationSummary();
  } catch (error) {
    if (request === availabilityRequest)
      $("#availability-status").textContent = error.message;
  }
}

// Calcula la duración elegida
function reservationDuration() {
  const birthday = $("#tipo_evento").value === "CUMPLEANOS";
  const duration = $("#horas");
  const previous = duration.value;
  duration.replaceChildren();
  const choices = birthday ? [3] : [1, 2, 3, 4, 5, 6];
  choices.forEach((hours) => {
    const option = document.createElement("option");
    option.value = String(hours);
    option.textContent = `${hours} ${hours === 1 ? "hora" : "horas"}`;
    duration.append(option);
  });
  duration.value = birthday ? "3" : (previous || "1");
  $("#duration-help").textContent = birthday
    ? "Paquete de 3 horas. Incluye decoración, parqueadero y servicio de bar. El consumo del bar se paga aparte."
    : "Elige de 1 a 6 horas consecutivas. Contamos con parqueadero y servicio de bar; el consumo se paga aparte.";
}

// Prepara el formulario reserva
function initReservation() {
  if (!catalog) return;
  $("#cancha_id").innerHTML = catalog.canchas
    .map((c) => `<option value="${c.id}">${esc(c.nombre)}</option>`)
    .join("");
  if (events[query.get("tipo")]) $("#tipo_evento").value = query.get("tipo");
  $("#fecha").min = catalog.hoy;
  $("#fecha").max = catalog.limite;
  const requestedDate = query.get("fecha");
  $("#fecha").value = requestedDate && requestedDate >= catalog.hoy && requestedDate <= catalog.limite
    ? requestedDate : catalog.hoy;
  if (/^[1-6]$/.test(query.get("horas") || "")) $("#horas").value = query.get("horas");
  ["fecha", "cancha_id", "horas"].forEach((name) =>
    $(`#${name}`).addEventListener("change", loadSlots),
  );
  $("#tipo_evento").addEventListener("change", () => {
    reservationDuration();
    loadSlots();
  });
  reservationDuration();
  reservationSummary();
  return loadSlots();
}

// Resume la inscripción deportiva
function tournamentSummary() {
  const tournament = catalog?.torneos.find(
    (t) => String(t.id) === $("#torneo_id").value,
  );
  $("#summary-total").textContent = tournament
    ? Number(tournament.costo) === 0 ? "Sin costo" : money(tournament.costo)
    : "—";
  if ($("#tournament-submit-label")) {
    $("#tournament-submit-label").textContent = tournament && Number(tournament.costo) === 0
      ? "Confirmar inscripción sin costo"
      : "Revisar inscripción";
  }
  $("#summary-details").innerHTML = tournament
    ? detailList([
        ["Torneo", tournament.nombre],
        ["Inicio", dates(tournament.fecha_inicio)],
        ["Cupos disponibles", tournament.disponibles],
        ["Jugadores por equipo", `Hasta ${tournament.max_jugadores}`],
      ])
    : '<p class="small-text muted">No hay torneos abiertos.</p>';
}

// Carga los torneos abiertos
function initTournaments() {
  if (!catalog) return;
  const open = catalog.torneos.filter(
    (t) =>
      t.abierto && t.fecha_inicio > catalog.hoy && Number(t.disponibles) > 0 &&
      (!t.inscripcion_desde || t.inscripcion_desde <= catalog.hoy) &&
      (!t.inscripcion_hasta || t.inscripcion_hasta >= catalog.hoy),
  );
  if ($("#torneo_id")) {
    $("#torneo_id").innerHTML =
      open
        .map((t) => `<option value="${t.id}">${esc(t.nombre)}</option>`)
        .join("") || '<option value="">Sin torneos disponibles</option>';
    const selected = open.find((t) => String(t.id) === query.get("torneo"));
    if (selected) $("#torneo_id").value = String(selected.id);
    $("#torneo_id").addEventListener("change", tournamentSummary);
    tournamentSummary();
    const form = $("#tournament-form");
    if (form) {
      form.dataset.locked = String(!open.length);
      form.querySelector("button[type=submit]").disabled = !open.length;
    }
  }
  const t = catalog.torneos.find(
    (item) => item.nombre === "Copa Castell · Mundial de Campeones",
  );
  if (t && $("#tournament-name")) {
    $("#tournament-name").textContent = t.nombre;
    $("#tournament-date").textContent = `Inicio: ${dates(t.fecha_inicio)}`;
    $("#tournament-price").textContent = `${money(t.costo)} / equipo`;
    $("#tournament-status").textContent = open.some((o) => o.id === t.id)
      ? `${t.disponibles} cupos disponibles`
      : t.fecha_inicio <= catalog.hoy
        ? "En juego · Inscripciones cerradas"
        : "Inscripciones cerradas";
  }
  if ($("#pasochoa-next-status")) {
    const next = catalog.torneos.find(
      (item) => item.nombre === "Pasochoa Cup · Sexta edición",
    );
    const available = next && open.some((item) => item.id === next.id);
    $("#pasochoa-next-link").hidden = !available;
    if (next) {
      $("#pasochoa-next-date").textContent = dates(next.fecha_inicio);
      $("#pasochoa-next-price").textContent = `${money(next.costo)} por equipo`;
      $("#pasochoa-next-capacity").textContent = `${next.cupos} equipos`;
      $("#pasochoa-next-players").textContent = `Hasta ${next.max_jugadores} jugadores`;
      $("#pasochoa-next-status").textContent = available
        ? `Inscripciones abiertas · ${next.disponibles} cupos disponibles`
        : !next.abierto || next.fecha_inicio <= catalog.hoy || (next.inscripcion_hasta && catalog.hoy > next.inscripcion_hasta)
          ? "Inscripciones cerradas"
          : next.inscripcion_desde && catalog.hoy < next.inscripcion_desde
            ? `Inscripciones del ${dates(next.inscripcion_desde)} al ${dates(next.inscripcion_hasta)}`
          : "Cupos completos";
      if (available) {
        $("#pasochoa-next-link").href = `${pageHref("pagos_torneos.html")}?torneo=${next.id}`;
      }
    } else {
      $("#pasochoa-next-status").textContent = "Inscripciones aún no disponibles";
    }
  }
  if ($("#league-fem-status")) {
    const women = catalog.torneos.find(
      (item) => item.nombre === "League Castell Femenino 2027",
    );
    const available = women && open.some((item) => item.id === women.id);
    $("#league-fem-link").hidden = !available;
    if (available) {
      $("#league-fem-link").href = `${pageHref("pagos_torneos.html")}?torneo=${women.id}`;
      $("#league-fem-status").textContent = "Inscripciones abiertas y gratuitas";
    } else if (women) {
      $("#league-fem-status").textContent = Number(women.disponibles) <= 0
        ? "Cupos completos"
        : "Inscripciones cerradas";
    }
  }
  if ($("#navidad-status")) {
    const christmas = catalog.torneos.find(
      (item) => item.nombre === "Cuadrangular Navideño 2026",
    );
    const available = christmas && open.some((item) => item.id === christmas.id);
    const registerLink = $("#navidad-register-link");
    if (christmas && available) {
      registerLink.href = pageHref("pagos_torneos.html") + "?torneo=" + christmas.id;
      registerLink.removeAttribute("aria-disabled");
      $("#navidad-status").textContent = "Inscripciones abiertas";
      $("#navidad-capacity").textContent = christmas.disponibles + " " +
        (Number(christmas.disponibles) === 1 ? "cupo disponible" : "cupos disponibles") +
        (Number(christmas.costo) === 0
          ? " · Inscripción gratuita"
          : " · Inscripción $" + Number(christmas.costo).toFixed(0));
    } else {
      registerLink.setAttribute("aria-disabled", "true");
      registerLink.removeAttribute("href");
      $("#navidad-status").textContent = christmas && Number(christmas.disponibles) <= 0
        ? "Cupos completos"
        : "Inscripciones cerradas";
      $("#navidad-capacity").textContent = "Consulta por WhatsApp para recibir información.";
    }
  }
}

// Busca el horario escolar
function schoolSchedule() {
  const group = $("#categoria").value;
  const schedule =
    catalog?.horarios_chaca.filter((h) => h.categoria === group) || [];
  $("#horario_id").innerHTML =
    '<option value="">Selecciona un horario</option>' +
    schedule
      .map(
        (h) =>
          `<option value="${h.id}">${esc(h.dias)} · ${esc(h.inicio.slice(0, 5))}–${esc(h.fin.slice(0, 5))}</option>`,
      )
      .join("");
}

// Prepara la inscripción escolar
function initSchool() {
  $("#summary-total").textContent = money(catalog.inscripcion_chaca || 65);
  $("#categoria").addEventListener("change", schoolSchedule);
  $("#nacimiento").max = catalog.hoy;
  $("#nacimiento").addEventListener("change", () => {
    if (!$("#nacimiento").value) return;
    const birth = $("#nacimiento").value.split("-").map(Number),
      today = catalog.hoy.split("-").map(Number);
    const age =
      today[0] -
      birth[0] -
      (today[1] < birth[1] || (today[1] === birth[1] && today[2] < birth[2])
        ? 1
        : 0);
    if (age >= 4 && age < 18) {
      const category = `Sub-${2 * (Math.floor(age / 2) + 1)}`;
      $("#categoria").value = category;
      $("#age-hint").textContent =
        `Edad de ingreso: ${age} años. Categoría correspondiente: ${category}.`;
    } else {
      $("#categoria").value = "";
      $("#age-hint").textContent = "La escuela admite alumnos de 4 a 17 años.";
    }
    schoolSchedule();
  });
  schoolSchedule();
}

// Ordena detalles visibles
function orderPairs(order) {
  const pairs = [
    ["Servicio", kinds[order.tipo]],
    ["Detalle", order.descripcion],
    ["Estado", order.estado === "PAGADA" ? "Confirmado" : "Pendiente de pago"],
  ];
  if (order.referencia_transferencia) pairs.push(["Referencia enviada", order.referencia_transferencia]);
  if (order.motivo_rechazo_transferencia) pairs.push(["Transferencia rechazada", order.motivo_rechazo_transferencia]);
  if (order.reserva)
    pairs.push(
      ["Modalidad", events[order.reserva.tipo_evento]],
      ["Fecha", dates(order.reserva.inicio)],
      [
        "Horario",
        `${times(order.reserva.inicio)} – ${times(order.reserva.fin)}`,
      ],
    );
  if (order.equipo) pairs.push(["Equipo", order.equipo.nombre]);
  if (order.escuela)
    pairs.push(
      ["Alumno", order.escuela.alumno],
      ["Categoría", order.escuela.categoria],
      [
        "Entrenamiento",
        `${order.escuela.dias}, ${order.escuela.inicio.slice(0, 5)}–${order.escuela.fin.slice(0, 5)}`,
      ],
      ["Período", dates(order.escuela.periodo)],
    );
  return pairs;
}

// Carga la operación actual
async function loadOrder() {
  needUser();
  const id = query.get("orden");
  if (!id)
    throw new Error(
      "No seleccionaste una operación. Abre una reserva o inscripción desde Mi actividad.",
    );
  currentOrder = await api(`/orders/${encodeURIComponent(id)}`);
  const pairs = orderPairs(currentOrder);
  if ($("#summary-total"))
    $("#summary-total").textContent = money(currentOrder.monto);
  if ($("#summary-details"))
    $("#summary-details").innerHTML = detailList(pairs);
  if ($("#order-details")) $("#order-details").innerHTML = detailList(pairs);
  if ($("#continue-payment"))
    $("#continue-payment").href =
      `${pageHref("pagos.html")}?orden=${encodeURIComponent(currentOrder.id)}`;
  if (page === "payment" && currentOrder.estado === "PAGADA") {
    location.replace(
      `${pageHref("confirmacion.html")}?orden=${currentOrder.id}`,
    );
    return;
  }
  if (page === "payment") {
    if (["EFECTIVO", "TRANSFERENCIA"].includes(currentOrder.metodo_previsto))
      $(`input[name="metodo"][value="${currentOrder.metodo_previsto}"]`).checked = true;
    $("#referencia_transferencia").value = currentOrder.referencia_transferencia || "";
    const paymentDescription = $("#payment-description-example");
    if (paymentDescription) {
      paymentDescription.textContent =
        currentOrder.tipo === "TORNEO" && currentOrder.equipo?.nombre
          ? `INSCRIPCIÓN DEL EQUIPO ${currentOrder.equipo.nombre.toUpperCase()}`
          : `PAGO DE ${currentOrder.descripcion.toUpperCase()}`;
    }
    renderPaymentMethod();
  }
  if (page === "confirmation") {
    if (currentOrder.estado === "PENDIENTE" && ["EFECTIVO", "TRANSFERENCIA"].includes(currentOrder.metodo_previsto)) {
      const transfer = currentOrder.metodo_previsto === "TRANSFERENCIA";
      $(".success-seal").innerHTML = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 6v6l4 2" /></svg>';
      $("#confirmation-eyebrow").textContent = transfer ? "TRANSFERENCIA EN REVISIÓN" : "PAGO PRESENCIAL";
      $("#confirmation-title").textContent = transfer ? "Tu transferencia está pendiente de revisión" : "Tu pago en cancha está pendiente";
      $("#confirmation-description").textContent =
        transfer ? "Recibimos tu referencia. La administración debe comprobar el abono antes de confirmar tu reserva o inscripción."
        : "Elegiste pagar en efectivo al acercarte a Arena Castell. Todavía no se ha recibido ni registrado un pago.";
      $("#confirmation-notice").className = "notice warning";
      $("#confirmation-mail").textContent =
        "Contacta a la cancha para coordinar la revisión. La reserva o el cupo siguen sujetos a disponibilidad hasta que el administrador confirme el pago. El comprobante y el correo se generan después de aprobarlo.";
      $("#receipt-kind").textContent = "SOLICITUD PENDIENTE · NO ES UN COMPROBANTE DE PAGO";
      $("#receipt-details").innerHTML = detailList([
        ["Titular", session.usuario.nombre], ...pairs,
        ["Método elegido", methods[currentOrder.metodo_previsto]],
      ]) + `<div class="total"><span>Importe pendiente</span><strong>${esc(money(currentOrder.monto))}</strong></div>`;
      $("[data-print]").hidden = true;
      $("#change-payment").href = `${pageHref("pagos.html")}?orden=${encodeURIComponent(currentOrder.id)}`;
      $("#change-payment").hidden = false;
      $("#cash-contact").hidden = false;
      $("#confirmation-content").hidden = false;
      return;
    }
    if (currentOrder.estado !== "PAGADA")
      throw new Error(
        "Esta operación todavía no está pagada. Complétala desde Mi actividad para obtener el comprobante.",
      );
    const title = {
      RESERVA: "¡Gracias por tu reserva!",
      TORNEO: "¡Tu equipo ya está inscrito!",
      ESCUELA: "¡Bienvenido a Súper Chaca!",
      MENSUALIDAD: "¡Gracias por tu mensualidad!",
    }[currentOrder.tipo];
    const freeTournament = currentOrder.tipo === "TORNEO" && Number(currentOrder.monto) === 0;
    $("#confirmation-title").textContent = title;
    $("#confirmation-description").textContent =
      currentOrder.tipo === "TORNEO"
        ? "Falta un paso: registra a cada integrante con su cédula y su dorsal."
        : "Tu pago quedó registrado. Encontrarás todos los detalles en tu cuenta.";
    const mail = currentOrder.correo;
    $("#confirmation-mail").textContent =
      freeTournament
        ? "La inscripción quedó confirmada sin cobro. Puedes volver a tu equipo cuando quieras desde Mi actividad."
        : mail?.estado_envio === "ENVIADO"
        ? `Enviamos la confirmación y el comprobante a ${mail.destinatario}. Revisa también spam. Puedes consultarlos en Mi actividad.`
        : mail?.estado_envio === "PENDIENTE"
          ? `Tu confirmación está pendiente de envío a ${mail.destinatario}. La información y el comprobante ya están disponibles en Mi actividad.`
          : "La información y el comprobante están disponibles en Mi actividad. Si necesitas ayuda con el correo, comunícate con Arena Castell.";
    if (currentOrder.tipo === "TORNEO" && currentOrder.equipo?.id) {
      $("#confirmation-team").href = `${pageHref("mi_equipo.html")}?equipo=${currentOrder.equipo.id}`;
      $("#confirmation-team").hidden = false;
      $("#confirmation-activity").classList.add("secondary");
    }
    if (freeTournament) {
      $("#confirmation-eyebrow").textContent = "INSCRIPCIÓN CONFIRMADA";
      $("#receipt-kind").textContent = "CONSTANCIA DE INSCRIPCIÓN";
      $("#receipt-details").innerHTML =
        detailList([["Titular", session.usuario.nombre], ...pairs, ["Inscripción", "Sin costo"]]) +
        '<div class="total"><span>Total</span><strong>Sin costo</strong></div>';
    } else {
      $("#receipt-details").innerHTML =
        detailList([
          ["Titular", session.usuario.nombre],
          ...pairs,
          ["Método", methods[currentOrder.pago.metodo]],
          ["Fecha de pago", dates(currentOrder.pago.pagado_en)],
          ["Referencia", currentOrder.pago.referencia],
        ]) +
        `<div class="total"><span>Total registrado</span><strong>${esc(money(currentOrder.monto))}</strong></div>`;
    }
    $("#confirmation-content").hidden = false;
  }
}

// Muestra el método elegido
function renderPaymentMethod() {
  const method = $('input[name="metodo"]:checked')?.value;
  if (!$("#method-info")) return;
  $("#transfer-details").hidden = method !== "TRANSFERENCIA";
  $("#referencia_transferencia").required = method === "TRANSFERENCIA";
  $("#referencia_transferencia").disabled = method !== "TRANSFERENCIA";
  const descriptions = {
    TRANSFERENCIA: "Utiliza los datos bancarios mostrados abajo. Escribe la descripción indicada al transferir y luego envía el número de comprobante para que la administración revise el pago.",
    EFECTIVO: "Paga en efectivo al acercarte a la cancha. Tu solicitud seguirá pendiente y no bloqueará horarios ni cupos hasta registrar el cobro. Coordina tu llegada por WhatsApp antes del horario solicitado.",
  };
  $("#method-info").textContent = descriptions[method] || "Elige cómo deseas realizar el pago de tu operación.";
  if ($("#pay-button-label"))
    $("#pay-button-label").textContent = method === "EFECTIVO" ? "Elegir pago en cancha" : "Enviar a revisión";
}
$$("input[name=metodo]").forEach((input) => input.addEventListener("change", renderPaymentMethod));

// Completa el perfil guardado
function fillProfile() {
  const user = session.usuario;
  if (!user) return;
  ["nombre", "email", "cedula", "telefono"].forEach(
    (name) => ($(`#${name}`).value = user[name]),
  );
  $("#profile-name").textContent = user.nombre;
  $("#profile-email").textContent = user.email;
  $("#profile-initials").textContent = user.nombre
    .split(" ")
    .slice(0, 2)
    .map((n) => n[0])
    .join("")
    .toUpperCase();
}

// Tarjeta del equipo: logo, camisetas registradas y lo que falta
function teamCard(o) {
  const women = /femenin/i.test(o.torneo_nombre || "");
  const word = women ? "jugadora" : "jugador";
  const total = o.jugadores_registrados || 0;
  const limit = o.max_jugadores || 20;
  const days = Math.round((Date.parse(o.fecha_inicio) - Date.parse(catalog.hoy)) / 864e5);
  const open = days > 0;
  const link = `${pageHref("mi_equipo.html")}?equipo=${o.equipo_id}`;
  const numbers = o.dorsales || [];
  const shown = numbers.slice(0, 7);
  const photos = total - (o.fotos || 0);
  const missing = [
    o.logo_id ? "" : "el logo",
    photos > 0 ? `${photos} ${photos === 1 ? "foto" : "fotos"}` : "",
  ].filter(Boolean);
  const when = open
    ? `Empieza el ${dates(o.fecha_inicio)}, ${days === 1 ? "falta 1 día" : `faltan ${days} días`}`
    : `Empezó el ${dates(o.fecha_inicio)}`;
  return `<article class="mi-equipo${women ? " mi-equipo-femenino" : ""}">
    <div class="mi-equipo-cabeza">
      ${o.logo_id
        ? `<img class="mi-equipo-logo" src="${teamImage(o.equipo_id, o.logo_id)}" alt="Logo de ${esc(o.equipo_nombre)}" width="96" height="96" />`
        : `<span class="mi-equipo-logo mi-equipo-inicial" aria-hidden="true">${esc((o.equipo_nombre || "E").trim()[0].toLocaleUpperCase("es"))}</span>`}
      <div class="mi-equipo-datos">
        <p>${esc(o.torneo_nombre || o.descripcion)}</p>
        <h3>${esc(o.equipo_nombre || "Mi equipo")}</h3>
        <p class="mi-equipo-fecha">${esc(when)}</p>
      </div>
      <p class="mi-equipo-conteo"><strong>${esc(total)}</strong> de ${esc(limit)} ${word}${limit === 1 ? "" : women ? "s" : "es"}</p>
    </div>
    ${shown.length || open ? `<div class="mi-equipo-camisetas">
      ${shown.map((n) => `<span>${shirt(n)}</span>`).join("")}
      ${total > shown.length ? `<span class="mi-equipo-mas">y ${total - shown.length} más</span>` : ""}
      ${open && total < limit ? `<a class="percha-libre" href="${link}" aria-label="Agregar ${word}">${shirt("+")}</a>` : ""}
    </div>` : ""}
    <div class="mi-equipo-pie">
      <a class="btn" href="${link}">${open && total < limit ? `Agregar ${word}${women ? "s" : "es"}` : "Ver mi equipo"}</a>
      <a class="text-link" href="${pageHref("confirmacion.html")}?orden=${o.id}">Ver inscripción${Number(o.monto) === 0 ? " gratuita" : ` · ${esc(money(o.monto))}`}</a>
      ${open && total && missing.length ? `<p>Falta subir ${missing.join(" y ")}.</p>` : ""}
    </div>
  </article>`;
}

// Partes de la fecha de una reserva en hora de Ecuador
const bookingPart = (value, options) =>
  new Intl.DateTimeFormat("es-EC", { timeZone: "America/Guayaquil", ...options }).format(new Date(value));

// Fila de una operación: reserva, pago de la escuela o algo pendiente
function orderRow(o) {
  const paid = o.estado === "PAGADA";
  const method = paid ? "" : o.metodo_previsto;
  const free = Number(o.monto) === 0;
  const [state, action] = paid
    ? ["", free ? "Ver inscripción" : "Ver comprobante"]
    : method === "TRANSFERENCIA"
      ? ["Estamos revisando tu transferencia", "Ver revisión"]
      : method === "EFECTIVO"
        ? ["Paga en efectivo en la cancha", "Ver pago en cancha"]
        : o.motivo_rechazo_transferencia
          ? [`Transferencia rechazada: ${o.motivo_rechazo_transferencia}`, "Corregir el pago"]
          : ["Falta el pago", "Continuar al pago"];
  const href = `${pageHref(paid || method ? "confirmacion.html" : "pagos.html")}?orden=${o.id}`;
  const booking = o.tipo === "RESERVA" && o.reserva_inicio;
  const past = booking && new Date(o.reserva_fin) < new Date();
  const manual = o.descripcion.startsWith("Reserva manual");
  const title = booking && !manual
    ? { HORA: "Reserva de cancha", EVENTO: "Evento", CUMPLEANOS: "Cumpleaños" }[o.tipo_evento] || "Reserva de cancha"
    : o.tipo === "TORNEO" && o.equipo_nombre ? `${o.equipo_nombre}, ${o.torneo_nombre}` : o.descripcion;
  const hour = { hour: "numeric", minute: "2-digit" };
  const detail = booking
    ? `${bookingPart(o.reserva_inicio, { weekday: "long" })}, ${bookingPart(o.reserva_inicio, hour)} a ${bookingPart(o.reserva_fin, hour)}`
    : `${kinds[o.tipo]}, ${dates(o.creado_en)}`;
  const day = booking ? o.reserva_inicio : o.creado_en;
  return `<article class="movimiento${past ? " movimiento-pasado" : ""}${paid ? "" : " movimiento-pendiente"}">
    <p class="movimiento-dia" aria-hidden="true"><strong>${esc(bookingPart(day, { day: "numeric" }))}</strong>${esc(bookingPart(day, { month: "short" }).replace(".", ""))}</p>
    <div class="movimiento-datos">
      <h3>${esc(title)}</h3>
      <p>${booking ? `<span class="solo-lectores">${esc(dates(day))}, </span>` : ""}${esc(detail)}${past ? ". Ya se jugó" : ""}</p>
      ${state ? `<p class="movimiento-estado">${esc(state)}</p>` : ""}
    </div>
    <div class="movimiento-pago">
      <strong>${free ? "Sin costo" : esc(money(o.monto))}</strong>
      <a class="${paid || method ? "text-link" : "btn"}" href="${href}">${action}</a>
    </div>
  </article>`;
}

// Alumno de la escuela con su mensualidad
function studentCard(sc) {
  const active = sc.estado_visible === "ACTIVA";
  const month = (value) => bookingPart(`${value.slice(0, 7)}-15T12:00:00-05:00`, { month: "long", year: "numeric" });
  const status = active
    ? sc.mes_actual_pagado ? "Mes actual pagado" : "Mes actual pendiente"
    : sc.estado_visible === "RETIRADO" ? "Retirado" : sc.estado_visible === "PENDIENTE" ? "Falta el pago inicial" : "";
  return `<article class="alumno">
    <div>
      <h3>${esc(sc.alumno)}</h3>
      <p>${esc(sc.categoria)}${sc.ultimo_periodo ? `. Último mes pagado: ${esc(month(sc.ultimo_periodo))}` : ""}</p>
      ${status ? `<p class="alumno-estado" data-tipo="${active && sc.mes_actual_pagado ? "good" : ""}">${status}</p>` : ""}
      ${sc.estado_visible === "RETIRADO" ? "<p>Sus pagos anteriores se conservan.</p>" : ""}
    </div>
    ${active ? `<form method="post" data-renew="${sc.id}">
      <div class="field"><label for="period-${sc.id}">Mes a pagar</label><input id="period-${sc.id}" name="periodo" type="month" value="${catalog.hoy.slice(0, 7)}" min="${sc.fecha_inscripcion.slice(0, 7)}" max="${nextMonth(catalog.hoy)}" required></div>
      <button type="submit" class="btn${sc.mes_actual_pagado ? " secondary" : ""}">Pagar ${esc(priceLabel(catalog.mensualidad || 30))}</button>
    </form>` : ""}
  </article>`;
}

// Muestra las secciones del filtro elegido
function renderHistory(filter = "TODOS") {
  const kind = (o) => (o.tipo === "MENSUALIDAD" ? "ESCUELA" : o.tipo);
  const pending = historyData.ordenes.filter(
    (o) => o.estado !== "PAGADA" && (filter === "TODOS" || kind(o) === filter),
  );
  $("#activity-pending").hidden = !pending.length;
  $("#pending-list").innerHTML = pending.map(orderRow).join("");
  $$("[data-section]").forEach((section) => {
    section.hidden = filter !== "TODOS" && section.dataset.section !== filter;
  });
}

// Carga la actividad personal
async function loadHistory() {
  if (!session.usuario) {
    $("#activity-loading").hidden = true;
    $(".actividad-filtros").hidden = true;
    $(".actividad-avisos").hidden = true;
  }
  needUser();
  historyData = await api("/history");
  $("#activity-loading").hidden = true;
  $("#activity-greeting").textContent = `Hola, ${session.usuario.nombre.split(" ")[0]}. Aquí están tus equipos, reservas y pagos.`;
  const paid = historyData.ordenes.filter((o) => o.estado === "PAGADA");
  const teams = paid.filter((o) => o.tipo === "TORNEO");
  const now = new Date();
  const next = (o) => o.reserva_fin && new Date(o.reserva_fin) >= now;
  const bookings = paid.filter((o) => o.tipo === "RESERVA").sort((a, b) =>
    next(a) !== next(b)
      ? next(a) ? -1 : 1
      : (new Date(a.reserva_inicio) - new Date(b.reserva_inicio)) * (next(a) ? 1 : -1));
  const fees = paid.filter((o) => ["ESCUELA", "MENSUALIDAD"].includes(o.tipo));
  // Muestra las primeras filas y guarda el resto en un desplegable
  const rows = (items, label) =>
    items.slice(0, 4).map(orderRow).join("") +
    (items.length > 4 ? `<details class="actividad-mas"><summary>${label} (${items.length - 4})</summary>${items.slice(4).map(orderRow).join("")}</details>` : "");
  $("#team-list").innerHTML = teams.length
    ? teams.map((o) => (o.equipo_id ? teamCard(o) : orderRow(o))).join("")
    : '<p class="actividad-vacio">Todavía no tienes un equipo confirmado.</p>';
  $("#booking-list").innerHTML = bookings.length
    ? rows(bookings, "Ver las demás reservas")
    : '<p class="actividad-vacio">Todavía no tienes reservas confirmadas.</p>';
  $("#school-list").innerHTML = historyData.escuela.length
    ? historyData.escuela.map(studentCard).join("") +
      (fees.length ? `<details class="actividad-mas"><summary>Ver pagos de la escuela (${fees.length})</summary>${fees.map(orderRow).join("")}</details>` : "")
    : `<p class="actividad-vacio">Todavía no tienes alumnos inscritos. La inscripción cuesta $65 e incluye el primer mes; después son ${esc(priceLabel(catalog.mensualidad || 30))} al mes.</p>`;
  renderHistory();
  $$("[data-filter]").forEach((button) =>
    button.addEventListener("click", () => {
      $$("[data-filter]").forEach((b) =>
        b.setAttribute("aria-pressed", String(b === button)),
      );
      renderHistory(button.dataset.filter);
    }),
  );
  $$("[data-renew]").forEach((form) =>
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = $("button", form);
      button.disabled = true;
      try {
        goPayment(
          await api(`/school/${form.dataset.renew}/renew`, formData(form)),
        );
      } catch (error) {
        showMessage(error.message);
      } finally {
        button.disabled = false;
      }
    }),
  );
  const mails = historyData.correos.map(
    (mail) =>
      `<details class="aviso"><summary><strong>${esc(mail.asunto)}</strong><span>${esc(dates(mail.creado_en))}${mail.estado_envio === "ENVIADO" ? ", enviado a tu correo" : ""}</span></summary><p>${esc(mail.cuerpo)}</p></details>`,
  );
  $("#mail-list").innerHTML = mails.length
    ? mails.slice(0, 5).join("") +
      (mails.length > 5 ? `<details class="actividad-mas"><summary>Ver avisos anteriores (${mails.length - 5})</summary>${mails.slice(5).join("")}</details>` : "")
    : '<p class="actividad-vacio">Aquí verás la confirmación de tus reservas, inscripciones y pagos.</p>';
}

// Calcula el siguiente período
function nextMonth(day) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + 1);
  return d.toISOString().slice(0, 7);
}

// Plantel del equipo: una camiseta por cupo
let teamData = null;
let playerWord = "jugador";
let playerPhoto = null; // null = sin cambios, "" = quitar, "data:…" = foto nueva

const teamImage = (teamId, imageId) => `/api/teams/${teamId}/images/${imageId}`;

// Reduce la imagen en el propio teléfono: una foto de varios MB sale de unos 100 KB
async function shrinkImage(file, maxWidth, maxHeight, crop) {
  if (!file.type.startsWith("image/") || file.size > 40e6)
    throw new Error("Elige una imagen JPG, PNG o WebP.");
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("No pudimos abrir esa imagen. Prueba con otra en JPG o PNG.");
  }
  const canvas = document.createElement("canvas");
  let { width, height } = bitmap;
  let x = 0;
  let y = 0;
  if (crop) {
    const ratio = maxWidth / maxHeight;
    if (width / height > ratio) {
      width = height * ratio;
      x = (bitmap.width - width) / 2;
    } else {
      height = width / ratio;
      y = (bitmap.height - height) * 0.35;
    }
  }
  const scale = Math.min(1, maxWidth / width, maxHeight / height);
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d");
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, x, y, width, height, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return crop ? canvas.toDataURL("image/jpeg", 0.85) : canvas.toDataURL("image/png");
}

const cameraIcon = '<svg class="icono-foto" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.4" /></svg>';

// Muestra la foto elegida, la guardada o el espacio para agregarla
function renderPlayerPhoto(player) {
  const source = playerPhoto || (playerPhoto === null && player?.foto_id ? teamImage(teamData.id, player.foto_id) : "");
  $("#player-photo").innerHTML = source
    ? `<img src="${esc(source)}" alt="${player ? `Foto de ${esc(player.nombre)}` : "Foto elegida"}" />`
    : `${cameraIcon}<span>Agregar foto</span>`;
  $("#player-photo-label").textContent = source ? "Cambiar foto" : "Subir desde tu teléfono o computadora";
  $("#player-photo-remove").hidden = !source || $("#player-photo-file").disabled;
}

// Apellido que va en la espalda: el primero de los dos apellidos
function shirtName(fullName) {
  const words = String(fullName || "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "";
  let index = words.length < 3 ? words.length - 1 : words.length - 2;
  while (/^(de|del|la|las|los)$/i.test(words[index]) && index < words.length - 1) index++;
  return words[index].slice(0, 12).toLocaleUpperCase("es");
}

// Camiseta vista de espalda
function shirt(number, name = "") {
  const size = name.length > 9 ? 9.5 : name.length > 7 ? 11 : 13;
  return `<svg class="camiseta" viewBox="0 0 120 124" aria-hidden="true" focusable="false">
    <path class="camiseta-tela" d="M42 7 14 19 2 49l19 9 6-12v70a5 5 0 0 0 5 5h56a5 5 0 0 0 5-5V46l6 12 19-9-12-30L78 7c-4 8-32 8-36 0Z" />
    <path class="camiseta-borde" d="M42 7c4 8 32 8 36 0M4 44l19 9M116 44l-19 9M27 112h66" />
    ${name ? `<text class="camiseta-nombre" x="60" y="42" font-size="${size}">${esc(name)}</text>` : ""}
    <text class="camiseta-numero" x="60" y="${name ? 92 : 86}" font-size="${name ? 48 : 52}">${esc(number)}</text>
  </svg>`;
}

function playerStatus(text, type = "") {
  const status = $("#player-status");
  status.textContent = text;
  status.dataset.tipo = type;
}

// Revisa cada dato mientras se escribe; con "all" exige que estén completos
function checkPlayer(all = false) {
  const id = $("#jugador_id").value;
  const others = teamData.jugadores.filter((p) => String(p.id) !== id);
  const name = $("#nombre").value.trim();
  const cedula = $("#cedula").value;
  const number = $("#numero_camiseta").value;
  const sameCedula = others.find((p) => p.cedula === cedula);
  const sameNumber = others.find((p) => p.numero_camiseta === Number(number));
  const checks = [
    ["nombre", "", name.length < 2 && all ? "Escribe el nombre completo." : ""],
    ["cedula",
      cedula.length > 0 && cedula.length < 10 ? `Faltan ${10 - cedula.length} dígitos` : "",
      !cedula ? (all ? "Escribe la cédula." : "")
        : cedula.length < 10 ? (all ? "La cédula tiene 10 dígitos." : "")
        : !validCedula(cedula) ? "Esa cédula no es válida. Revisa los números."
        : sameCedula ? `Ya la registraste con ${sameCedula.nombre}.` : ""],
    ["dorsal", "Del 1 al 99",
      !number ? (all ? "Elige un dorsal." : "")
        : Number(number) < 1 ? "Usa un número del 1 al 99."
        : sameNumber ? `El ${Number(number)} ya es de ${sameNumber.nombre}.` : ""],
  ];
  let first = null;
  checks.forEach(([key, hint, error]) => {
    const input = $(key === "dorsal" ? "#numero_camiseta" : `#${key}`);
    const help = $(`#${key}-ayuda`);
    const ok = key === "cedula" && !error && cedula.length === 10;
    help.textContent = error || (ok ? "Cédula válida" : hint);
    help.dataset.tipo = error ? "error" : ok ? "good" : "";
    input.setAttribute("aria-invalid", String(Boolean(error)));
    if (error && !first) first = input;
  });
  $("#shirt-preview").innerHTML = shirt(number || "?", shirtName(name) || "APELLIDO");
  $("#shirt-preview").classList.toggle("vacia", !name && !number);
  $$("#free-numbers button").forEach((button) =>
    button.setAttribute("aria-pressed", String(button.dataset.number === String(Number(number)))),
  );
  return first;
}

// Prepara la ficha para agregar o para corregir a una persona
function selectPlayer(id, justSaved = "") {
  const player = teamData.jugadores.find((p) => String(p.id) === String(id));
  const form = $("#player-form");
  const closed = teamData.estado !== "CONFIRMADO" || teamData.fecha_inicio <= catalog.hoy;
  const full = teamData.jugadores.length >= teamData.max_jugadores;
  const locked = closed || (full && !player);
  form.reset();
  $("#jugador_id").value = player ? player.id : "";
  playerPhoto = null;
  $("#player-photo-file").disabled = locked;
  renderPlayerPhoto(player);
  if (player) {
    $("#nombre").value = player.nombre;
    $("#cedula").value = player.cedula;
    $("#numero_camiseta").value = player.numero_camiseta;
  }
  const capital = playerWord[0].toUpperCase() + playerWord.slice(1);
  $("#player-form-title").textContent = player
    ? "Corregir datos"
    : playerWord === "jugadora" ? "Nueva jugadora" : "Nuevo jugador";
  const submit = $("#player-submit");
  submit.dataset.label = player ? "Guardar cambios" : `Agregar ${playerWord}`;
  submit.textContent = submit.dataset.label;
  form.dataset.locked = String(locked);
  submit.disabled = locked;
  ["nombre", "cedula", "numero_camiseta"].forEach((key) => ($(`#${key}`).disabled = locked));
  $("#player-cancel").hidden = !player;
  $("#player-remove").hidden = !player || closed;
  $("#player-remove").textContent = "Retirar del equipo";
  $("#player-remove").dataset.confirm = "";
  playerStatus(
    closed ? "La lista ya está cerrada." : locked ? `Tu equipo está completo. Toca una camiseta para corregir sus datos.` : "",
  );

  const used = new Set(teamData.jugadores.filter((p) => p !== player).map((p) => p.numero_camiseta));
  const free = [];
  for (let n = 1; n <= 99 && free.length < 12; n++) if (!used.has(n)) free.push(n);
  $("#free-numbers").innerHTML = locked
    ? ""
    : `<span>Dorsales libres</span>${free.map((n) => `<button type="button" data-number="${n}" aria-pressed="false" aria-label="Usar el dorsal ${n}">${n}</button>`).join("")}`;

  const slots = teamData.jugadores
    .slice()
    .sort((a, b) => a.numero_camiseta - b.numero_camiseta)
    .map((p) => `<li><button type="button" class="percha${p === player ? " activa" : ""}${p.cedula === justSaved ? " nueva" : ""}" data-player="${p.id}" aria-label="${capital} ${esc(p.nombre)}, dorsal ${p.numero_camiseta}. ${closed ? "Ver" : "Corregir"} datos">
      ${p.foto_id
        ? `<span class="percha-foto"><img src="${teamImage(teamData.id, p.foto_id)}" alt="" loading="lazy" width="96" height="120" />${shirt(p.numero_camiseta)}</span>`
        : shirt(p.numero_camiseta)}<strong>${esc(p.nombre)}</strong><small>${esc(p.cedula)}</small></button></li>`);
  const empty = teamData.max_jugadores - teamData.jugadores.length;
  for (let n = 0; n < empty; n++)
    slots.push(`<li class="percha percha-libre">${n === 0 && !locked ? `<button type="button" data-player="" aria-label="Agregar ${playerWord}">${shirt("+")}<strong>Agregar</strong></button>` : shirt("")}</li>`);
  $("#roster").innerHTML = slots.join("");
  checkPlayer();
}

// Carga jugadores del equipo
async function loadTeam() {
  needUser();
  const id = query.get("equipo");
  if (!id) throw new Error("Selecciona tu equipo desde Mi actividad.");
  const firstLoad = !teamData;
  teamData = await api(`/teams/${encodeURIComponent(id)}`);
  const women = /femenin/i.test(teamData.torneo);
  playerWord = women ? "jugadora" : "jugador";
  document.body.classList.toggle("equipo-femenino", women);
  $("#team-title").textContent = teamData.nombre;
  $("#team-tournament").textContent = teamData.torneo;
  const total = teamData.jugadores.length;
  $("#roster-count").textContent = total;
  $("#roster-limit").textContent = `de ${teamData.max_jugadores} ${playerWord}${women ? "s" : "es"}`;
  const days = Math.round((Date.parse(teamData.fecha_inicio) - Date.parse(catalog.hoy)) / 864e5);
  $("#team-deadline").textContent = days > 0
    ? `El torneo empieza el ${dates(teamData.fecha_inicio)}. ${days === 1 ? "Hoy es el último día" : `Te quedan ${days} días`} para completar o corregir la lista.`
    : `El torneo empezó el ${dates(teamData.fecha_inicio)}. La lista ya está cerrada.`;
  $("#team-manager").textContent = teamData.responsable;
  $("#team-manager-phone").textContent = teamData.responsable_telefono;
  $("#team-manager-email").textContent = teamData.responsable_email;
  const open = days > 0 && teamData.estado === "CONFIRMADO";
  $("#team-logo").innerHTML = teamData.logo_id
    ? `<img src="${teamImage(teamData.id, teamData.logo_id)}" alt="Logo de ${esc(teamData.nombre)}" />`
    : `${cameraIcon}<span>${teamData.estado === "CONFIRMADO" ? "Agregar logo" : "Sin logo"}</span>`;
  $("#team-logo-file").disabled = teamData.estado !== "CONFIRMADO";
  $("#team-logo-remove").hidden = !teamData.logo_id;
  const missing = teamData.jugadores.filter((p) => !p.foto_id).length;
  $("#camerino-ayuda").textContent = total && open
    ? missing
      ? `${missing === 1 ? "Falta 1 foto" : `Faltan ${missing} fotos`}. Toca a una ${women ? "jugadora" : "persona"} para agregarla o corregir sus datos.`
      : `Toca a una ${women ? "jugadora" : "persona"} para corregir sus datos.`
    : total ? "" : `Aquí aparecerá cada ${playerWord} con su dorsal.`;
  $("#equipo-contenido").hidden = false;
  selectPlayer(null);
  if (!firstLoad) return;

  ["cedula", "numero_camiseta"].forEach((key) =>
    $(`#${key}`).addEventListener("input", (event) => {
      event.target.value = event.target.value.replace(/\D/g, "");
    }),
  );
  const teamStatus = (text, type = "") => {
    $("#team-status").textContent = text;
    $("#team-status").dataset.tipo = type;
  };
  const saveLogo = async (image, done) => {
    try {
      await api(`/teams/${teamData.id}/logo`, { imagen: image });
      const fresh = await api(`/teams/${teamData.id}`);
      teamData.logo_id = fresh.logo_id;
      $("#team-logo").innerHTML = fresh.logo_id
        ? `<img src="${teamImage(teamData.id, fresh.logo_id)}" alt="Logo de ${esc(teamData.nombre)}" />`
        : `${cameraIcon}<span>Agregar logo</span>`;
      $("#team-logo-remove").hidden = !fresh.logo_id;
      teamStatus(done, "good");
    } catch (error) {
      teamStatus(error.message, "error");
    }
  };
  $("#team-logo-file").addEventListener("change", async (event) => {
    const [file] = event.target.files;
    event.target.value = "";
    if (!file) return;
    teamStatus("Subiendo el logo…");
    try {
      const image = await shrinkImage(file, 400, 400, false);
      await saveLogo(image.split(",")[1], "Logo guardado.");
    } catch (error) {
      teamStatus(error.message, "error");
    }
  });
  $("#team-logo-remove").addEventListener("click", () => saveLogo("", "Quitaste el logo."));
  const currentPlayer = () => teamData.jugadores.find((p) => String(p.id) === $("#jugador_id").value);
  $("#player-photo-file").addEventListener("change", async (event) => {
    const [file] = event.target.files;
    event.target.value = "";
    if (!file) return;
    try {
      playerPhoto = await shrinkImage(file, 720, 900, true);
      renderPlayerPhoto(currentPlayer());
      playerStatus(currentPlayer() ? "Foto lista. Guarda los cambios para conservarla." : "Foto lista.");
    } catch (error) {
      playerStatus(error.message, "error");
    }
  });
  $("#player-photo-remove").addEventListener("click", () => {
    const player = currentPlayer();
    playerPhoto = player?.foto_id ? "" : null;
    renderPlayerPhoto(player);
    playerStatus(player?.foto_id ? "Guarda los cambios para quitar la foto." : "");
    $("#player-photo-file").focus();
  });
  $("#player-form").addEventListener("input", (event) => {
    if (event.target.type === "file") return;
    playerStatus("");
    checkPlayer();
  });
  $("#free-numbers").addEventListener("click", (event) => {
    const button = event.target.closest("[data-number]");
    if (!button) return;
    $("#numero_camiseta").value = button.dataset.number;
    checkPlayer();
  });
  $("#roster").addEventListener("click", (event) => {
    const button = event.target.closest("[data-player]");
    if (!button) return;
    selectPlayer(button.dataset.player);
    $("#player-form").scrollIntoView({
      block: "nearest",
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
    $("#nombre").focus({ preventScroll: true });
  });
  $("#player-cancel").addEventListener("click", () => {
    selectPlayer(null);
    $("#nombre").focus();
  });
  $("#player-remove").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    const player = teamData.jugadores.find((p) => String(p.id) === $("#jugador_id").value);
    if (!button.dataset.confirm) {
      button.dataset.confirm = "1";
      button.textContent = `Sí, retirar a ${player.nombre}`;
      playerStatus("Toca otra vez para confirmar.");
      return;
    }
    button.disabled = true;
    try {
      await api(`/teams/${teamData.id}/remove`, { jugador_id: player.id });
      await loadTeam();
      playerStatus(`${player.nombre} salió de la lista. Su dorsal quedó libre.`, "good");
      $("#nombre").focus();
    } catch (error) {
      playerStatus(error.message, "error");
    } finally {
      button.disabled = false;
    }
  });
}

// Construye tablas accesibles
function table(headers, rows, caption) {
  if (!rows.length)
    return '<div class="empty-state"><p>No hay registros para mostrar.</p></div>';
  return `<div class="table-wrap" tabindex="0" role="region" aria-label="${esc(caption)}"><table><caption>${esc(caption)}</caption><thead><tr>${headers.map((h) => `<th scope="col">${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((c, index) => `<td data-label="${esc(headers[index] || "")}">${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}

function filterReservationsReport() {
  const query = $("#admin-reservation-query")?.value.trim().toLocaleLowerCase("es") || "";
  const rows = $$("#reservations-report tbody tr");
  let visible = 0;
  rows.forEach((row) => {
    row.hidden = Boolean(query) && !row.textContent.toLocaleLowerCase("es").includes(query);
    if (!row.hidden) visible++;
  });
  const count = $("#admin-reservation-count");
  if (count) count.textContent = `${visible} de ${rows.length} reservas visibles${query ? " para esta búsqueda" : ""}.`;
}
$("#admin-reservation-query")?.addEventListener("input", filterReservationsReport);

// Prepara reservas recibidas por WhatsApp o en la cancha
function initManualReservation() {
  const form = $("#manual-reservation-form");
  if (!form || !catalog) return;
  $("#manual-cancha").innerHTML = catalog.canchas
    .map((court) => `<option value="${court.id}">${esc(court.nombre)}</option>`)
    .join("");
  $("#manual-fecha").min = catalog.hoy;
  $("#manual-fecha").max = catalog.limite;
  $("#manual-fecha").value = catalog.hoy;
  const suggestAmount = () => {
    const court = catalog.canchas.find((item) => String(item.id) === $("#manual-cancha").value);
    const total = reservationRate(court, $("#manual-tipo").value, $("#manual-fecha").value) * Number($("#manual-horas").value);
    $("#manual-monto").value = Number.isFinite(total) && total > 0 ? total.toFixed(2) : "";
  };
  suggestAmount();
  $("#manual-reservation-toggle").addEventListener("click", () => {
    form.hidden = !form.hidden;
    $("#manual-reservation-toggle").setAttribute("aria-expanded", String(!form.hidden));
    if (!form.hidden) {
      $("#manual-cliente").focus();
      loadManualSlots();
    }
  });
  $("#manual-fecha").addEventListener("change", () => { suggestAmount(); loadManualSlots(); });
  ["manual-cancha", "manual-horas"].forEach((id) =>
    $(`#${id}`).addEventListener("change", () => {
      suggestAmount();
      loadManualSlots();
    }),
  );
  const updateDuration = () => {
    const duration = $("#manual-horas");
    const previous = duration.value;
    const choices = $("#manual-tipo").value === "CUMPLEANOS" ? [3] : [1, 2, 3, 4, 5, 6];
    duration.innerHTML = choices
      .map((hours) => `<option value="${hours}">${hours} ${hours === 1 ? "hora" : "horas"}</option>`)
      .join("");
    duration.value = choices.includes(Number(previous)) ? previous : String(choices[0]);
  };
  $("#manual-tipo").addEventListener("change", () => {
    updateDuration();
    suggestAmount();
    loadManualSlots();
  });
  bindForm("#manual-reservation-form", async (data) => {
    needUser();
    if (session.usuario.rol !== "ADMIN") throw new Error("Solo administración puede registrar reservas manuales.");
    const paymentText = data.cobro_estado === "PAGADA"
      ? `Confirmo que recibí ${money(Number(data.monto))} en ${data.metodo === "EFECTIVO" ? "efectivo" : "transferencia"}. Se sumará a los ingresos.`
      : `El pago de ${money(Number(data.monto))} quedará pendiente y no se sumará a los ingresos.`;
    if (!confirm(`¿Registrar la reserva de ${data.cliente} el ${dates(data.fecha)} a las ${data.hora} por ${data.horas} hora(s)? El horario quedará ocupado. ${paymentText}`)) return;
    const result = await api("/admin/reservations", data);
    await loadReports();
    form.reset();
    updateDuration();
    $("#manual-horas").value = "1";
    $("#manual-fecha").value = catalog.hoy;
    suggestAmount();
    await loadManualSlots();
    showMessage(result.message, "success");
  });
}

async function loadManualSlots() {
  const date = $("#manual-fecha")?.value;
  if (!date) return;
  const request = ++manualAvailabilityRequest;
  const select = $("#manual-hora");
  const selected = select.value;
  select.innerHTML = '<option value="">Consultando horarios…</option>';
  $("#manual-availability").textContent = "Consultando horarios disponibles…";
  try {
    const result = await api(
      `/admin/reservation-availability?fecha=${encodeURIComponent(date)}&cancha=${encodeURIComponent($("#manual-cancha").value)}&horas=${encodeURIComponent($("#manual-horas").value)}`,
    );
    if (request !== manualAvailabilityRequest) return;
    const available = result.horarios.filter((slot) => slot.disponible);
    select.innerHTML = '<option value="">Selecciona una hora</option>' + available
      .map((slot) => `<option value="${esc(slot.hora)}">${esc(slot.hora)}</option>`)
      .join("");
    if (available.some((slot) => slot.hora === selected)) select.value = selected;
    $("#manual-availability").textContent = available.length
      ? `${available.length} horarios disponibles. Se comprobará otra vez al guardar.`
      : "No hay horarios libres para esa fecha y duración.";
  } catch (error) {
    if (request !== manualAvailabilityRequest) return;
    select.innerHTML = '<option value="">No se pudieron cargar horarios</option>';
    $("#manual-availability").textContent = error.message;
  }
}

// Prepara el registro administrativo de salidas de dinero.
function initExpenses() {
  const form = $("#expense-form");
  if (!form || !catalog) return;
  $("#expense-date").max = catalog.hoy;
  $("#expense-date").value = catalog.hoy;
  $("#expense-toggle").addEventListener("click", () => {
    form.hidden = !form.hidden;
    $("#expense-toggle").setAttribute("aria-expanded", String(!form.hidden));
    if (!form.hidden) $("#expense-category").focus();
  });
  bindForm("#expense-form", async (data) => {
    needUser();
    if (session.usuario.rol !== "ADMIN") throw new Error("Solo administración puede registrar gastos.");
    if (!confirm(`¿Registrar un gasto de ${money(data.monto)} en ${expenseCategories[data.categoria]} por “${data.concepto}”? Se descontará de ese saldo.`)) return;
    const result = await api("/admin/expenses", data);
    await loadReports();
    form.reset();
    $("#expense-date").value = catalog.hoy;
    showMessage(result.message, "success");
  });
}

async function initNavidadResults() {
  const form = $("#navidad-result-form");
  if (!form) return;
  let data = await api("/cuadrangular-navideno");
  const select = $("#navidad-fixture");
  const current = () => data.matches.find((match) => match.id === select.value);
  function render() {
    const match = current();
    if (!match) return;
    $("#navidad-home-label").textContent = `Goles · ${match.home}`;
    $("#navidad-away-label").textContent = `Goles · ${match.away}`;
    $("#navidad-home").value = match.result?.homeGoals ?? 0;
    $("#navidad-away").value = match.result?.awayGoals ?? 0;
    $("#navidad-revision").value = match.result?.revision ?? 0;
    const finished = match.result?.status === "FINALIZADO";
    $("#navidad-live").hidden = finished;
    $("#navidad-result-status").textContent = finished ? "Finalizado. Puedes corregir este resultado." : match.result ? "En juego. La tabla se actualizará al finalizar." : "Programado. El partido aún no suma puntos.";
  }
  function fill(selected) {
    select.innerHTML = data.matches.map((m) => `<option value="${esc(m.id)}">${m.result?.status === "FINALIZADO" ? "FINALIZADO" : m.result ? "EN JUEGO" : "PROGRAMADO"} · ${esc(m.date)} ${esc(m.time)} · ${esc(m.home)} vs. ${esc(m.away)}</option>`).join("");
    if (selected && data.matches.some((m) => m.id === selected)) select.value = selected;
    render();
  }
  fill();
  select.addEventListener("change", render);
  $("#navidad-refresh").addEventListener("click", async () => {
    try { const id = select.value; data = await api("/cuadrangular-navideno"); fill(id); showMessage("Partidos actualizados.", "success"); }
    catch (error) { showMessage(error.message); }
  });
  bindForm("#navidad-result-form", async (values, _form, submitter) => {
    const match = current();
    if (!match) throw new Error("Selecciona un partido.");
    const estado = submitter?.value === "FINALIZADO" ? "FINALIZADO" : "EN_JUEGO";
    if (!confirm(`¿Publicar ${match.home} ${values.homeGoals}–${values.awayGoals} ${match.away} como ${estado === "FINALIZADO" ? "finalizado" : "en juego"}?`)) return;
    const result = await api("/admin/navidad-results", {...values, estado});
    data = await api("/cuadrangular-navideno");
    fill(match.id);
    showMessage(result.message, "success");
  });
}

// Publica marcadores de Copa Castell sin editar el archivo de estadísticas.
async function initCopaResults() {
  const form = $("#copa-result-form");
  if (!form) return;
  let schedule = await api("/admin/copa-fixtures");
  const scheduleForm = $("#copa-schedule-form");
  const countries = Object.keys(schedule.players).sort((a, b) => a.localeCompare(b, "es"));
  const stageSelect = $("#copa-schedule-stage");
  const scheduleTeams = (stage) => {
    if (stage === "FASE1") return countries;
    if (stage === "ORO" || stage === "PLATA") return schedule.format?.qualified?.[stage] || [];
    return schedule.format?.groups?.[stage === "BRONCE" ? "BRONCE" : stage.slice(-1)]?.teams || [];
  };
  const updateScheduleTeams = () => {
    const stage = stageSelect.value;
    const previous = [$("#copa-schedule-home").value, $("#copa-schedule-away").value];
    const teams = scheduleTeams(stage);
    const waitingForGroups = stage !== "FASE1" && !schedule.format?.groupsConfirmed;
    const options = '<option value="">Selecciona una selección</option>' + teams
      .map((country) => `<option value="${esc(country)}">${esc(country)}</option>`).join("");
    $("#copa-schedule-home").innerHTML = options;
    $("#copa-schedule-away").innerHTML = options;
    if (teams.includes(previous[0])) $("#copa-schedule-home").value = previous[0];
    if (teams.includes(previous[1])) $("#copa-schedule-away").value = previous[1];
    const hints = {
      GRUPO_A: "Grupo 1: Noruega, Cabo Verde, Portugal y Japón. Todos contra todos en 3 fechas; Noruega inicia con 2 puntos de bonificación.",
      GRUPO_B: "Grupo 2: Francia, Ecuador, Egipto, Colombia y Marruecos. Todos contra todos; Francia inicia con 2 puntos de bonificación.",
      BRONCE: "Bronce: Venezuela, Alemania, Uruguay, España, Argentina y Brasil juegan todos contra todos en 5 fechas. El quinto del Grupo 2 de la fase 2 irá directo a la final.",
      ORO: "Oro: los equipos estarán disponibles después de finalizar las tablas de ambos grupos.",
      PLATA: "Plata: los equipos estarán disponibles después de finalizar las tablas de ambos grupos.",
      FASE1: "Usa Primera fase únicamente para un encuentro histórico reprogramado."
    };
    $("#copa-schedule-hint").textContent = waitingForGroups
      ? "Aún no se han confirmado los equipos de la fase 2. Podrás programar partidos cuando la organización registre los grupos."
      : hints[stage];
    $("#copa-schedule-form button[type=submit]").disabled = waitingForGroups || teams.length < 2;
  };
  stageSelect.addEventListener("change", updateScheduleTeams);
  updateScheduleTeams();
  $("#copa-schedule-round").value = String(Math.min(30, Math.max(7, ...schedule.fixtures.map((f) => f.round)) + 1));
  $("#copa-schedule-date").value = catalog.hoy;
  const fixtureSelect = $("#copa-fixture");
  const showFinished = $("#copa-show-finished");
  const goalsHost = $("#copa-goal-rows");
  const selectedFixture = () => schedule.fixtures.find((m) => m.id === fixtureSelect.value);
  const addGoalRow = (country, goal = null) => {
    const row = document.createElement("div");
    row.className = "copa-goal-row";
    row.dataset.country = country;
    const players = schedule.players[country] || [];
    const known = goal && players.some((p) => p.id === goal.jugador_clave);
    row.innerHTML = `<div class="field"><label>Goleador · ${esc(country)}<select class="copa-player" required><option value="">Selecciona jugador</option>${players.map((p) => `<option value="${esc(p.id)}">${p.number ? `#${esc(p.number)} · ` : ""}${esc(p.name)}</option>`).join("")}<option value="new">Jugador no listado</option></select></label></div><div class="field"><label>Goles<input class="copa-goal-count" type="number" min="1" max="99" step="1" required value="${goal ? esc(goal.goles) : 1}" /></label></div><button class="btn secondary" type="button" data-copa-remove>Quitar</button><div class="copa-new-player form-grid" hidden><div class="field"><label>Nombre completo<input class="copa-new-name" type="text" maxlength="100" /></label></div><div class="field"><label>Dorsal (opcional)<input class="copa-new-number" type="text" inputmode="numeric" maxlength="3" /></label></div></div>`;
    const selector = $(".copa-player", row);
    const toggleNew = () => {
      const custom = selector.value === "new";
      $(".copa-new-player", row).hidden = !custom;
      $(".copa-new-name", row).required = custom;
    };
    selector.addEventListener("change", toggleNew);
    $("[data-copa-remove]", row).addEventListener("click", () => row.remove());
    if (goal) {
      selector.value = known ? goal.jugador_clave : "new";
      if (!known) {
        $(".copa-new-name", row).value = goal.jugador_nombre;
        $(".copa-new-number", row).value = goal.dorsal;
      }
    }
    toggleNew();
    goalsHost.append(row);
  };
  const renderFixture = () => {
    const fixture = selectedFixture();
    if (!fixture) return;
    $("#copa-home-label").textContent = `Goles de ${fixture.home}`;
    $("#copa-away-label").textContent = `Goles de ${fixture.away}`;
    $("#copa-home-goals").value = fixture.result?.homeGoals ?? 0;
    $("#copa-away-goals").value = fixture.result?.awayGoals ?? 0;
    $("#copa-revision").value = fixture.result?.revision ?? 0;
    $('[data-copa-add="home"]').textContent = `Añadir goleador · ${fixture.home}`;
    $('[data-copa-add="away"]').textContent = `Añadir goleador · ${fixture.away}`;
    goalsHost.replaceChildren();
    for (const goal of fixture.result?.goals || []) addGoalRow(goal.equipo, goal);
    const finished = fixture.result?.status === "FINALIZADO";
    const live = fixture.result?.status === "EN_JUEGO";
    $("#copa-live-save").hidden = finished;
    $("#copa-live-save").disabled = finished;
    $("#copa-live-save").textContent = live ? "Actualizar marcador en vivo" : "Poner partido en juego";
    $("#copa-finish").hidden = !fixture.result;
    $("#copa-finish").disabled = !fixture.result;
    $("#copa-finish").textContent = finished ? "Corregir resultado final" : "Finalizar y publicar resultado";
    $("#copa-result-status").textContent = finished
      ? `Finalizado ${fixture.result.homeGoals}–${fixture.result.awayGoals}. ${fixture.phase ? "Los goles cuentan para goleadores y el resultado queda en esta definición." : "Este partido suma en posiciones y goleadores."} Puedes corregir el acta aquí.`
      : live
        ? `EN JUEGO · ${fixture.result.homeGoals}–${fixture.result.awayGoals}. Actualizado por ${fixture.result.registrado_por || "administración"}. El marcador se ve en Torneos; la tabla y goleadores esperan al final.`
        : "Programado. Al iniciar se publicará 0–0; el partido aún no sumará puntos ni goleadores.";
  };
  const fillSchedule = (selected) => {
    const active = schedule.fixtures.filter((m) => m.result?.status !== "FINALIZADO");
    const shown = showFinished.checked ? schedule.fixtures : active;
    $("#copa-active-count").textContent = `${active.length} partido${active.length === 1 ? "" : "s"} por terminar. Los finalizados se conservan en resultados y pueden verse aquí para correcciones.`;
    fixtureSelect.innerHTML = shown
      .slice().sort((a, b) => Number(b.result?.status === "EN_JUEGO") - Number(a.result?.status === "EN_JUEGO") || `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`))
      .map((m) => `<option value="${esc(m.id)}">${m.result?.status === "EN_JUEGO" ? "● EN JUEGO · " : m.result?.status === "FINALIZADO" ? "FINALIZADO · " : "PROGRAMADO · "}${esc(m.stage || "FASE1")} · ${esc(m.date)} · ${esc(m.time)} · ${esc(m.home)} vs. ${esc(m.away)}${m.result ? ` · ${m.result.homeGoals}–${m.result.awayGoals}` : ""}</option>`)
      .join("");
    if (selected && shown.some((m) => m.id === selected)) fixtureSelect.value = selected;
    form.hidden = !shown.length;
    if (shown.length) renderFixture();
  };
  fillSchedule();
  showFinished.addEventListener("change", () => fillSchedule(fixtureSelect.value));
  $("#copa-refresh").addEventListener("click", async () => {
    const button = $("#copa-refresh");
    button.disabled = true;
    try {
      const selected = fixtureSelect.value;
      schedule = await api("/admin/copa-fixtures");
      updateScheduleTeams();
      fillSchedule(selected);
      showMessage("Partidos actualizados.", "success");
    } catch (error) { showMessage(error.message); }
    finally { button.disabled = false; }
  });
  bindForm("#copa-schedule-form", async (data) => {
    if (data.home === data.away) throw new Error("Selecciona dos selecciones distintas.");
    if (!confirm(`¿Programar ${data.home} vs. ${data.away} en ${data.stage} para la fecha ${data.round} el ${data.date} a las ${data.time}?`)) return;
    const created = await api("/admin/copa-fixtures", data);
    schedule = await api("/admin/copa-fixtures");
    updateScheduleTeams();
    fillSchedule(created.fixture_id);
    scheduleForm.reset();
    stageSelect.value = data.stage;
    updateScheduleTeams();
    $("#copa-schedule-round").value = data.round;
    $("#copa-schedule-date").value = data.date;
    $("#copa-schedule-details").open = false;
    showMessage(created.message, "success");
  });
  fixtureSelect.addEventListener("change", renderFixture);
  $$('[data-copa-score-add]', form).forEach((button) => button.addEventListener("click", () => {
    const input = button.dataset.copaScoreAdd === "home" ? $("#copa-home-goals") : $("#copa-away-goals");
    input.value = String(Math.min(99, Number(input.value || 0) + 1));
  }));
  $$('[data-copa-add]', form).forEach((button) => button.addEventListener("click", () => {
    const fixture = selectedFixture();
    if (fixture) addGoalRow(fixture[button.dataset.copaAdd]);
  }));
  bindForm("#copa-result-form", async (data, _form, submitter) => {
    const fixture = selectedFixture();
    if (!fixture) throw new Error("Selecciona un partido.");
    data.estado = submitter?.value === "FINALIZADO" ? "FINALIZADO" : "EN_JUEGO";
    const goals = $$(".copa-goal-row", goalsHost).map((row) => {
      const playerId = $(".copa-player", row).value;
      return {country: row.dataset.country, playerId,
        goals: $(".copa-goal-count", row).value,
        ...(playerId === "new" ? {name: $(".copa-new-name", row).value,
          number: $(".copa-new-number", row).value} : {})};
    });
    if (goals.some((g) => !g.playerId)) throw new Error("Selecciona el jugador de cada gol que agregaste.");
    const totals = Object.fromEntries([fixture.home, fixture.away].map((country) =>
      [country, goals.filter((g) => g.country === country).reduce((sum, g) => sum + Number(g.goals), 0)]));
    if (totals[fixture.home] > Number(data.homeGoals) || totals[fixture.away] > Number(data.awayGoals))
      throw new Error("Los goles de los jugadores superan el marcador.");
    const missing = Number(data.homeGoals) + Number(data.awayGoals) - totals[fixture.home] - totals[fixture.away];
    const action = data.estado === "FINALIZADO"
      ? `¿${fixture.result?.status === "FINALIZADO" ? "Corregir" : "Finalizar"} ${fixture.home} ${data.homeGoals}–${data.awayGoals} ${fixture.away}? La tabla y los goleadores se actualizarán. ${missing ? `Quedarán ${missing} goles por atribuir.` : ""}`
      : `¿${fixture.result ? "Actualizar" : "Iniciar"} ${fixture.home} ${data.homeGoals}–${data.awayGoals} ${fixture.away} como EN JUEGO? El marcador será público; la tabla y goleadores esperarán al final.`;
    if (!confirm(action)) return;
    const result = await api("/admin/copa-results", {...data, goals});
    schedule = await api("/admin/copa-fixtures");
    updateScheduleTeams();
    fillSchedule(fixture.id);
    document.dispatchEvent(new Event("copa-results-updated"));
    showMessage(result.message, "success");
    return {submitLabel: submitter?.textContent || "Marcador guardado"};
  });
}

// Publica la foto y la identidad del destacado sin tocar marcador ni goleadores.
async function initCopaMvp() {
  const form = $("#copa-mvp-form");
  if (!form) return;
  let schedule = await api("/admin/copa-fixtures");
  const fixtureSelect = $("#copa-mvp-fixture");
  const countrySelect = $("#copa-mvp-country");
  const playerSelect = $("#copa-mvp-player");
  const imageInput = $("#copa-mvp-image");
  const publicationPermission = $("#copa-mvp-permission");
  const preview = $("#copa-mvp-preview");
  const status = $("#copa-mvp-status");
  const currentFixture = () => schedule.fixtures.find((fixture) => fixture.id === fixtureSelect.value);
  const currentAward = () => schedule.mvps.find((award) => award.fixture_id === fixtureSelect.value);
  const renderPlayers = (selected = "") => {
    playerSelect.innerHTML = `<option value="">Selecciona un jugador</option>${(schedule.players[countrySelect.value] || [])
      .map((player) => `<option value="${esc(player.id)}">${player.number ? `#${esc(player.number)} · ` : ""}${esc(player.name)}</option>`).join("")}`;
    playerSelect.value = selected;
  };
  const renderFixture = () => {
    const fixture = currentFixture();
    if (!fixture) return;
    const award = currentAward();
    countrySelect.innerHTML = [fixture.home, fixture.away]
      .map((country) => `<option value="${esc(country)}">${esc(country)}</option>`).join("");
    countrySelect.value = award?.country || fixture.home;
    renderPlayers(award?.player_id || "");
    imageInput.value = "";
    preview.hidden = !award;
    if (award) preview.src = award.photo_url;
    else preview.removeAttribute("src");
    status.textContent = award
      ? `Publicado: ${award.name} · ${award.country}. Para corregirlo, selecciona una foto nueva.`
      : "Todavía no hay jugador del partido. Selecciona un jugador y su foto.";
  };
  const fillMvpFixtures = () => {
    const previous = fixtureSelect.value;
    fixtureSelect.innerHTML = schedule.fixtures.filter((fixture) => fixture.result?.status === "FINALIZADO")
      .sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`))
      .map((fixture) => `<option value="${esc(fixture.id)}">Fecha ${fixture.round} · ${esc(fixture.home)} ${fixture.result.homeGoals}–${fixture.result.awayGoals} ${esc(fixture.away)}</option>`).join("");
    if ([...fixtureSelect.options].some((option) => option.value === previous)) fixtureSelect.value = previous;
    form.hidden = !fixtureSelect.options.length;
    $("#copa-mvp-empty").hidden = Boolean(fixtureSelect.options.length);
    if (fixtureSelect.options.length) renderFixture();
  };
  fillMvpFixtures();
  document.addEventListener("copa-results-updated", async () => {
    try {
      schedule = await api("/admin/copa-fixtures");
      fillMvpFixtures();
    } catch (error) { showMessage(error.message); }
  });
  fixtureSelect.addEventListener("change", renderFixture);
  countrySelect.addEventListener("change", () => renderPlayers());
  imageInput.addEventListener("change", () => {
    const file = imageInput.files[0];
    if (!file) return renderFixture();
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 5_000_000) {
      imageInput.value = "";
      showMessage("Usa una foto JPG, PNG o WebP de hasta 5 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => { preview.src = reader.result; preview.hidden = false; };
    reader.readAsDataURL(file);
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const file = imageInput.files[0];
    if (!file || !playerSelect.value) return showMessage("Elige el jugador y su foto.");
    if (!publicationPermission.checked) return showMessage("Confirma que comprobaste la autorización para publicar esta foto.");
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 5_000_000)
      return showMessage("Usa una foto JPG, PNG o WebP de hasta 5 MB.");
    if (!confirm(`¿Publicar a ${playerSelect.selectedOptions[0].textContent} de ${countrySelect.value} como jugador del partido?`)) return;
    const button = $("button[type=submit]", form);
    button.disabled = true;
    try {
      const image = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",", 2)[1]);
        reader.onerror = () => reject(new Error("No se pudo leer la foto."));
        reader.readAsDataURL(file);
      });
      const result = await api("/admin/copa-mvp", {
        fixture_id: fixtureSelect.value, country: countrySelect.value,
        player_id: playerSelect.value, image, autorizacion_publicacion: publicationPermission.checked,
      });
      schedule = await api("/admin/copa-fixtures");
      fillMvpFixtures();
      publicationPermission.checked = false;
      showMessage(result.message, "success");
    } catch (error) { showMessage(error.message); }
    finally { button.disabled = false; }
  });
}

// Presenta formularios de caja separados por actividad.
async function initCopaCaja() {
  await window.CopaCajaAdmin({$, $$, api, bindForm, esc, money, dates, showMessage, today: catalog.hoy,
    canResetVocalias: Boolean(session.usuario?.puede_crear_admins)});
}

async function initRestaurante() {
  await window.RestauranteAdmin({$, $$, api, bindForm, esc, money, dates, showMessage, today: catalog.hoy});
}

let securityLoaded = false;
async function loadSecurityStatus(force = false) {
  if (securityLoaded && !force) return;
  const host = $("#security-controls");
  const status = $("#security-status");
  if (!host || !status) return;
  status.textContent = "Revisando controles del servidor…";
  try {
    const result = await api("/admin/security");
    $("#security-date").textContent = dates(result.revision);
    $("#security-cost").textContent = result.costo_adicional;
    $("#security-overall").textContent = "Protecciones activas";
    host.innerHTML = result.controles.map((item) => `
      <article class="security-control">
        <div><h3>${esc(item.nombre)}</h3><p>${esc(item.detalle)}</p></div>
        <span class="security-badge">${esc(item.estado)}</span>
      </article>`).join("");
    status.textContent = result.consulta_automatica
      ? "Estado actualizado automáticamente."
      : "Revisión manual completada. No hay monitoreo periódico ni costo adicional.";
    securityLoaded = true;
  } catch (error) {
    status.textContent = `No se pudo completar la revisión: ${error.message}`;
  }
}

function initSecurityPanel() {
  $("#security-refresh")?.addEventListener("click", () => loadSecurityStatus(true));
}

// Agrupa las tareas relacionadas sin alterar sus formularios ni reportes.
function initAdminWorkspace() {
  const menu = $(".admin-section-nav");
  if (!menu) return;
  const who = $("#admin-who-name");
  if (who && session.usuario) who.textContent = session.usuario.nombre;
  const shell = $("#admin-shell");
  const sidebarToggle = $("#admin-sidebar-toggle");
  const sidebarHome = $("#admin-sidebar-home");
  const toolbar = $("#admin-panel-toolbar");
  const groupNav = $("#admin-group-nav");
  const overview = $("#admin-resumen");
  const panels = $$(".admin-workspace-section", $("#admin-content"))
    .filter((section) => section !== overview);
  const groups = {
    "admin-copa": {title: "Copa Castell · Partidos", tabs: [["admin-copa", "Resultados"], ["admin-copa-mvp", "Jugadores del partido"]]},
    "admin-equipos": {title: "Torneos · Equipos inscritos", tabs: [["admin-equipos", "Equipos y jugadores"]]},
    "admin-copa-caja": {title: "Copa Castell · Movimientos", tabs: [["admin-copa-caja", "Movimientos"]]},
    "admin-reservas": {title: "Reservas", tabs: [["admin-reservas", "Reservas realizadas"], ["admin-cobros", "Pendientes por cobrar"], ["admin-ocupacion", "Ocupación"]]},
    "admin-finanzas": {title: "Ingresos y gastos", tabs: [["admin-finanzas", "Saldos y gastos"], ["admin-reportes", "Operaciones"], ["admin-pagos", "Auditoría de pagos"]]},
    "admin-escuela": {title: "Súper Chaca", tabs: [["admin-escuela", "Mensualidades"]]},
    "admin-restaurante": {title: "Restaurante Asadero BJ", tabs: [["admin-restaurante", "Deudores"]]},
    "admin-seguridad": {title: "Ciberseguridad", tabs: [["admin-seguridad", "Estado de protección"]]},
    "admin-administradores": {title: "Agregar administrador", tabs: [["admin-administradores", "Nueva cuenta"]]},
    "admin-correos": {title: "Envío de correos", tabs: [["admin-correos", "Correos"]]},
    "admin-limpieza": {title: "Vaciar datos de prueba", tabs: [["admin-limpieza", "Limpieza"]]},
  };
  const setSidebarOpen = (open) => {
    shell.dataset.sidebarOpen = String(open);
    sidebarToggle.setAttribute("aria-expanded", String(open));
  };
  const markActive = (groupId) => {
    sidebarHome.setAttribute("aria-pressed", String(!groupId));
    $$('[data-admin-target]', $("#admin-sidebar")).forEach((button) => {
      const group = groups[button.dataset.adminTarget];
      button.setAttribute("aria-pressed", String(Boolean(group && groupId === button.dataset.adminTarget)));
    });
  };
  const openPanel = (id) => {
    if (id === "admin-administradores" && !session.usuario?.puede_crear_admins) return;
    const panel = panels.find((section) => section.id === id);
    if (!panel) return;
    const groupEntry = Object.entries(groups).find(([, {tabs}]) => tabs.some(([tabId]) => tabId === id));
    const group = groupEntry?.[1];
    if (!group) return;
    markActive(groupEntry[0]);
    setSidebarOpen(false);
    overview.hidden = true;
    toolbar.hidden = false;
    panels.forEach((section) => { section.hidden = section !== panel; });
    $("#admin-current-panel").textContent = group.title;
    groupNav.replaceChildren();
    groupNav.hidden = group.tabs.length < 2;
    group.tabs.forEach(([tabId, label]) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.setAttribute("aria-pressed", String(tabId === id));
      button.addEventListener("click", () => openPanel(tabId));
      groupNav.append(button);
    });
    toolbar.scrollIntoView({behavior: "smooth", block: "start"});
    if (id === "admin-seguridad") loadSecurityStatus().catch((error) => showMessage(error.message));
  };
  const showMenu = () => {
    markActive(null);
    setSidebarOpen(false);
    overview.hidden = false;
    toolbar.hidden = true;
    groupNav.hidden = true;
    panels.forEach((section) => { section.hidden = true; });
    loadReports().catch((error) => showMessage(error.message));
    overview.scrollIntoView({behavior: "smooth", block: "start"});
  };
  sidebarToggle.addEventListener("click", () => setSidebarOpen(shell.dataset.sidebarOpen !== "true"));
  sidebarHome.addEventListener("click", showMenu);
  $$('[data-admin-target]', $("#admin-content")).forEach((button) => {
    button.addEventListener("click", () => openPanel(button.dataset.adminTarget));
  });
  $("#admin-back-to-menu").addEventListener("click", showMenu);
  const deepLink = location.hash.slice(1);
  if (panels.some((section) => section.id === deepLink)) openPanel(deepLink);
}

// Permite revisar cantidades antes de reiniciar los datos operativos de prueba.
function initAdminAccounts() {
  const form = $("#admin-create-form");
  if (!form) return;
  const link = $('[data-admin-target="admin-administradores"]');
  link.hidden = !session.usuario?.puede_crear_admins;
  if (!session.usuario?.puede_crear_admins) return;
  bindForm("#admin-create-form", async (data) => {
    if (data.nueva_password !== data.confirmacion)
      throw new Error("Las contraseñas de la nueva cuenta no coinciden.");
    if (!confirm(`¿Dar acceso completo de administrador a ${data.email}?`)) return;
    try {
      const result = await api("/admin/admins", data);
      form.reset();
      showMessage(result.message, "success");
    } finally {
      ["#new-admin-password", "#new-admin-confirmation", "#admin-current-password", "#admin-creation-secret"]
        .forEach((selector) => { $(selector).value = ""; });
    }
  });
}

function initAdminReset() {
  const form = $("#admin-reset-form");
  if (!form) return;
  const previewHost = $("#reset-preview");
  const labels = {
    clientes: "Cuentas de clientes", ordenes: "Órdenes", reservas: "Reservas",
    pagos: "Pagos", gastos: "Gastos", equipos: "Equipos", jugadores: "Jugadores",
    inscripciones: "Inscripciones", mensualidades: "Mensualidades",
    alumnos_manuales: "Alumnos manuales", pagos_escuela_manuales: "Pagos manuales de escuela",
    correos: "Correos guardados",
  };
  let expected = null;
  const loadPreview = async () => {
    needUser();
    const result = await api("/admin/test-data-preview");
    expected = result.resumen;
    previewHost.innerHTML = `<dl>${Object.entries(labels).map(([key, label]) =>
      `<div><dt>${esc(label)}</dt><dd>${esc(expected[key])}</dd></div>`).join("")}</dl>`;
    form.hidden = !Object.values(expected).some(Number);
  };
  $("#reset-preview-button").addEventListener("click", async () => {
    try { await loadPreview(); } catch (error) { showMessage(error.message); }
  });
  bindForm("#admin-reset-form", async (data) => {
    if (!expected) throw new Error("Revisa primero los registros que se eliminarán.");
    if (!confirm("Esta acción eliminará permanentemente los datos operativos de prueba y las cuentas de clientes. Se conservarán los administradores, la configuración y Copa Castell. ¿Continuar?")) return;
    try {
      const result = await api("/admin/test-data-reset", {...data, resumen: expected});
      form.reset();
      await loadReports();
      await loadPreview();
      showMessage(result.message, "success");
    } finally {
      $("#reset-password").value = "";
    }
  });
}

// Consulta el mes elegido y separa el registro de alumnos de los cobros.
async function loadSchoolAdmin() {
  const period = $("#school-filter-month").value;
  schoolData = await api(`/admin/school?${new URLSearchParams({periodo: period})}`);
  const selector = $("#school-payment-student");
  const selected = selector.value;
  selector.innerHTML = '<option value="">Selecciona un alumno</option>' + schoolData.alumnos
    .filter((student) => student.origen === "MANUAL" && student.estado === "ACTIVA")
    .sort((a, b) => a.alumno.localeCompare(b.alumno, "es"))
    .map((student) => `<option value="${esc(student.id.split(":")[1])}">${esc(student.alumno)} · ${esc(student.categoria)}</option>`).join("");
  if ([...selector.options].some((option) => option.value === selected)) selector.value = selected;
  const manage = $("#school-manage-student");
  const managed = manage.value;
  manage.innerHTML = '<option value="">Selecciona un alumno</option>' + schoolData.alumnos
    .slice().sort((a, b) => a.alumno.localeCompare(b.alumno, "es"))
    .map((student) => `<option value="${esc(student.id)}">${esc(student.alumno)} · ${esc(student.categoria)} · ${esc(student.estado.replaceAll("_", " "))}</option>`).join("");
  if ([...manage.options].some((option) => option.value === managed)) manage.value = managed;
  renderSchoolAdmin();
  renderSchoolManagement();
}

function renderSchoolManagement() {
  if (!schoolData) return;
  const student = schoolData.alumnos.find((row) => row.id === $("#school-manage-student").value);
  $("#school-void-test-form").hidden = true;
  $("#school-void-test-form").reset();
  $("#school-manage-status").textContent = student
    ? `${student.alumno} · ${student.categoria} · ${student.estado.replaceAll("_", " ")}. ${student.origen === "MANUAL" ? "Registro manual" : "Inscripción web"}.`
    : "Selecciona un alumno para consultar sus pagos o cambiar su estado.";
  const payments = student?.historial_pagos || [];
  $("#school-manage-history").innerHTML = student ? table(
    ["Fecha", "Concepto", "Método", "Monto", "Estado"],
    payments.map((payment) => [dates(payment.pagado_en),
      payment.tipo === "INSCRIPCION" ? "Inscripción y primer mes" : `Mensualidad ${dates(payment.periodo)}`,
      methods[payment.metodo] || payment.metodo, money(payment.monto),
      payment.anulado_en ? "Anulado como prueba · fuera de ingresos" : "Conservado en ingresos"]),
    `Historial de pagos de ${student.alumno}.`)
    : "";
  $("#school-retire").hidden = !student || ["RETIRADO", "PRUEBA_ANULADA"].includes(student.estado);
  $("#school-restore").hidden = !student || student.estado !== "RETIRADO";
  $("#school-void-toggle").hidden = !student ||
    student.estado === "PRUEBA_ANULADA" || !session.usuario?.puede_crear_admins;
}

function renderSchoolAdmin() {
  if (!schoolData) return;
  const status = $("#school-filter-status").value;
  const category = $("#school-filter-category").value;
  const search = $("#school-filter-name").value.trim().toLocaleLowerCase("es");
  const lifecycle = $("#school-filter-lifecycle").value;
  const rows = schoolData.alumnos.filter((student) =>
    (lifecycle === "ACTIVOS" ? !["RETIRADO", "PRUEBA_ANULADA"].includes(student.estado)
      : lifecycle === "RETIRADOS" ? student.estado === "RETIRADO" : student.estado === "PRUEBA_ANULADA") &&
    (status === "TODOS" || student.mes_pagado === (status === "PAGADO")) &&
    (category === "TODAS" || student.categoria === category) &&
    student.alumno.toLocaleLowerCase("es").includes(search));
  rows.sort((a, b) => Number(a.mes_pagado) - Number(b.mes_pagado) ||
    a.alumno.localeCompare(b.alumno, "es"));
  const paid = rows.filter((row) => row.mes_pagado).length;
  $("#school-admin-stats").innerHTML = [
    ["Alumnos visibles", rows.length],
    ["Pagaron el mes", paid],
    ["Pendientes del mes", rows.length - paid],
    ["Cobrado para este mes", money(rows.reduce((sum, row) => sum + Number(row.mes_monto || 0), 0))],
  ].map(([label, value]) => `<div><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`).join("");
  $("#school-report").innerHTML = table(
    ["Alumno", "Categoría", "Contacto", "Inscripción", "Mes seleccionado", "Origen"],
    rows.map((student) => [
      student.alumno,
      student.categoria,
      student.telefono_representante || "—",
      student.inscripcion_pagada
        ? `Pagada · ${money(student.inscripcion_monto)} · ${methods[student.inscripcion_metodo] || student.inscripcion_metodo}${student.inscripcion_registrada_por ? ` · Cobró: ${student.inscripcion_registrada_por}` : ""}`
        : "Pendiente",
      student.mes_pagado
        ? `Pagado · ${money(student.mes_monto)} · ${methods[student.mes_metodo] || student.mes_metodo}${student.mes_registrado_por ? ` · Cobró: ${student.mes_registrado_por}` : ""}`
        : "Pendiente",
      student.origen === "MANUAL" ? `Administración · ${student.registrado_por}` : "Página web",
    ]),
    `Estado de Súper Chaca para ${schoolData.periodo}. El cobro web inicial incluye inscripción y primer mes.`,
  );
}

async function initSchoolAdmin() {
  const form = $("#school-student-form");
  if (!form || !catalog) return;
  $("#school-student-date").value = catalog.hoy;
  $("#school-student-date").max = catalog.hoy;
  $("#school-filter-month").value = catalog.hoy.slice(0, 7);
  $("#school-payment-month").value = catalog.hoy.slice(0, 7);
  const enrollment = $("#school-student-enrollment");
  const toggleEnrollment = () => {
    const paid = enrollment.value === "SI";
    $$('[data-school-enrollment-payment]').forEach((field) => { field.hidden = !paid; });
    [$("#school-student-amount"), $("#school-student-method")].forEach((input) => {
      input.disabled = !paid;
      input.required = paid;
    });
  };
  enrollment.addEventListener("change", toggleEnrollment);
  toggleEnrollment();
  const kind = $("#school-payment-kind");
  const toggleMonth = () => {
    const monthly = kind.value === "MENSUALIDAD";
    $("#school-payment-month-field").hidden = !monthly;
    $("#school-payment-month").disabled = !monthly;
    $("#school-payment-month").required = monthly;
  };
  kind.addEventListener("change", toggleMonth);
  toggleMonth();
  [["school-student-toggle", "school-student-form", "school-payment-form"],
   ["school-payment-toggle", "school-payment-form", "school-student-form"]].forEach(([buttonId, formId, otherId]) => {
    $("#" + buttonId).addEventListener("click", () => {
      const target = $("#" + formId);
      target.hidden = !target.hidden;
      $("#" + otherId).hidden = true;
      $("#school-student-toggle").setAttribute("aria-expanded", String(!$("#school-student-form").hidden));
      $("#school-payment-toggle").setAttribute("aria-expanded", String(!$("#school-payment-form").hidden));
      if (!target.hidden) $("input,select", target).focus();
    });
  });
  $("#school-filter-month").addEventListener("change", async () => {
    try { await loadSchoolAdmin(); } catch (error) { showMessage(error.message); }
  });
  ["#school-filter-status", "#school-filter-category", "#school-filter-name"].forEach((selector) =>
    $(selector).addEventListener(selector.endsWith("name") ? "input" : "change", renderSchoolAdmin));
  $("#school-filter-lifecycle").addEventListener("change", renderSchoolAdmin);
  $("#school-manage-student").addEventListener("change", () => { voidPreview = null; renderSchoolManagement(); });
  for (const [buttonId, action] of [["school-retire", "retire"], ["school-restore", "restore"]]) {
    $("#" + buttonId).addEventListener("click", async () => {
      const student = schoolData.alumnos.find((row) => row.id === $("#school-manage-student").value);
      if (!student) return;
      const message = action === "retire"
        ? `¿Retirar a ${student.alumno} de la lista activa? Sus pagos seguirán registrados y contarán en las finanzas.`
        : `¿Reactivar a ${student.alumno}? Sus pagos anteriores se conservarán.`;
      if (!confirm(message)) return;
      const button = $("#" + buttonId);
      button.disabled = true;
      try {
        const result = await api(`/admin/school/students/${student.id}/${action}`, {});
        await Promise.all([loadSchoolAdmin(), loadReports()]);
        showMessage(result.message, "success");
      } catch (error) { showMessage(error.message); }
      finally { button.disabled = false; }
    });
  }
  let voidPreview = null;
  $("#school-void-toggle").addEventListener("click", async () => {
    const student = schoolData.alumnos.find((row) => row.id === $("#school-manage-student").value);
    if (!student) return;
    try {
      voidPreview = await api(`/admin/school/students/${student.origen.toLowerCase()}/${student.id.split(":")[1]}/void-preview`);
      $("#school-void-preview").textContent = `Solo para pruebas: se anularán ${voidPreview.cantidad} cobro(s) por ${money(voidPreview.total)} de ${voidPreview.alumno}. Dejarán de contar como ingresos; las filas quedarán auditadas.`;
      $("#school-void-test-form").hidden = false;
      $("#school-void-phrase").focus();
    } catch (error) { showMessage(error.message); }
  });
  bindForm("#school-void-test-form", async (data) => {
    const student = schoolData.alumnos.find((row) => row.id === $("#school-manage-student").value);
    if (!student || !voidPreview) throw new Error("Actualiza la vista previa de la prueba.");
    if (!confirm(`Última confirmación: ¿anular el registro de prueba de ${student.alumno} y excluir ${money(voidPreview.total)} de los ingresos?`)) return;
    const result = await api(`/admin/school/students/${student.origen.toLowerCase()}/${student.id.split(":")[1]}/void-test`,
      {...data, cantidad: Number(voidPreview.cantidad), total: voidPreview.total});
    voidPreview = null;
    $("#school-filter-lifecycle").value = "ACTIVOS";
    await Promise.all([loadSchoolAdmin(), loadReports()]);
    showMessage(result.message, "success");
  });
  bindForm("#school-student-form", async (data) => {
    data.inscripcion_pagada = data.inscripcion_pagada === "SI";
    if (!confirm(`¿Registrar a ${data.alumno} en ${data.categoria}${data.inscripcion_pagada ? ` y confirmar ${money(data.monto_inscripcion)} recibidos` : " con la inscripción pendiente"}?`)) return;
    const result = await api("/admin/school/students", data);
    form.reset();
    $("#school-student-date").value = catalog.hoy;
    toggleEnrollment();
    await Promise.all([loadSchoolAdmin(), loadReports()]);
    showMessage(result.message, "success");
  });
  bindForm("#school-payment-form", async (data, paymentForm) => {
    const student = schoolData.alumnos.find((row) => row.id === `manual:${data.alumno_id}`);
    if (!student) throw new Error("Selecciona un alumno manual.");
    if (!confirm(`¿Registrar ${money(data.monto)} de ${student.alumno} por ${data.tipo === "INSCRIPCION" ? "inscripción" : `mensualidad de ${data.periodo}`} en ${methods[data.metodo]}?`)) return;
    const result = await api("/admin/school/payments", data);
    paymentForm.reset();
    $("#school-payment-month").value = $("#school-filter-month").value;
    toggleMonth();
    await Promise.all([loadSchoolAdmin(), loadReports()]);
    showMessage(result.message, "success");
  });
  await loadSchoolAdmin();
}

// Presenta las inscripciones web sin mezclar sus datos con la caja de Copa Castell.
function renderTournamentTeams() {
  const host = $("#admin-tournament-teams");
  if (!host || !reportData) return;
  const teams = reportData.equipos_torneo || [];
  const players = reportData.jugadores_torneo || [];
  const queryValue = $("#admin-team-search")?.value.trim().toLocaleLowerCase("es") || "";
  const visibleTeams = teams.filter((team) => {
    const roster = players.filter((player) => String(player.equipo_id) === String(team.id));
    const searchable = [
      team.nombre,
      team.torneo,
      team.representante,
      team.email,
      team.telefono,
      ...roster.flatMap((player) => [player.nombre, player.cedula, player.numero_camiseta]),
    ].join(" ").toLocaleLowerCase("es");
    return !queryValue || searchable.includes(queryValue);
  });
  const confirmed = teams.filter((team) => team.estado === "CONFIRMADO").length;
  $("#admin-team-stats").innerHTML = [
    ["Equipos registrados", teams.length],
    ["Inscripciones confirmadas", confirmed],
    ["Jugadores registrados", players.length],
  ].map(([label, value]) => `<div class="stat"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`).join("");
  $("#admin-team-count").textContent = `${visibleTeams.length} de ${teams.length} equipos visibles.`;
  const stateLabels = {CONFIRMADO: "Confirmado", PENDIENTE: "Pendiente", CANCELADO: "Cancelado"};
  host.innerHTML = visibleTeams.length
    ? visibleTeams.map((team) => {
      const roster = players.filter((player) => String(player.equipo_id) === String(team.id));
      const rosterMarkup = roster.length
        ? `<div class="admin-player-list">${roster.map((player) => `<article class="admin-player-row${player.foto_id ? " con-foto" : ""}">${player.foto_id ? `<img class="admin-player-photo" src="${teamImage(team.id, player.foto_id)}" alt="Foto de ${esc(player.nombre)}" loading="lazy" width="48" height="60" />` : ""}<span class="admin-shirt-badge">#${esc(player.numero_camiseta)}</span><div><strong>${esc(player.nombre)}</strong><small>Cédula ${esc(player.cedula)} · N.º de lista ${esc(player.posicion)}</small></div></article>`).join("")}</div>`
        : '<div class="empty-state"><p>Este equipo todavía no ha registrado jugadores.</p></div>';
      return `<details class="panel admin-team-card">
        <summary>
          <span><small>${esc(team.torneo)}</small><strong>${esc(team.nombre)}</strong></span>
          <span class="admin-team-summary-meta"><span class="status-pill status-${esc(team.estado.toLowerCase())}">${esc(stateLabels[team.estado] || team.estado)}</span><b>${esc(team.jugadores_registrados)} / ${esc(team.max_jugadores)}</b></span>
        </summary>
        <div class="admin-team-details">
          ${team.logo_id ? `<img class="admin-team-logo" src="${teamImage(team.id, team.logo_id)}" alt="Logo de ${esc(team.nombre)}" loading="lazy" width="96" height="96" />` : ""}
          <div class="admin-team-owner">
            <div><small>Representante</small><strong>${esc(team.representante)}</strong></div>
            <div><small>Correo</small><a href="mailto:${esc(team.email)}">${esc(team.email)}</a></div>
            <div><small>Celular</small><a href="tel:${esc(team.telefono)}">${esc(team.telefono)}</a></div>
            <div><small>Registro</small><strong>${esc(dates(team.creado_en))}</strong></div>
          </div>
          <h3>Lista de jugadores</h3>
          ${rosterMarkup}
          <div class="admin-team-danger-zone">
            <div>
              <strong>Eliminar inscripción de prueba</strong>
              <p>Retira el equipo y sus jugadores, libera el cupo y conserva únicamente la auditoría administrativa.</p>
            </div>
            <button class="btn danger small" type="button" data-delete-test-team="${esc(team.id)}" data-team-name="${esc(team.nombre)}">Eliminar equipo</button>
          </div>
        </div>
      </details>`;
    }).join("")
    : '<div class="empty-state"><p>No hay equipos que coincidan con la búsqueda.</p></div>';
  $$('[data-delete-test-team]', host).forEach((button) => button.addEventListener("click", async () => {
    const name = button.dataset.teamName;
    if (!confirm(`¿Eliminar el equipo de prueba “${name}”?\n\nSe retirarán sus jugadores y el cupo volverá a estar disponible.`)) return;
    const typed = prompt(`Para confirmar, escribe exactamente el nombre del equipo:\n${name}`);
    if (typed === null) return;
    if (typed.trim() !== name) {
      showMessage("El nombre no coincide. No se eliminó ningún equipo.", "error");
      return;
    }
    button.disabled = true;
    const endpoint = `/admin/tournament-teams/${button.dataset.deleteTestTeam}/delete-test`;
    try {
      const result = await api(endpoint, {confirmacion: typed.trim()});
      await loadReports();
      showMessage(result.message, "success");
    } catch (error) {
      button.disabled = false;
      // Si el equipo tiene un pago de prueba, la cuenta propietaria puede forzar el borrado.
      if (session.usuario?.puede_crear_admins && /cobro relacionado/i.test(error.message)) {
        if (!confirm(`“${name}” tiene un pago registrado. Como fue una prueba, puedes borrarlo junto con ese pago.

Esto no se puede deshacer. ¿Continuar?`)) return;
        const password = prompt("Escribe tu contraseña de administrador para forzar el borrado:");
        if (!password) return;
        button.disabled = true;
        try {
          const result = await api(endpoint, {confirmacion: typed.trim(), forzar: true, password});
          await loadReports();
          showMessage(result.message, "success");
        } catch (forceError) {
          button.disabled = false;
          showMessage(forceError.message, "error");
        }
      } else {
        showMessage(error.message, "error");
      }
    }
  }));
}
$("#admin-team-search")?.addEventListener("input", renderTournamentTeams);

// Carga reportes administrativos
async function loadReports(filters = {}) {
  needUser();
  reportData = await api(`/admin/reports?${new URLSearchParams(filters)}`);
  $("#admin-content").hidden = false;
  renderTournamentTeams();
  const finance = reportData.finanzas;
  const manualPaid = reportData.reservas_manuales_cobradas || {};
  $("#manual-payment-stats").innerHTML = [
    ["Efectivo recibido · reservas manuales", manualPaid.EFECTIVO || 0],
    ["Transferencias recibidas · reservas manuales", manualPaid.TRANSFERENCIA || 0],
  ].map(([label, amount]) => `<div class="stat"><span>${esc(label)}</span><strong>${esc(money(amount))}</strong></div>`).join("");
  $("#finance-stats").innerHTML = [
    ["RESERVAS", "Reservas"],
    ["TORNEOS", "Torneos"],
    ["SUPER_CHACA", "Súper Chaca"],
    ["GENERAL", "Total general"],
  ].map(([key, title]) => {
    const values = finance[key];
    const school = key === "SUPER_CHACA"
      ? `<p>Inscripciones: ${esc(money(values.inscripciones))} · Mensualidades: ${esc(money(values.mensualidades))}</p>`
      : "";
    return `<div class="stat"><span>${esc(title)}</span><p>Ingresó: ${esc(money(values.ingresos))}</p><p>Gastos: ${esc(money(values.gastos))}</p><strong class="${Number(values.saldo) < 0 ? "finance-negative" : ""}">Saldo: ${esc(money(values.saldo))}</strong>${school}</div>`;
  }).join("");
  $("#expenses-report").innerHTML = table(
    ["Fecha", "Sale de", "Concepto", "Monto", "Registrado por", "Estado"],
    reportData.gastos.map((g) => [
      dates(g.fecha_gasto),
      expenseCategories[g.categoria],
      g.concepto,
      money(g.monto),
      g.registrado_por,
      g.anulado_en ? `Anulado por ${g.anulado_por || "administración"}: ${g.motivo_anulacion}` : "Activo",
    ]),
    "Gastos registrados, incluidos los anulados para auditoría.",
  );
  const activeExpenses = reportData.gastos.filter((g) => !g.anulado_en);
  $("#expenses-actions").innerHTML = activeExpenses.length
    ? `<details class="panel"><summary>Corregir gastos registrados</summary><p class="small-text muted">La anulación conserva el registro original y devuelve el monto al saldo calculado.</p>${activeExpenses.map((g) => `<article class="cash-item"><div><h3>${esc(g.concepto)}</h3><p>${esc(expenseCategories[g.categoria])} · ${esc(dates(g.fecha_gasto))} · ${esc(money(g.monto))}</p></div><button class="btn secondary" type="button" data-void-expense="${esc(g.id)}">Anular gasto</button></article>`).join("")}</details>`
    : "";
  $$('[data-void-expense]', $("#expenses-actions")).forEach((button) =>
    button.addEventListener("click", async () => {
      const expense = activeExpenses.find((g) => String(g.id) === button.dataset.voidExpense);
      if (!expense) return;
      const reason = prompt(`Motivo para anular “${expense.concepto}” (${money(expense.monto)}):`);
      if (reason === null) return;
      if (reason.trim().length < 3 || reason.trim().length > 250) {
        showMessage("Escribe un motivo de 3 a 250 caracteres.");
        return;
      }
      if (!confirm("¿Confirmas la anulación? El registro permanecerá visible y el saldo se recalculará.")) return;
      button.disabled = true;
      try {
        const result = await api(`/admin/expenses/${encodeURIComponent(expense.id)}/void`, {motivo: reason.trim()});
        await loadReports();
        showMessage(result.message, "success");
      } catch (error) {
        showMessage(error.message);
        button.disabled = false;
      }
    }),
  );
  const transferHost = $("#transfer-report");
  const transfers = reportData.transferencias_pendientes || [];
  transferHost.innerHTML = transfers.length
    ? transfers.map((o) => `<article class="cash-item"><div><h3>${o.descripcion.startsWith("Reserva manual · ") ? `Reserva manual · ${esc(o.titular)}` : esc(o.titular)}</h3><p>${esc(o.descripcion)}</p><p>Referencia: ${esc(o.referencia_transferencia || "sin referencia (registro manual)")}</p><strong>${esc(money(o.monto))} · Pendiente de revisión</strong></div><div class="actions"><button class="btn" type="button" data-transfer-action="approve-transfer" data-order="${esc(o.id)}">Aprobar abono recibido</button><button class="btn secondary" type="button" data-transfer-action="reject-transfer" data-order="${esc(o.id)}">Rechazar</button></div></article>`).join("")
    : '<p class="muted">No hay transferencias pendientes de revisión.</p>';
  $$('[data-transfer-action]', transferHost).forEach((button) => button.addEventListener('click', async () => {
    const order = transfers.find((o) => o.id === button.dataset.order);
    if (!order) return;
    const action = button.dataset.transferAction;
    const data = {revision: order.revision_pago};
    if (action === "approve-transfer") {
      if (!confirm(`¿Comprobaste en tu banco el abono de ${money(order.monto)} por ${order.descripcion}${order.referencia_transferencia ? `, referencia ${order.referencia_transferencia}` : ""}? Solo aprueba si recibiste el dinero. Se volverá a revisar la disponibilidad.`)) return;
    } else {
      const reason = prompt("Escribe el motivo del rechazo. El cliente podrá verlo en su actividad.");
      if (reason === null) return;
      data.motivo = reason.trim();
      if (data.motivo.length < 3 || data.motivo.length > 250) {
        showMessage("Escribe un motivo de 3 a 250 caracteres.");
        return;
      }
    }
    button.disabled = true;
    try {
      const result = await api(`/admin/orders/${encodeURIComponent(order.id)}/${action}`, data);
      await loadReports(filters);
      showMessage(result.message, "success");
    } catch (error) {
      showMessage(error.message);
      button.disabled = false;
    }
  }));
  const cashHost = $("#cash-report");
  cashHost.innerHTML = reportData.efectivo_pendiente.length
    ? reportData.efectivo_pendiente.map((o) => `<article class="cash-item"><div><h3>${o.descripcion.startsWith("Reserva manual · ") ? `Reserva manual · ${esc(o.titular)}` : esc(o.titular)}</h3><p>${esc(o.descripcion)}</p><strong>${esc(money(o.monto))} · Efectivo pendiente</strong></div><button class="btn" type="button" data-collect-cash="${esc(o.id)}">Registrar efectivo recibido</button></article>`).join("")
    : '<p class="muted">No hay pagos en efectivo pendientes.</p>';
  $$('[data-collect-cash]', cashHost).forEach((button) => button.addEventListener('click', async () => {
    const order = reportData.efectivo_pendiente.find((o) => o.id === button.dataset.collectCash);
    if (!order || !confirm(`¿Confirmas que ya recibiste ${money(order.monto)} en efectivo por ${order.descripcion}? Se volverá a comprobar la disponibilidad antes de confirmar la operación.`)) return;
    button.disabled = true;
    try {
      const result = await api(`/admin/orders/${encodeURIComponent(order.id)}/collect-cash`, {});
      await loadReports(filters);
      showMessage(result.message, "success");
    } catch (error) {
      showMessage(error.message);
      button.disabled = false;
    }
  }));
  $("#email-report").innerHTML = table(
    ["Asunto", "Destinatario", "Estado", "Intentos", "Último resultado"],
    reportData.correos.map((mail) => [
      mail.asunto,
      mail.destinatario || "Registro anterior",
      mailStates[mail.estado_envio],
      mail.intentos,
      mail.ultimo_error || "—",
    ]),
  );
  const savedReceipts = reportData.correos.filter(
    (mail) => mail.estado_envio === "LOCAL" && mail.asunto === "Confirmación Arena Castell",
  );
  const receiptControls = $("#saved-receipt-controls");
  receiptControls.hidden = !savedReceipts.length;
  if (savedReceipts.length) {
    $("#saved-receipt-select").innerHTML = savedReceipts.map((mail) =>
      `<option value="${esc(mail.id)}">${esc(mail.destinatario || "Sin destinatario")} · ${esc(dates(mail.creado_en))} · #${esc(mail.id)}</option>`,
    ).join("");
    $("#queue-saved-receipt").onclick = async () => {
      const selected = $("#saved-receipt-select").value;
      if (!selected || !confirm("¿Poner este comprobante en cola de envío? Comprueba que el destinatario es correcto.")) return;
      const button = $("#queue-saved-receipt");
      button.disabled = true;
      try {
        const result = await api(`/admin/emails/${encodeURIComponent(selected)}/queue-receipt`, {});
        await loadReports(filters);
        showMessage(result.message, "success");
      } catch (error) {
        showMessage(error.message);
        button.disabled = false;
      }
    };
  }
  $("#reservations-report").innerHTML = table(
    [
      "Titular",
      "Correo",
      "Celular",
      "Cancha",
      "Fecha",
      "Horario",
      "Tipo",
      "Reserva",
      "Pago",
      "Forma de pago",
      "Valor",
      "Origen / contacto",
    ],
    reportData.reservas.map((r) => [
      r.manual ? `Administración · ${r.registrado_por}` : r.titular,
      r.manual ? "—" : r.email,
      r.manual ? "—" : r.telefono,
      r.cancha,
      dates(r.inicio),
      `${times(r.inicio)}–${times(r.fin)}`,
      events[r.tipo_evento],
      r.estado,
      r.estado_pago === "PAGADA" ? "Registrado" : r.estado_pago,
      methods[r.metodo_pagado || r.metodo_previsto] || "—",
      money(r.monto),
      r.manual ? `${r.detalle}${r.cobrado_por ? ` · Cobró: ${r.cobrado_por}` : ""}` : "Web",
    ]),
    "Todas las reservas de la cancha, confirmadas o pendientes.",
  );
  filterReservationsReport();
  const manualPending = reportData.reservas.filter(
    (r) => r.manual && r.estado === "CONFIRMADA" && r.estado_pago === "PENDIENTE",
  );
  $("#manual-reservation-corrections").hidden = !manualPending.length;
  $("#manual-reservation-actions").innerHTML = manualPending
    .map((r) => `<article class="cash-item"><div><h3>${esc(r.detalle)}</h3><p>${esc(dates(r.inicio))} · ${esc(times(r.inicio))}–${esc(times(r.fin))}</p></div><button class="btn secondary" type="button" data-cancel-manual="${esc(r.orden_id)}">Anular y liberar horario</button></article>`)
    .join("");
  $$('[data-cancel-manual]', $("#manual-reservation-actions")).forEach((button) =>
    button.addEventListener("click", async () => {
      const reservation = manualPending.find((r) => r.orden_id === button.dataset.cancelManual);
      if (!reservation || !confirm(`¿Anular la reserva manual de ${reservation.detalle}? El horario volverá a estar disponible.`)) return;
      button.disabled = true;
      try {
        const result = await api(`/admin/reservations/${encodeURIComponent(reservation.orden_id)}/cancel`, {});
        await loadReports();
        showMessage(result.message, "success");
      } catch (error) {
        showMessage(error.message);
        button.disabled = false;
      }
    }),
  );
  $("#operations-report").innerHTML = table(
    ["Fecha", "Titular", "Correo", "Servicio", "Detalle", "Estado", "Valor"],
    reportData.operaciones.map((o) => [
      dates(o.creado_en),
      o.descripcion.startsWith("Reserva manual · ") ? `Administración · ${o.titular}` : o.titular,
      o.email,
      kinds[o.tipo],
      o.descripcion,
      o.estado,
      money(o.monto),
    ]),
    "Reservas, inscripciones y mensualidades de todos los clientes.",
  );
  $("#admin-stats").innerHTML = [
    ["Pagos registrados", reportData.resumen.pagos],
    ["Reservas pagadas", reportData.resumen.reservas],
    ["Equipos inscritos", reportData.resumen.equipos],
  ]
    .map(
      ([label, value]) =>
        `<div class="stat"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`,
    )
    .join("");
  $("#admin-activity-report").innerHTML = table(
    ["Fecha y hora", "Administrador", "Acción", "Referencia"],
    (reportData.actividad_admin || []).map((item) => [
      `${dates(item.creado_en)} · ${times(item.creado_en)}`,
      `${item.administrador_nombre} · ${item.administrador_email}`,
      item.accion,
      item.referencia || "—",
    ]),
    "Últimas 40 acciones administrativas. No se incluyen datos del formulario ni contraseñas.",
  );
  $("#payments-report").innerHTML = table(
    ["Fecha", "Titular", "Servicio", "Método", "Monto", "Registrado por", "Estado"],
    reportData.pagos.map((p) => [
      dates(p.pagado_en),
      p.nombre,
      p.descripcion,
      methods[p.metodo],
      money(p.monto),
      p.registrado_por || "—",
      p.simulado ? "Simulado" : "Confirmado",
    ]),
    "Pagos registrados en el rango seleccionado.",
  );
  $("#occupancy-report").innerHTML = table(
    ["Cancha", "Mes", "Reservas", "Horas", "Importe registrado"],
    reportData.ocupacion.map((r) => [
      r.nombre,
      dates(r.mes),
      r.reservas,
      Number(r.horas).toFixed(1),
      money(r.ingresos_simulados),
    ]),
    "Ocupación mensual por cancha.",
  );
}
$("#export-report")?.addEventListener("click", () => {
  if (!reportData) return;
  const rows = [
    [
      "Fecha",
      "Titular",
      "Correo",
      "Servicio",
      "Método",
      "Monto USD",
      "Referencia",
      "Registrado por",
    ],
    ...reportData.pagos.map((p) => [
      p.pagado_en,
      p.nombre,
      p.email,
      p.descripcion,
      methods[p.metodo],
      p.monto,
      p.referencia,
      p.registrado_por || "",
    ]),
  ];
  // Evita fórmulas en CSV
  const safe = (value) => {
    let text = String(value ?? "");
    if (/^[=+@\-\t\r\n]/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  };
  const blob = new Blob(
    ["\uFEFF" + rows.map((row) => row.map(safe).join(",")).join("\r\n")],
    { type: "text/csv;charset=utf-8" },
  );
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = "arena-castell-pagos.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

// Inicia la página actual
async function initialize() {
  if (location.protocol === "file:") return;
  const results = await Promise.allSettled([api("/session"), api("/catalog")]);
  if (results[0].status === "fulfilled") {
    session = results[0].value;
  } else {
    session = { usuario: null, csrf: null };
  }
  sessionCheckedAt = Date.now();
  updateSessionUI();
  if (results[1].status === "fulfilled") catalog = results[1].value;
  const failure = results.find((r) => r.status === "rejected");
  if (failure) return;
  showOctoberPromo();
  showDecemberPromo();
  initHome();
  $$("[data-price]").forEach((el) => {
    const value = el.dataset.price === "tarifa_hora" && hourlyPromoApplies(catalog.hoy)
      ? hourlyPromoFor(catalog.hoy).tarifa_hora : catalog.canchas[0]?.[el.dataset.price];
    const usual = catalog.canchas[0]?.[el.dataset.price];
    const before = value && Number(value) < Number(usual) ? `<s class="precio-habitual">${esc(priceLabel(usual))}</s> ` : "";
    if (value) el.innerHTML = `${before}${esc(priceLabel(value))} <small>/ hora</small>`;
  });
  if ($("#birthday-package-total") && catalog.canchas[0])
    $("#birthday-package-total").textContent =
      `${priceLabel(Number(catalog.canchas[0].tarifa_cumpleanos) * 3)} por las 3 horas`;
  try {
    if (page === "reserva-form") await initReservation();
    if (page === "torneos" || page === "torneo-form") initTournaments();
    if (page === "escuela-form") initSchool();
    if (["payment", "confirmation", "torneo-review"].includes(page))
      await loadOrder();
    if (page === "profile") fillProfile();
    if (page === "history") await loadHistory();
    if (page === "team") await loadTeam();
    if (page === "admin") {
      await loadReports();
      initAdminWorkspace();
      initSecurityPanel();
      initAdminAccounts();
      initAdminReset();
      await initSchoolAdmin();
      initManualReservation();
      initExpenses();
      try { await initNavidadResults(); }
      catch (_) { $("#navidad-result-status").textContent = "No se pudieron cargar los partidos. Recarga la página para intentarlo de nuevo."; }
      await initCopaResults();
      await initCopaMvp();
      await initCopaCaja();
      await initRestaurante();
    }
  } catch (error) {
    showMessage(error.message);
  }
}
const boot = initialize();

async function refreshSessionUI() {
  try {
    session = await api("/session");
  } catch {}
  sessionCheckedAt = Date.now();
  updateSessionUI();
}

// Confirma la sesión al volver desde el historial o desde otra pestaña.
window.addEventListener("pageshow", (event) => {
  if (event.persisted) void refreshSessionUI();
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && Date.now() - sessionCheckedAt > 30_000) {
    void refreshSessionUI();
  }
});
