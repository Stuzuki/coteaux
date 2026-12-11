"use strict";
/* L'Imprévu (food truck) — vitrine + commande + fidélité + privatisation.
   Tout fonctionne côté navigateur (localStorage) : idéal pour une démo ou
   pour brancher plus tard un vrai back-office (paiement, cuisine, e-mails). */

// ================================================================
// Outils
// ================================================================
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const euro = (n) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pad = (n) => String(n).padStart(2, "0");
const round2 = (n) => Math.round(n * 100) / 100;
const MIN = 60e3;
const DAY_NAMES = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const fmtTime = (d) => `${d.getHours()}h${pad(d.getMinutes())}`;
const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hash = (str) => { let h = 2166136261; for (const c of str) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function dayLabel(d, now = new Date()) {
  const diff = Math.round((startOfDay(d) - startOfDay(now)) / 864e5);
  if (diff === 0) return "aujourd'hui";
  if (diff === 1) return "demain";
  return DAY_NAMES[d.getDay()];
}

let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
}

// ================================================================
// Contenu du site : tout vient de data/site.json (modifiable en admin)
// ================================================================
let site = null;          // contenu affiché (publié, ou brouillon en mode admin)
let published = null;     // dernière version publiée
let SCHEDULE = [], CATEGORIES = [], PRODUCTS = [], P = {}, OPTION_GROUPS = {};
let REWARDS = [], LEVELS = [], POINTS_PER_EURO = 10, WELCOME_POINTS = 0;
let EVENT_TYPES = [], FORMULAS = [], TRAVEL_FEE = 0, MIN_BILLING = 0;
let ORDER_CUTOFF = 15 * MIN, PREP_TIME = 20 * MIN, SLOT_STEP = 15 * MIN;

const TAGS = { best: ["Best-seller", "tag--best"], new: ["Nouveau", "tag--new"], veg: ["Végé", "tag--veg"], spicy: ["Relevé", "tag--spicy"] };
const ALLERGEN_NOTE = (p) => (p.allergens?.length ? `Allergènes : ${p.allergens.join(", ")}` : "Sans allergène majeur");

// Une image ne peut être qu'un fichier du site ou une image importée (data:image/…)
const safeImg = (src) => (typeof src === "string" && (/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(src) || /^[\w./-]+\.(png|jpe?g|webp|gif|svg)$/i.test(src)) && !src.includes("..") ? src : "");
function visual(p, cls = "") {
  const src = safeImg(p.image);
  return src ? `<img class="pimg ${cls}" src="${esc(src)}" alt="" loading="lazy" />` : `<span class="pemoji ${cls}">${esc(p.emoji || "🍽️")}</span>`;
}

function resolveGroup(g) {
  if (typeof g === "string") return OPTION_GROUPS[g] || null;
  return g && Array.isArray(g.choices) && g.choices.length ? g : null;
}

function applySite() {
  const s = site;
  SCHEDULE = s.schedule;
  CATEGORIES = s.categories;
  OPTION_GROUPS = s.optionGroups || {};
  PRODUCTS = s.products.map((p) => ({ ...p, tags: p.tags || [], allergens: p.allergens || [], removable: p.removable || [], groups: (p.groups || []).map(resolveGroup).filter((g) => g && g.choices?.length) }));
  P = Object.fromEntries(PRODUCTS.map((p) => [p.id, p]));
  REWARDS = (s.loyalty.rewards || []).filter((r) => P[r.pid]).sort((a, b) => a.pts - b.pts);
  LEVELS = [...(s.loyalty.levels || [{ min: 0, name: "Membre", emoji: "⭐" }])].sort((a, b) => a.min - b.min);
  POINTS_PER_EURO = Number(s.loyalty.pointsPerEuro) || 0;
  WELCOME_POINTS = Number(s.loyalty.welcome) || 0;
  EVENT_TYPES = s.events.types || [];
  FORMULAS = s.events.formulas || [];
  TRAVEL_FEE = Number(s.events.travelFee) || 0;
  MIN_BILLING = Number(s.events.minBilling) || 0;
  ORDER_CUTOFF = (Number(s.ordering.cutoffMin) || 0) * MIN;
  PREP_TIME = (Number(s.ordering.prepMin) || 0) * MIN;
  SLOT_STEP = Math.max(5, Number(s.ordering.slotMin) || 15) * MIN;
  if (state.points == null) { state.points = WELCOME_POINTS; save(); }
  state.cart = state.cart.filter((l) => P[l.pid]);
  const root = document.documentElement.style;
  const t = s.theme || {};
  if (t.red) { root.setProperty("--red", t.red); root.setProperty("--red-dark", `color-mix(in srgb, ${t.red} 82%, black)`); }
  if (t.yellow) root.setProperty("--yellow", t.yellow);
  if (t.green) root.setProperty("--green", t.green);
  if (t.bg) root.setProperty("--bg", t.bg);
  if (t.ink) root.setProperty("--ink", t.ink);
}

// ---------- Planning ----------
function servicesOn(date) {
  const day = SCHEDULE[date.getDay()];
  if (!day || !day.open) return [];
  return (day.services || []).filter(([a, b]) => a && b).map(([a, b]) => {
    const [ha, ma] = a.split(":").map(Number);
    const [hb, mb] = b.split(":").map(Number);
    return {
      start: new Date(date.getFullYear(), date.getMonth(), date.getDate(), ha, ma),
      end: new Date(date.getFullYear(), date.getMonth(), date.getDate(), hb, mb),
      place: day.place,
      address: day.address,
    };
  }).sort((x, y) => x.start - y.start);
}

function truckStatus(now = new Date()) {
  for (const s of servicesOn(now)) {
    if (now >= s.start && now < s.end) return { open: true, ...s, orderable: now < s.end - ORDER_CUTOFF };
  }
  for (let i = 0; i < 8; i++) {
    const next = servicesOn(addDays(now, i)).find((s) => s.start > now);
    if (next) return { open: false, next };
  }
  return { open: false };
}

// ---------- Options des produits ----------
const inMenu = (sel) => sel.formule && sel.formule !== "seul";
function defaultSel(p) {
  const sel = {};
  for (const g of p.groups) sel[g.id] = g.type === "one" ? g.choices[0].id : [];
  return sel;
}
const groupActive = (g, sel) => !g.menuOnly || inMenu(sel);
function unitPrice(p, sel) {
  let price = Number(p.price) || 0;
  for (const g of p.groups) {
    if (!groupActive(g, sel)) continue;
    const v = sel[g.id];
    const ids = g.type === "one" ? [v] : v || [];
    for (const id of ids) price += Number(g.choices.find((c) => c.id === id)?.price) || 0;
  }
  return round2(price);
}
function describe(p, sel, rm = []) {
  const parts = [];
  for (const g of p.groups) {
    if (!groupActive(g, sel)) continue;
    const v = sel[g.id];
    if (g.type === "one") {
      const c = g.choices.find((c) => c.id === v);
      if (c && (g.always || c !== g.choices[0])) parts.push(c.label);
    } else (v || []).forEach((id) => { const c = g.choices.find((c) => c.id === id); if (c) parts.push("+ " + c.label); });
  }
  rm.forEach((r) => parts.push("Sans " + r.toLowerCase()));
  return parts.join(" · ");
}

// ---------- Codes promo ----------
const findPromo = (code) => (site?.promos || []).find((p) => p.code && p.code.toUpperCase() === String(code || "").toUpperCase());
function promoLabel(p) {
  const v = Number(p.value) || 0;
  let s = p.type === "percent" ? `−${v} %` : `−${euro(v)}`;
  if (Number(p.min) > 0) s += ` dès ${euro(Number(p.min))} d'achat`;
  if (p.firstOrder) s += " sur la 1ʳᵉ commande";
  return s;
}
function applyPromo(code, sub) {
  const p = findPromo(code);
  if (!p || !p.active) return { err: "Ce code n'est plus valide." };
  if (p.firstOrder && state.orders.length) return { err: "Code réservé à la première commande." };
  if (sub < (Number(p.min) || 0)) return { err: `Encore ${euro(Number(p.min) - sub)} pour profiter de ce code.` };
  const v = Number(p.value) || 0;
  return { amount: p.type === "percent" ? round2((sub * v) / 100) : v };
}

// ================================================================
// État client (localStorage)
// ================================================================
const KEY = "tdc-state-v1";
const state = {
  cart: [], orders: [], points: null, lifetime: 0, coupons: [], favs: [],
  profile: { name: "", phone: "" }, bookings: [], promo: null, memberId: null,
};
try { Object.assign(state, JSON.parse(localStorage.getItem(KEY)) || {}); } catch {}
if (!state.memberId) state.memberId = `IMP-${Math.random().toString(36).slice(2, 6).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {} };

// ================================================================
// Panier
// ================================================================
const lineUnit = (l) => (l.coupon ? 0 : unitPrice(P[l.pid], l.sel));
const cartCount = () => state.cart.reduce((s, l) => s + l.qty, 0);
const cartSub = () => round2(state.cart.reduce((s, l) => s + lineUnit(l) * l.qty, 0));

function computeTotals() {
  const sub = cartSub();
  let discount = 0, promoErr = null;
  if (state.promo) {
    const r = applyPromo(state.promo, sub);
    if (r.err) promoErr = r.err; else discount = Math.min(r.amount, sub);
  }
  const total = round2(Math.max(0, sub - discount));
  return { sub, discount, total, promoErr, points: Math.floor(total) * POINTS_PER_EURO };
}

function addLine(pid, sel, rm, qty = 1, coupon = null) {
  const key = JSON.stringify([pid, sel, rm]);
  const same = !coupon && state.cart.find((l) => !l.coupon && JSON.stringify([l.pid, l.sel, l.rm]) === key);
  if (same) same.qty += qty;
  else state.cart.push({ uid: uid(), pid, sel, rm, qty, coupon });
  save();
  renderCart();
  bumpBadge();
}
function bumpBadge() {
  const b = $("#cartBadge");
  b.classList.remove("bump"); void b.offsetWidth; b.classList.add("bump");
}
function changeQty(u, d) {
  const l = state.cart.find((x) => x.uid === u);
  if (!l) return;
  l.qty += d;
  if (l.qty <= 0) state.cart = state.cart.filter((x) => x.uid !== u);
  save();
  renderAll();
}

function lineHTML(l, editable = true) {
  const p = P[l.pid];
  const d = describe(p, l.sel, l.rm);
  const price = l.coupon ? `<span class="free">Offert 🎁</span>` : euro(lineUnit(l) * l.qty);
  return `<li class="line">
    <div class="thumb" style="--bg:${bgOf(p)}">${visual(p)}</div>
    <div class="line__body">
      <div class="line__top"><b>${esc(p.name)}</b><span>${price}</span></div>
      ${d ? `<p class="line__desc">${esc(d)}</p>` : ""}
      ${editable ? `<div class="line__actions">
        ${l.coupon ? `<button class="link" data-qty="-1" data-uid="${l.uid}">Retirer</button>` : `
        <div class="qty qty--sm"><button data-qty="-1" data-uid="${l.uid}" aria-label="Retirer un">${l.qty === 1 ? "🗑" : "−"}</button><span>${l.qty}</span><button data-qty="1" data-uid="${l.uid}" aria-label="Ajouter un">+</button></div>
        ${p.groups.length || p.removable.length ? `<button class="link" data-edit="${l.uid}">Modifier</button>` : ""}`}
      </div>` : `<p class="line__desc">× ${l.qty}</p>`}
    </div>
  </li>`;
}

function renderCart() {
  const n = cartCount();
  const t = computeTotals();
  $("#cartBadge").textContent = n;
  $("#cartBadge").hidden = n === 0;
  $("#cartbarCount").textContent = n;
  $("#cartbarTotal").textContent = euro(t.total);
  $("#cartbar").hidden = n === 0 || ["commande"].includes(currentRoute);
  $("#cartTotal").textContent = euro(t.total);
  $("#goCheckout").disabled = n === 0;
  $("#cartLines").innerHTML = n
    ? state.cart.map((l) => lineHTML(l)).join("")
    : `<li class="empty"><span>🛒</span><p>Votre panier est vide.</p><a href="#/menu" class="btn btn--primary" data-close>Voir la carte</a></li>`;
  // Suggestions façon « Et avec ceci ? »
  const inCart = new Set(state.cart.map((l) => l.pid));
  const ups = (site.upsell || []).filter((id) => P[id] && P[id].available !== false && !inCart.has(id)).slice(0, 3);
  $("#upsell").innerHTML = n && ups.length
    ? `<h3 class="upsell__title">Et avec ceci ?</h3><div class="upsell">${ups.map((id) => `
        <button class="upsell__item" data-quick="${esc(id)}"><span class="thumb" style="--bg:${bgOf(P[id])}">${visual(P[id])}</span><span>${esc(P[id].name)}</span><b>+ ${euro(Number(P[id].price))}</b></button>`).join("")}</div>`
    : "";
}

// ================================================================
// Fiche produit (personnalisation)
// ================================================================
const sheet = { p: null, sel: null, rm: [], qty: 1, editing: null };

function openProduct(pid, editUid = null) {
  const p = P[pid];
  const line = editUid && state.cart.find((l) => l.uid === editUid);
  sheet.p = p;
  sheet.sel = line ? structuredClone(line.sel) : defaultSel(p);
  sheet.rm = line ? [...line.rm] : [];
  sheet.qty = line ? line.qty : 1;
  sheet.editing = line ? editUid : null;
  const fav = state.favs.includes(p.id);
  $("#productBody").innerHTML = `
    <div class="ps-hero" style="--bg:${bgOf(p)}">${visual(p, "ps-visual")}</div>
    <div class="ps-info">
      <div class="ps-title">
        <h2 id="psName">${esc(p.name)}</h2>
        <button class="fav ${fav ? "is-on" : ""}" id="psFav" aria-pressed="${fav}" aria-label="Ajouter aux favoris">${fav ? "♥" : "♡"}</button>
      </div>
      <div class="tags">${p.tags.map((t) => `<span class="tag ${TAGS[t][1]}">${TAGS[t][0]}</span>`).join("")}</div>
      <p>${esc(p.desc)}</p>
      <p class="ps-meta">${p.kcal} kcal · ${esc(ALLERGEN_NOTE(p))}</p>
    </div>
    <div id="psGroups"></div>`;
  renderGroups();
  $("#psAdd").dataset.mode = sheet.editing ? "edit" : "add";
  openSheet("#productSheet");
}

function renderGroups() {
  const { p, sel, rm } = sheet;
  let html = "";
  for (const g of p.groups) {
    if (!groupActive(g, sel)) continue;
    const isOne = g.type === "one";
    html += `<section class="opt"><header><h3>${g.label}</h3><span class="opt__hint">${isOne ? "1 choix" : `Jusqu'à ${g.max}`}</span></header>
      ${g.choices.map((c) => {
        const checked = isOne ? sel[g.id] === c.id : sel[g.id].includes(c.id);
        return `<label class="opt__row">
          <input type="${isOne ? "radio" : "checkbox"}" name="g-${g.id}" value="${c.id}" data-group="${g.id}" ${checked ? "checked" : ""} />
          ${c.emoji ? `<span class="opt__emoji">${esc(c.emoji)}</span>` : ""}
          <span class="opt__label">${esc(c.label)}${c.sub ? `<small>${esc(c.sub)}</small>` : ""}</span>
          <span class="opt__price">${c.price ? "+ " + euro(c.price) : ""}</span>
        </label>`;
      }).join("")}</section>`;
  }
  if (p.removable?.length) {
    html += `<section class="opt"><header><h3>Retirer des ingrédients</h3></header><div class="chips">
      ${p.removable.map((r) => `<label class="chip-toggle"><input type="checkbox" data-rm="${esc(r)}" ${rm.includes(r) ? "checked" : ""}/><span>Sans ${esc(r.toLowerCase())}</span></label>`).join("")}
    </div></section>`;
  }
  $("#psGroups").innerHTML = html;
  updateSheetPrice();
}
function updateSheetPrice() {
  $("#psQty").textContent = sheet.qty;
  const total = unitPrice(sheet.p, sheet.sel) * sheet.qty;
  const off = sheet.p.available === false;
  $("#psAdd").disabled = off;
  $("#psAdd").textContent = off ? "Victime de son succès" : `${sheet.editing ? "Mettre à jour" : "Ajouter"} · ${euro(total)}`;
  $("#psMinus").disabled = sheet.qty <= 1;
}

$("#productSheet").addEventListener("change", (e) => {
  const t = e.target;
  if (t.dataset.group) {
    const g = sheet.p.groups.find((x) => x.id === t.dataset.group);
    if (g.type === "one") {
      sheet.sel[g.id] = t.value;
      if (g.id === "formule") return renderGroups(); // affiche/masque accompagnement & boisson
    } else {
      const arr = sheet.sel[g.id];
      if (t.checked) {
        if (arr.length >= g.max) { t.checked = false; return toast(`${g.max} choix maximum`); }
        arr.push(t.value);
      } else sheet.sel[g.id] = arr.filter((x) => x !== t.value);
    }
  }
  if (t.dataset.rm) {
    const r = t.dataset.rm;
    sheet.rm = t.checked ? [...sheet.rm, r] : sheet.rm.filter((x) => x !== r);
  }
  updateSheetPrice();
});
$("#psMinus").addEventListener("click", () => { sheet.qty = Math.max(1, sheet.qty - 1); updateSheetPrice(); });
$("#psPlus").addEventListener("click", () => { sheet.qty = Math.min(20, sheet.qty + 1); updateSheetPrice(); });
$("#psAdd").addEventListener("click", () => {
  const { p, sel, rm, qty, editing } = sheet;
  // On ne garde que les options actives (ex. pas de boisson si « Seul »)
  const clean = {};
  for (const g of p.groups) if (groupActive(g, sel)) clean[g.id] = sel[g.id];
  if (editing) {
    const l = state.cart.find((x) => x.uid === editing);
    if (l) Object.assign(l, { sel: clean, rm, qty });
    save(); renderAll();
    toast("Article mis à jour");
  } else {
    addLine(p.id, clean, rm, qty);
    toast(`${p.name} ajouté au panier`);
  }
  closeSheets();
});
$("#productBody").addEventListener("click", (e) => {
  if (e.target.closest("#psFav")) {
    const id = sheet.p.id;
    const on = !state.favs.includes(id);
    state.favs = on ? [...state.favs, id] : state.favs.filter((x) => x !== id);
    save();
    const b = $("#psFav");
    b.classList.toggle("is-on", on); b.textContent = on ? "♥" : "♡"; b.setAttribute("aria-pressed", on);
    toast(on ? "Ajouté à vos favoris" : "Retiré de vos favoris");
    if (currentRoute === "menu") renderMenu();
  }
});

// ================================================================
// Feuilles (modales)
// ================================================================
let lastFocus = null;
function openSheet(sel) {
  closeSheets(true);
  lastFocus = document.activeElement;
  const el = $(sel);
  el.hidden = false;
  $("#scrim").hidden = false;
  requestAnimationFrame(() => { el.classList.add("open"); $("#scrim").classList.add("open"); });
  document.body.classList.add("locked");
  setTimeout(() => el.querySelector("[data-close], button")?.focus({ preventScroll: true }), 50);
}
function closeSheets(instant = false) {
  const open = $$(".sheet").filter((s) => !s.hidden);
  if (!open.length) return;
  open.forEach((s) => s.classList.remove("open"));
  $("#scrim").classList.remove("open");
  document.body.classList.remove("locked");
  const done = () => { open.forEach((s) => (s.hidden = true)); $("#scrim").hidden = true; };
  instant ? done() : setTimeout(done, 260);
  if (!instant) lastFocus?.focus?.({ preventScroll: true });
}
$("#scrim").addEventListener("click", () => closeSheets());
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeSheets(); });

// ================================================================
// Accueil
// ================================================================
const bgOf = (p) => (/^#[0-9a-f]{3,8}$/i.test(p?.bg || "") ? p.bg : "#f3e6cf");
function productCard(p, compact = false) {
  const off = p.available === false;
  const price = Number(p.price) || 0;
  return `<article class="pcard ${compact ? "pcard--compact" : ""} ${off ? "pcard--off" : ""}" data-open="${esc(p.id)}" tabindex="0" role="button" aria-label="${esc(p.name)}, ${euro(price)}${off ? ", indisponible" : ""}">
    <div class="pcard__media" style="--bg:${bgOf(p)}">${visual(p)}${off ? `<i class="tag tag--off">Victime de son succès</i>` : TAGS[p.tags[0]] ? `<i class="tag ${TAGS[p.tags[0]][1]}">${TAGS[p.tags[0]][0]}</i>` : ""}</div>
    <div class="pcard__body">
      <h3>${esc(p.name)}</h3>
      ${compact ? "" : `<p>${esc(p.desc)}</p>`}
      <div class="pcard__foot"><b>${euro(price)}</b>${off ? "" : `<button class="plus" data-quick="${esc(p.id)}" aria-label="Ajouter ${esc(p.name)}">+</button>`}</div>
    </div>
  </article>`;
}

function renderHome() {
  const now = new Date();
  const st = truckStatus(now);
  const where = $("#whereCard");
  if (st.open) {
    where.innerHTML = `
      <div class="where__map" aria-hidden="true"><span class="pin">📍</span></div>
      <div class="where__body">
        <p class="live"><i></i>Ouvert maintenant · jusqu'à ${fmtTime(st.end)}</p>
        <h2>Aujourd'hui : ${esc(st.place)}</h2>
        <p class="muted">${esc(st.address)}</p>
        <div class="cta-row">
          ${st.orderable ? `<a href="#/menu" class="btn btn--primary">Commander pour tout de suite</a>` : `<span class="muted">Commandes en ligne terminées pour ce service.</span>`}
          <a class="btn btn--ghost" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(st.place + " " + st.address)}">Itinéraire</a>
        </div>
      </div>`;
  } else if (st.next) {
    const n = st.next;
    where.innerHTML = `
      <div class="where__map where__map--off" aria-hidden="true"><span class="pin">🌙</span></div>
      <div class="where__body">
        <p class="live live--off"><i></i>Fermé pour le moment</p>
        <h2>Prochain service ${dayLabel(n.start, now)} à ${fmtTime(n.start)}</h2>
        <p class="muted">${esc(n.place)} · ${esc(n.address)}</p>
        <div class="cta-row"><a href="#/menu" class="btn btn--primary">Précommander</a><a href="#/" data-scroll="planning" class="btn btn--ghost">Voir le planning</a></div>
      </div>`;
  }

  const styles = ["red", "yellow", "green", "dark"];
  $("#offers").innerHTML = (site.offers || []).map((o) => `
    <article class="offer offer--${styles.includes(o.style) ? o.style : "red"}">
      <span class="offer__emoji" aria-hidden="true">${esc(o.emoji || "")}</span>
      <p class="offer__kicker">${esc(o.kicker || "")}</p>
      <h3>${esc(o.title || "")}</h3>
      ${o.button ? `<button class="btn btn--light btn--sm" data-act="${esc(o.action || "go:menu")}">${esc(o.button)}</button>` : ""}
    </article>`).join("");
  $("#offersSection").hidden = !(site.offers || []).length;

  const best = (site.bestsellers || []).filter((id) => P[id]);
  $("#bestsellers").innerHTML = best.map((id) => productCard(P[id], true)).join("");
  $("#bestSection").hidden = !best.length;

  $("#planningList").innerHTML = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(now, i);
    const day = SCHEDULE[d.getDay()];
    const sv = day?.open ? (day.services || []).filter(([a, b]) => a && b) : [];
    const on = sv.length > 0;
    const label = i === 0 ? "Aujourd'hui" : i === 1 ? "Demain" : cap(DAY_NAMES[d.getDay()]);
    return `<div class="plan ${i === 0 ? "plan--today" : ""} ${on ? "" : "plan--off"}">
      <div class="plan__day"><b>${label}</b><span>${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 4)}.</span></div>
      ${on ? `<div class="plan__place"><b>${esc(day.place)}</b><span>${esc(day.address)}</span></div>
        <div class="plan__hours">${sv.map(([a, b]) => `<span>${esc(a.replace(":", "h"))} – ${esc(b.replace(":", "h"))}</span>`).join("")}</div>`
        : `<div class="plan__place"><b>Jour de repos</b><span>Le truck ne sort pas ce jour-là</span></div>`}
    </div>`;
  }).join("");
}

// Textes fixes de la page (accueil, pied de page…), tous modifiables en admin
function renderStatic() {
  const s = site, b = s.brand, h = s.hero;
  const setText = (sel, v) => { const el = $(sel); if (el) el.textContent = v ?? ""; };
  $$(".brand__name").forEach((el) => (el.textContent = b.name));
  $$(".brand img").forEach((el) => (el.src = safeImg(b.logo) || "icons/icon-192.png"));
  $$(".brand").forEach((el) => el.setAttribute("aria-label", `${b.name}, accueil`));
  const logo = $(".hero__logo");
  logo.src = safeImg(b.logo) || "icons/icon-512.png";
  logo.alt = `Logo ${b.name}`;
  setText("#heroKicker", h.kicker);
  $("#heroTitle").innerHTML = `${esc(h.title)}${h.highlight ? ` <em>${esc(h.highlight)}</em>` : ""}.`;
  setText("#heroLead", h.lead);
  $("#heroFacts").innerHTML = (h.facts || []).map((f) => `<li><b>${esc(f.value)}</b><span>${esc(f.label)}</span></li>`).join("");
  $("#steps").innerHTML = (s.steps || []).map((st, i) => `<li><span>${i + 1}</span><h3>${esc(st.title)}</h3><p>${esc(st.text)}</p></li>`).join("");
  setText("#bannerKicker", s.banner.kicker);
  setText("#bannerTitle", s.banner.title);
  setText("#bannerText", s.banner.text);
  $("#storyArt").innerHTML = String(s.story.emojis || "").split(/\s+/).filter(Boolean).slice(0, 4).map((e) => `<span>${esc(e)}</span>`).join("");
  setText("#storyKicker", s.story.kicker);
  setText("#storyTitle", s.story.title);
  setText("#storyText", s.story.text);
  $("#reviews").innerHTML = (s.reviews || []).map((r) => `<blockquote><p>« ${esc(r.text)} »</p><cite>${esc(r.author)}</cite></blockquote>`).join("");
  $("#reviewsSection").hidden = !(s.reviews || []).length;
  $("#faqList").innerHTML = (s.faq || []).map((f) => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join("");
  $("#faqSection").hidden = !(s.faq || []).length;
  setText("#footerTagline", b.tagline);
  const tel = String(b.phone || "").replace(/[^\d+]/g, "");
  $("#footerContact").innerHTML = [
    b.phone ? `<li><a href="tel:${esc(tel)}">${esc(b.phone)}</a></li>` : "",
    b.email ? `<li><a href="mailto:${esc(b.email)}">${esc(b.email)}</a></li>` : "",
    /^https:\/\//.test(b.instagram || "") ? `<li><a href="${esc(b.instagram)}" target="_blank" rel="noopener">Instagram</a></li>` : "",
    /^https:\/\//.test(b.facebook || "") ? `<li><a href="${esc(b.facebook)}" target="_blank" rel="noopener">Facebook</a></li>` : "",
  ].join("");
  setText("#footerNote", b.footerNote);
  setText("#footerBrand", b.name);
  setText("#legalText", b.legal);
  $('meta[name="description"]').content = `${b.name} : ${b.tagline}`;
}

function renderStatusPill() {
  const st = truckStatus();
  const pill = $("#statusPill");
  pill.className = "status-pill " + (st.open ? "is-open" : "is-closed");
  pill.innerHTML = `<i></i>${st.open ? "Ouvert" : "Fermé"}`;
  pill.title = st.open ? `${st.place} jusqu'à ${fmtTime(st.end)}` : st.next ? `Réouvre ${dayLabel(st.next.start)} à ${fmtTime(st.next.start)}` : "";
}

// ================================================================
// La carte
// ================================================================
let menuQuery = "";
function renderMenu() {
  const cats = [...(state.favs.length ? [{ id: "favs", label: "Mes favoris", emoji: "♥" }] : []), ...CATEGORIES];
  $("#cats").innerHTML = cats.map((c, i) => `<button class="cat ${i === 0 ? "is-active" : ""}" data-cat="${esc(c.id)}" role="tab">${esc(c.emoji || "")} ${esc(c.label)}</button>`).join("");
  const q = menuQuery.trim().toLowerCase();
  if (q) {
    const found = PRODUCTS.filter((p) => (p.name + " " + p.desc).toLowerCase().includes(q));
    $("#menuList").innerHTML = `<section class="menu-sec"><h2>${found.length} résultat${found.length > 1 ? "s" : ""}</h2>
      <div class="grid">${found.map((p) => productCard(p)).join("") || `<p class="muted">Aucun produit ne correspond à « ${esc(menuQuery)} ».</p>`}</div></section>`;
    $("#cats").hidden = true;
    return;
  }
  $("#cats").hidden = false;
  $("#menuList").innerHTML = cats.map((c) => {
    const items = c.id === "favs" ? state.favs.map((id) => P[id]).filter(Boolean) : PRODUCTS.filter((p) => p.cat === c.id);
    return `<section class="menu-sec" id="cat-${c.id}" data-sec="${c.id}"><h2>${c.label}</h2><div class="grid">${items.map((p) => productCard(p)).join("")}</div></section>`;
  }).join("");
  observeSections();
}
let io;
function observeSections() {
  io?.disconnect();
  io = new IntersectionObserver((entries) => {
    for (const en of entries) {
      if (en.isIntersecting) {
        const id = en.target.dataset.sec;
        $$(".cat").forEach((b) => b.classList.toggle("is-active", b.dataset.cat === id));
        $(`.cat[data-cat="${id}"]`)?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
      }
    }
  }, { rootMargin: "-45% 0px -50% 0px" });
  $$(".menu-sec[data-sec]").forEach((s) => io.observe(s));
}
$("#cats").addEventListener("click", (e) => {
  const b = e.target.closest(".cat");
  if (!b) return;
  const sec = $(`#cat-${b.dataset.cat}`);
  const offset = $(".menu-head").offsetHeight + $(".topbar").offsetHeight - 4;
  window.scrollTo({ top: sec.getBoundingClientRect().top + scrollY - offset, behavior: "smooth" });
});
$("#menuSearch").addEventListener("input", (e) => { menuQuery = e.target.value; renderMenu(); });

// ================================================================
// Commande (checkout)
// ================================================================
let chosenSlot = null; // timestamp
let chosenDay = null;  // iso

function availableSlots(now = new Date()) {
  // Créneaux de 15 min sur les 7 prochains jours, certains déjà complets
  const days = [];
  for (let i = 0; i < 7; i++) {
    const d = addDays(now, i);
    const slots = [];
    for (const s of servicesOn(d)) {
      for (let t = s.start.getTime() + SLOT_STEP; t <= s.end.getTime() - ORDER_CUTOFF; t += SLOT_STEP) {
        if (t < now.getTime() + PREP_TIME) continue;
        slots.push({ t, full: hash(String(t)) % 7 === 0, place: s.place });
      }
    }
    if (slots.length) days.push({ d, iso: isoDay(d), slots });
  }
  return days;
}

function renderCheckout() {
  if (!state.cart.length) { location.hash = "#/menu"; return; }
  $("#checkoutLines").innerHTML = state.cart.map((l) => lineHTML(l)).join("");
  const st = truckStatus();
  const asapOk = st.open && st.orderable;
  const asap = $('input[name="when"][value="asap"]');
  asap.disabled = !asapOk;
  asap.closest("label").classList.toggle("is-disabled", !asapOk);
  if (!asapOk) $('input[name="when"][value="slot"]').checked = true;
  $("#checkoutWhere").innerHTML = asapOk
    ? `📍 Retrait au truck · <b>${esc(st.place)}</b>, ${esc(st.address)}`
    : `🌙 Le truck est fermé : programmez votre commande sur un prochain service.`;
  const f = $("#checkoutForm");
  if (!f.name.value) f.name.value = state.profile.name;
  if (!f.phone.value) f.phone.value = state.profile.phone;
  $("#promoInput").value = state.promo || "";
  renderSlots();
  renderTotals();
}

function renderSlots() {
  const slotMode = $('input[name="when"]:checked').value === "slot";
  $("#slotPicker").hidden = !slotMode;
  if (!slotMode) return;
  const days = availableSlots();
  if (!days.length) { $("#slotDays").innerHTML = `<p class="muted">Aucun créneau disponible cette semaine.</p>`; $("#slots").innerHTML = ""; return; }
  if (!days.some((d) => d.iso === chosenDay)) chosenDay = days[0].iso;
  $("#slotDays").innerHTML = days.map((d) => `<button type="button" class="day ${d.iso === chosenDay ? "is-active" : ""}" data-day="${d.iso}">
    <span>${cap(dayLabel(d.d)).slice(0, 4)}${dayLabel(d.d).length > 4 ? "." : ""}</span><b>${d.d.getDate()}</b></button>`).join("");
  const day = days.find((d) => d.iso === chosenDay);
  $("#slots").innerHTML = `<p class="muted slots__place">📍 ${esc(day.slots[0].place)}</p>` + day.slots.map((s) => `
    <button type="button" class="slot ${s.t === chosenSlot ? "is-active" : ""}" data-slot="${s.t}" ${s.full ? "disabled" : ""}>
      ${fmtTime(new Date(s.t))}${s.full ? "<small>complet</small>" : ""}</button>`).join("");
}

function renderTotals() {
  const t = computeTotals();
  $("#promoMsg").textContent = state.promo ? (t.promoErr || `✓ ${promoLabel(findPromo(state.promo))}`) : "";
  $("#promoMsg").className = "form-msg " + (t.promoErr ? "form-msg--err" : "form-msg--ok");
  $("#totals").innerHTML = `
    <div class="row"><span>Sous-total</span><span>${euro(t.sub)}</span></div>
    ${t.discount ? `<div class="row row--green"><span>Code ${esc(state.promo)}</span><span>− ${euro(t.discount)}</span></div>` : ""}
    <div class="row row--total"><span>Total</span><b>${euro(t.total)}</b></div>
    <div class="row row--pts"><span>⭐ Points fidélité gagnés</span><span>+ ${t.points}</span></div>`;
  $("#placeOrder").textContent = `Valider et ${$('input[name="pay"]:checked').value === "online" ? "payer" : "commander"} · ${euro(t.total)}`;
}

$("#checkoutForm").addEventListener("change", (e) => {
  if (e.target.name === "when") renderSlots();
  if (e.target.name === "pay") renderTotals();
});
$("#checkoutForm").addEventListener("click", (e) => {
  const day = e.target.closest("[data-day]");
  if (day) { chosenDay = day.dataset.day; chosenSlot = null; renderSlots(); }
  const slot = e.target.closest("[data-slot]");
  if (slot) { chosenSlot = Number(slot.dataset.slot); renderSlots(); }
});
$("#promoBtn").addEventListener("click", () => {
  const code = $("#promoInput").value.trim().toUpperCase();
  if (!code) { state.promo = null; save(); return renderTotals(); }
  if (!findPromo(code) || !findPromo(code).active) { $("#promoMsg").textContent = "Ce code n'existe pas."; $("#promoMsg").className = "form-msg form-msg--err"; return; }
  state.promo = code; save(); renderTotals(); renderCart();
});

$("#checkoutForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  const err = $("#checkoutErr");
  err.textContent = "";
  const when = f.when.value;
  const name = f.name.value.trim();
  const phone = f.phone.value.trim();
  if (!state.cart.length) return (location.hash = "#/menu");
  if (when === "slot" && !chosenSlot) return (err.textContent = "Choisissez un créneau de retrait.");
  if (when === "asap" && !truckStatus().orderable) return (err.textContent = "Le service se termine : choisissez un créneau.");
  if (!name) { f.name.focus(); return (err.textContent = "Indiquez votre prénom, on l'appellera au comptoir."); }
  if (phone.replace(/\D/g, "").length < 10) { f.phone.focus(); return (err.textContent = "Indiquez un numéro de téléphone valide."); }

  const t = computeTotals();
  if (t.promoErr) state.promo = null;
  const btn = $("#placeOrder");
  btn.disabled = true;
  if (f.pay.value === "online") {
    btn.innerHTML = `<span class="spinner"></span> Paiement sécurisé…`;
    await new Promise((r) => setTimeout(r, 1400));
  }
  const st = truckStatus();
  const slotDay = chosenSlot ? servicesOn(new Date(chosenSlot)).find((s) => chosenSlot >= s.start && chosenSlot <= s.end) : null;
  const order = {
    id: uid(),
    num: 100 + (hash(uid()) % 900),
    createdAt: Date.now(),
    when: when === "asap" ? "asap" : chosenSlot,
    place: when === "asap" ? st.place : slotDay?.place,
    name, phone, note: f.note.value.trim(),
    pay: f.pay.value,
    lines: state.cart.map((l) => ({ pid: l.pid, sel: l.sel, rm: l.rm, qty: l.qty, coupon: l.coupon, name: P[l.pid].name, desc: describe(P[l.pid], l.sel, l.rm), total: lineUnit(l) * l.qty })),
    sub: t.sub, discount: t.promoErr ? 0 : t.discount, total: t.promoErr ? t.sub : t.total,
    promo: t.promoErr ? null : state.promo,
    points: Math.floor(t.promoErr ? t.sub : t.total) * POINTS_PER_EURO,
  };
  state.orders.unshift(order);
  state.points += order.points;
  state.lifetime += order.points;
  for (const l of state.cart) if (l.coupon) { const c = state.coupons.find((c) => c.id === l.coupon); if (c) c.used = true; }
  state.cart = [];
  state.promo = null;
  state.profile = { name, phone };
  save();
  chosenSlot = null;
  f.reset();
  btn.disabled = false;
  justPlaced = order.id;
  location.hash = "#/commandes"; // le routeur (hashchange) affiche le suivi
  if ("Notification" in window && Notification.permission === "default") Notification.requestPermission().catch(() => {});
});

// ================================================================
// Suivi des commandes
// ================================================================
const STEPS = [
  { id: "received", label: "Reçue", icon: "🧾" },
  { id: "preparing", label: "En cuisine", icon: "👨‍🍳" },
  { id: "ready", label: "Prête", icon: "🔔" },
  { id: "done", label: "Récupérée", icon: "✅" },
];
// Démo : la préparation est accélérée (15 s puis 60 s) pour qu'on la voie avancer.
function orderStatus(o, now = Date.now()) {
  if (o.pickedAt) return "done";
  const slot = o.when === "asap" ? o.createdAt : o.when;
  if (now > slot + 3 * 60 * MIN) return "done";
  const start = o.arrivedAt ?? (o.when === "asap" ? o.createdAt : o.when - 10 * MIN);
  if (now < start) return "scheduled";
  const e = now - start;
  if (e < 15e3) return "received";
  if (e < 60e3) return "preparing";
  return "ready";
}
let justPlaced = null;
let lastSig = "";
const lastStatus = {};

function renderOrders() {
  const now = Date.now();
  const active = state.orders.filter((o) => orderStatus(o, now) !== "done");
  const past = state.orders.filter((o) => orderStatus(o, now) === "done");
  let html = "";
  if (!state.orders.length) {
    html = `<div class="card empty"><span>🧾</span><p>Aucune commande pour l'instant.</p><a href="#/menu" class="btn btn--primary">Commander</a></div>`;
  }
  for (const o of active) {
    const s = orderStatus(o, now);
    const idx = s === "scheduled" ? 0 : STEPS.findIndex((x) => x.id === s);
    const slotTxt = o.when === "asap" ? "Dès que possible" : `${cap(dayLabel(new Date(o.when)))} à ${fmtTime(new Date(o.when))}`;
    const headline = {
      scheduled: `Programmée · ${slotTxt}`,
      received: "Commande reçue par l'équipe",
      preparing: "En préparation… ça grésille !",
      ready: "C'est prêt ! Venez la chercher 🎉",
    }[s];
    html += `<article class="order card ${o.id === justPlaced ? "order--new" : ""} ${s === "ready" ? "order--ready" : ""}">
      ${o.id === justPlaced ? `<p class="order__thanks">Merci ${esc(o.name)} ! Votre commande est confirmée. +${o.points} points ⭐</p>` : ""}
      <div class="order__num"><span>Votre numéro</span><b>${o.num}</b></div>
      <p class="order__headline">${headline}</p>
      <ol class="stepper" style="--p:${idx / (STEPS.length - 1)}">
        ${STEPS.map((st, i) => `<li class="${i < idx ? "done" : i === idx ? "current" : ""}"><span>${st.icon}</span>${i === 0 && s === "scheduled" ? "Programmée" : st.label}</li>`).join("")}
      </ol>
      <dl class="order__meta">
        <div><dt>Retrait</dt><dd>${esc(slotTxt)}</dd></div>
        <div><dt>Lieu</dt><dd>${esc(o.place || "Au truck")}</dd></div>
        <div><dt>Paiement</dt><dd>${o.pay === "online" ? "Payé en ligne" : "À régler au truck"}</dd></div>
      </dl>
      <details class="order__lines"><summary>${o.lines.reduce((s, l) => s + l.qty, 0)} article(s) · ${euro(o.total)}</summary>
        <ul>${o.lines.map((l) => `<li><span>${l.qty} × ${esc(l.name)}${l.desc ? `<small>${esc(l.desc)}</small>` : ""}</span><span>${l.coupon ? "Offert" : euro(l.total)}</span></li>`).join("")}</ul>
      </details>
      <div class="cta-row">
        ${s === "scheduled" ? `<button class="btn btn--primary" data-arrive="${o.id}">Je suis arrivé·e, lancez la cuisson</button>` : ""}
        ${s === "ready" ? `<button class="btn btn--primary" data-picked="${o.id}">J'ai récupéré ma commande</button>` : ""}
      </div>
      <p class="fine">Démo : la préparation est simulée en accéléré.</p>
    </article>`;
  }
  if (past.length) {
    html += `<h2 class="h2-sm">Historique</h2><div class="history">${past.map((o) => `
      <article class="card hist">
        <div><b>N° ${o.num}</b><span class="muted"> · ${new Date(o.createdAt).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}</span>
        <p class="muted">${esc(o.lines.map((l) => `${l.qty}× ${l.name}`).join(", "))}</p></div>
        <div class="hist__right"><b>${euro(o.total)}</b><button class="btn btn--ghost btn--sm" data-reorder="${o.id}">Recommander</button></div>
      </article>`).join("")}</div>`;
  }
  $("#ordersList").innerHTML = html;
}

function ordersSignature(now = Date.now()) {
  return state.orders.map((o) => o.id + orderStatus(o, now)).join("|");
}

function tick() {
  const now = Date.now();
  for (const o of state.orders) {
    const s = orderStatus(o, now);
    if (lastStatus[o.id] && lastStatus[o.id] !== s && s === "ready") {
      toast(`🔔 Commande n° ${o.num} prête !`);
      navigator.vibrate?.([200, 100, 200]);
      if ("Notification" in window && Notification.permission === "granted" && document.hidden) {
        try { new Notification("L'Imprévu", { body: `Votre commande n° ${o.num} est prête !`, icon: "icons/icon-192.png" }); } catch {}
      }
    }
    lastStatus[o.id] = s;
  }
  const sig = ordersSignature(now);
  if (sig !== lastSig) {
    lastSig = sig;
    if (currentRoute === "commandes") renderOrders();
    $("#ordersDot").hidden = !state.orders.some((o) => orderStatus(o, now) !== "done");
  }
}

$("#ordersList").addEventListener("click", (e) => {
  const a = e.target.closest("[data-arrive]");
  if (a) { const o = state.orders.find((x) => x.id === a.dataset.arrive); o.arrivedAt = Date.now(); save(); toast("C'est parti, on lance la cuisson ! 🔥"); tick(); renderOrders(); }
  const p = e.target.closest("[data-picked]");
  if (p) { const o = state.orders.find((x) => x.id === p.dataset.picked); o.pickedAt = Date.now(); save(); toast("Bon appétit ! 😋"); justPlaced = null; tick(); renderOrders(); }
  const r = e.target.closest("[data-reorder]");
  if (r) {
    const o = state.orders.find((x) => x.id === r.dataset.reorder);
    let n = 0;
    for (const l of o.lines) if (!l.coupon && P[l.pid]) { addLine(l.pid, l.sel, l.rm, l.qty); n++; }
    toast(n ? "Commande ajoutée au panier" : "Ces produits ne sont plus disponibles");
    if (n) openSheet("#cartSheet");
  }
});

// ================================================================
// Fidélité
// ================================================================
function levelFor(pts) { return [...LEVELS].reverse().find((l) => pts >= l.min) || LEVELS[0] || { name: "Membre", emoji: "⭐" }; }
function fakeQR(seed) {
  // Motif décoratif façon QR code, unique par membre
  const n = 21; let cells = "";
  let h = hash(seed);
  const finder = (x, y) => [[0, 0], [n - 7, 0], [0, n - 7]].some(([fx, fy]) => x >= fx && x < fx + 7 && y >= fy && y < fy + 7);
  const finderOn = (x, y) => { for (const [fx, fy] of [[0, 0], [n - 7, 0], [0, n - 7]]) { const dx = x - fx, dy = y - fy; if (dx >= 0 && dx < 7 && dy >= 0 && dy < 7) return dx === 0 || dy === 0 || dx === 6 || dy === 6 || (dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4); } return false; };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
    const on = finder(x, y) ? finderOn(x, y) : h % 2 === 0;
    cells += `<i${on ? ' class="on"' : ""}></i>`;
  }
  return `<div class="qr">${cells}</div>`;
}

function renderLoyalty() {
  const lvl = levelFor(state.lifetime);
  const nextLvl = LEVELS.find((l) => l.min > state.lifetime);
  const nextReward = REWARDS.find((r) => r.pts > state.points);
  $("#loyaltyCard").innerHTML = `
    <div class="loyalty__top">
      <div>
        <p class="kicker kicker--light">${esc(lvl.emoji || "")} Membre ${esc(lvl.name)}</p>
        <p class="loyalty__pts"><b>${state.points}</b> points</p>
        ${nextReward ? `<p class="loyalty__next">Plus que ${nextReward.pts - state.points} pts pour : ${esc(nextReward.emoji || "")} ${esc(nextReward.label)}</p>` : `<p class="loyalty__next">Toutes les récompenses sont à votre portée !</p>`}
        <div class="bar"><span style="width:${Math.min(100, (state.points / (nextReward?.pts || state.points || 1)) * 100)}%"></span></div>
      </div>
      <div class="loyalty__qr">${fakeQR(state.memberId)}<small>${state.memberId}</small></div>
    </div>
    <p class="loyalty__foot">Montrez ce code au truck si vous payez sur place · 1 € = ${POINTS_PER_EURO} points${nextLvl ? ` · Niveau ${esc(nextLvl.name)} à ${nextLvl.min} pts cumulés (${state.lifetime})` : ""}</p>`;

  $("#rewards").innerHTML = REWARDS.map((r) => `
    <article class="reward card ${state.points >= r.pts ? "" : "is-locked"}">
      <span class="thumb" style="--bg:${bgOf(P[r.pid])}">${esc(r.emoji || "🎁")}</span>
      <div><b>${esc(r.label)}</b><p class="muted">${r.pts} points</p></div>
      <button class="btn btn--sm ${state.points >= r.pts ? "btn--primary" : "btn--ghost"}" data-redeem="${esc(r.id)}" ${state.points >= r.pts ? "" : "disabled"}>Échanger</button>
    </article>`).join("");

  const inCart = new Set(state.cart.map((l) => l.coupon).filter(Boolean));
  const coupons = state.coupons.filter((c) => !c.used);
  $("#coupons").innerHTML = coupons.length
    ? coupons.map((c) => {
        const r = REWARDS.find((x) => x.id === c.rid);
        if (!r) return "";
        return `<article class="coupon"><span class="coupon__emoji">${esc(r.emoji || "🎁")}</span><div><b>${esc(r.label)} offert</b><p class="muted">Valable sur votre prochaine commande</p></div>
          ${inCart.has(c.id) ? `<span class="tag tag--veg">Dans le panier</span>` : `<button class="btn btn--primary btn--sm" data-usecoupon="${c.id}">Utiliser</button>`}</article>`;
      }).join("")
    : `<p class="muted">Pas encore de coupon. Échangez vos points ci-dessus !</p>`;

  const f = $("#profileForm");
  f.name.value = state.profile.name;
  f.phone.value = state.profile.phone;
}
$("#rewards").addEventListener("click", (e) => {
  const b = e.target.closest("[data-redeem]");
  if (!b) return;
  const r = REWARDS.find((x) => x.id === b.dataset.redeem);
  if (state.points < r.pts) return;
  // Confirmation en deux temps (sans boîte de dialogue du navigateur)
  if (b.dataset.armed !== "1") {
    b.dataset.armed = "1";
    b.textContent = `Confirmer −${r.pts} pts`;
    setTimeout(() => { if (b.isConnected) { b.dataset.armed = ""; b.textContent = "Échanger"; } }, 4000);
    return;
  }
  state.points -= r.pts;
  state.coupons.push({ id: uid(), rid: r.id, used: false });
  save(); renderLoyalty();
  toast(`🎁 Coupon « ${r.label} » ajouté !`);
});
$("#coupons").addEventListener("click", (e) => {
  const b = e.target.closest("[data-usecoupon]");
  if (!b) return;
  const c = state.coupons.find((x) => x.id === b.dataset.usecoupon);
  const r = REWARDS.find((x) => x.id === c.rid);
  if (!r) return toast("Cette récompense n'existe plus.");
  const p = P[r.pid];
  const sel = { ...defaultSel(p), ...(r.menu && p.groups.some((g) => g.id === "formule") ? { formule: "menu" } : {}) };
  const clean = {};
  for (const g of p.groups) if (groupActive(g, sel)) clean[g.id] = sel[g.id];
  addLine(r.pid, clean, [], 1, c.id);
  renderLoyalty();
  toast(`${r.label} offert ajouté au panier`);
});
$("#profileForm").addEventListener("submit", (e) => {
  e.preventDefault();
  state.profile = { name: e.target.name.value.trim(), phone: e.target.phone.value.trim() };
  save();
  $("#profileMsg").textContent = "Profil enregistré ✓";
  setTimeout(() => ($("#profileMsg").textContent = ""), 2000);
});

// ================================================================
// Privatisation (réservation du truck)
// ================================================================
const booking = { month: 0, date: null, type: null, formula: "complet" };
function dateAvailability(d) {
  const today = startOfDay(new Date());
  if (d < addDays(today, 7)) return "past";
  const iso = isoDay(d);
  if (state.bookings.some((b) => b.date === iso)) return "full";
  const weekend = d.getDay() === 0 || d.getDay() === 6;
  const r = hash(iso) % 100;
  if (r < (weekend ? 40 : 12)) return "full";
  if (r < (weekend ? 60 : 22)) return "few";
  return "free";
}
function renderCalendar() {
  const now = new Date();
  const first = new Date(now.getFullYear(), now.getMonth() + booking.month, 1);
  const daysInMonth = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const lead = (first.getDay() + 6) % 7; // lundi en premier
  let cells = "";
  for (let i = 0; i < lead; i++) cells += `<span></span>`;
  for (let day = 1; day <= daysInMonth; day++) {
    const d = new Date(first.getFullYear(), first.getMonth(), day);
    const a = dateAvailability(d);
    const iso = isoDay(d);
    const dis = a === "past" || a === "full";
    cells += `<button type="button" class="cal__day is-${a} ${booking.date === iso ? "is-selected" : ""}" data-date="${iso}" ${dis ? "disabled" : ""} aria-label="${day} ${MONTHS[d.getMonth()]}${a === "full" ? ", complet" : ""}">${day}</button>`;
  }
  $("#calendar").innerHTML = `
    <div class="cal__head">
      <button type="button" class="icon-btn" data-month="-1" ${booking.month <= 0 ? "disabled" : ""} aria-label="Mois précédent">‹</button>
      <b>${cap(MONTHS[first.getMonth()])} ${first.getFullYear()}</b>
      <button type="button" class="icon-btn" data-month="1" ${booking.month >= 11 ? "disabled" : ""} aria-label="Mois suivant">›</button>
    </div>
    <div class="cal__grid cal__dow">${["L", "M", "M", "J", "V", "S", "D"].map((d) => `<span>${d}</span>`).join("")}</div>
    <div class="cal__grid">${cells}</div>
    ${booking.date ? `<p class="cal__picked">📅 ${cap(new Date(booking.date + "T12:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" }))}</p>` : ""}`;
}
function renderBooking() {
  renderCalendar();
  if (!FORMULAS.some((f) => f.id === booking.formula)) booking.formula = FORMULAS[0]?.id;
  const ev = site.events;
  const g = $("#bookingForm").guests;
  g.min = ev.minGuests; g.max = ev.maxGuests;
  $("#guestsHint").textContent = `de ${ev.minGuests} à ${ev.maxGuests}`;
  $("#eventTypes").innerHTML = EVENT_TYPES.map((t) => `<button type="button" class="chip ${booking.type === t ? "is-active" : ""}" data-type="${esc(t)}">${esc(t)}</button>`).join("");
  $("#formulas").innerHTML = FORMULAS.map((f) => `
    <label class="formula ${booking.formula === f.id ? "is-active" : ""}">
      <input type="radio" name="formula" value="${esc(f.id)}" ${booking.formula === f.id ? "checked" : ""} />
      ${f.best ? `<i class="tag tag--best">Le plus choisi</i>` : ""}
      <b>${esc(f.name)}</b><span class="muted">${esc(f.desc)}</span><strong>${euro(Number(f.pp) || 0)} <small>/ pers.</small></strong>
    </label>`).join("");
  renderQuote();
  renderMyBookings();
}
function renderQuote() {
  const f = $("#bookingForm");
  const { minGuests, maxGuests } = site.events;
  const guests = Math.min(maxGuests, Math.max(minGuests, Number(f.guests.value) || minGuests));
  const found = FORMULAS.find((x) => x.id === booking.formula);
  if (!found) { $("#quote").innerHTML = ""; return; }
  const formula = { ...found, name: esc(found.name), pp: Number(found.pp) || 0 };
  const food = Math.max(MIN_BILLING, guests * formula.pp);
  $("#quote").innerHTML = `
    <div class="row"><span>${formula.name} · ${guests} convives</span><span>${euro(guests * formula.pp)}</span></div>
    ${guests * formula.pp < MIN_BILLING ? `<div class="row row--muted"><span>Minimum de facturation</span><span>${euro(MIN_BILLING)}</span></div>` : ""}
    <div class="row"><span>Déplacement & installation</span><span>${euro(TRAVEL_FEE)}</span></div>
    <div class="row row--total"><span>Estimation TTC</span><b>${euro(food + TRAVEL_FEE)}</b></div>`;
}
function renderMyBookings() {
  $("#myBookings").innerHTML = state.bookings.length
    ? `<h2 class="h2-sm">Mes demandes</h2>` + state.bookings.map((b) => `
      <article class="card hist">
        <div><b>${esc(b.type)} · ${new Date(b.date + "T12:00").toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}</b>
        <p class="muted">${b.guests} convives · ${esc(b.formulaName)} · ${esc(b.place)}</p></div>
        <div class="hist__right"><span class="tag tag--new">Demande envoyée</span><small class="muted">Réf. ${b.ref}</small></div>
      </article>`).join("")
    : "";
}
$("#bookingForm").addEventListener("click", (e) => {
  const m = e.target.closest("[data-month]");
  if (m) { booking.month += Number(m.dataset.month); renderCalendar(); }
  const d = e.target.closest("[data-date]");
  if (d) { booking.date = d.dataset.date; renderCalendar(); }
  const t = e.target.closest("[data-type]");
  if (t) { booking.type = t.dataset.type; $$("#eventTypes .chip").forEach((c) => c.classList.toggle("is-active", c === t)); }
});
$("#bookingForm").addEventListener("input", (e) => {
  if (e.target.name === "formula") { booking.formula = e.target.value; $$(".formula").forEach((l) => l.classList.toggle("is-active", l.querySelector("input").checked)); }
  if (["guests", "formula"].includes(e.target.name)) renderQuote();
});
$("#bookingForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const f = e.target;
  const err = $("#bookingErr");
  const fail = (msg, el) => { err.textContent = msg; el?.focus(); el?.scrollIntoView({ block: "center", behavior: "smooth" }); };
  if (!booking.date) return fail("Choisissez une date dans le calendrier.", $("#calendar"));
  if (!booking.type) return fail("Quel type d'événement organisez-vous ?", $("#eventTypes"));
  const guests = Number(f.guests.value);
  if (!(guests >= site.events.minGuests && guests <= site.events.maxGuests)) return fail(`Le truck accueille de ${site.events.minGuests} à ${site.events.maxGuests} convives.`, f.guests);
  if (!f.place.value.trim()) return fail("Indiquez le lieu de l'événement.", f.place);
  if (!f.name.value.trim()) return fail("Indiquez votre nom.", f.name);
  if (f.phone.value.replace(/\D/g, "").length < 10) return fail("Indiquez un numéro de téléphone valide.", f.phone);
  if (!/^\S+@\S+\.\S+$/.test(f.email.value)) return fail("Indiquez une adresse e-mail valide.", f.email);
  err.textContent = "";
  const formula = FORMULAS.find((x) => x.id === booking.formula);
  if (!formula) return fail("Choisissez une formule.", $("#formulas"));
  state.bookings.unshift({
    ref: "R-" + (1000 + (hash(uid()) % 9000)), date: booking.date, type: booking.type, guests,
    service: f.service.value, place: f.place.value.trim(), formula: formula.id, formulaName: formula.name,
    name: f.name.value.trim(), phone: f.phone.value.trim(), email: f.email.value.trim(), message: f.message.value.trim(), createdAt: Date.now(),
  });
  save();
  toast("✅ Demande envoyée ! Réponse sous 24 h.");
  f.reset();
  Object.assign(booking, { date: null, type: null, formula: "complet" });
  renderBooking();
  $("#myBookings").scrollIntoView({ behavior: "smooth", block: "start" });
});

// ================================================================
// Routeur
// ================================================================
const ROUTES = { "": "accueil", menu: "menu", commande: "commande", commandes: "commandes", fidelite: "fidelite", reserver: "reserver", admin: "admin", mentions: "mentions" };
let currentRoute = "accueil";
function route() {
  const key = location.hash.replace(/^#\/?/, "").split(/[/?]/)[0];
  const name = ROUTES[key] ?? "accueil";
  const changed = name !== currentRoute;
  currentRoute = name;
  $$(".view").forEach((v) => (v.hidden = v.dataset.view !== name));
  $$("[data-route]").forEach((a) => a.classList.toggle("is-active", a.dataset.route === name));
  renderView();
  renderCart();
  if (changed) window.scrollTo({ top: 0 });
  if (name !== "commandes") justPlaced = null;
  const n = site.brand.name;
  document.title = { accueil: n, menu: `La carte · ${n}`, commande: `Commande · ${n}`, commandes: `Mes commandes · ${n}`, fidelite: `Fidélité · ${n}`, reserver: `Privatiser · ${n}`, admin: `Administration · ${n}`, mentions: `Mentions légales · ${n}` }[name];
}
function renderView() {
  ({ accueil: renderHome, menu: renderMenu, commande: renderCheckout, commandes: renderOrders, fidelite: renderLoyalty, reserver: renderBooking, admin: () => window.Admin?.render(), mentions: () => {} })[currentRoute]();
}
function renderAll() {
  renderCart();
  renderStatusPill();
  if (currentRoute === "commande" && !state.cart.length) { closeSheets(true); location.hash = "#/menu"; return; }
  renderView();
}
window.addEventListener("hashchange", () => { closeSheets(true); route(); });

// ================================================================
// Délégation globale
// ================================================================
document.addEventListener("click", (e) => {
  const quick = e.target.closest("[data-quick]");
  if (quick) {
    e.stopPropagation();
    const p = P[quick.dataset.quick];
    if (!p) return;
    if (p.available === false) return toast(`${p.name} : victime de son succès, revenez plus tard !`);
    if (p.groups.length || p.removable.length) return openProduct(p.id);
    addLine(p.id, {}, [], 1);
    return toast(`${p.name} ajouté au panier`);
  }
  const open = e.target.closest("[data-open]");
  if (open && P[open.dataset.open]) return openProduct(open.dataset.open);
  const edit = e.target.closest("[data-edit]");
  if (edit) { const l = state.cart.find((x) => x.uid === edit.dataset.edit); return openProduct(l.pid, l.uid); }
  const q = e.target.closest("[data-qty]");
  if (q) return changeQty(q.dataset.uid, Number(q.dataset.qty));
  const act = e.target.closest("[data-act]");
  if (act) {
    const [kind, val] = act.dataset.act.split(":");
    if (kind === "promo") {
      const pr = findPromo(val);
      if (!pr || !pr.active) return toast("Cette offre n'est plus disponible.");
      state.promo = pr.code; save(); toast(`Code ${pr.code} appliqué à votre prochaine commande ✓`); renderCart();
    }
    if (kind === "open" && P[val]) openProduct(val);
    if (kind === "go" && ["menu", "fidelite", "reserver", "commandes"].includes(val)) location.hash = "#/" + val;
    return;
  }
  const scroll = e.target.closest("[data-scroll]");
  if (scroll) {
    e.preventDefault();
    if (currentRoute !== "accueil") location.hash = "#/";
    setTimeout(() => $("#" + scroll.dataset.scroll)?.scrollIntoView({ behavior: "smooth" }), 60);
    return;
  }
  if (e.target.closest("[data-close]")) closeSheets();
});
document.addEventListener("keydown", (e) => {
  if ((e.key === "Enter" || e.key === " ") && e.target.matches?.("[data-open]") && P[e.target.dataset.open]) { e.preventDefault(); openProduct(e.target.dataset.open); }
});
$("#cartBtn").addEventListener("click", () => openSheet("#cartSheet"));
$("#cartbar").addEventListener("click", () => openSheet("#cartSheet"));
$("#goCheckout").addEventListener("click", () => { closeSheets(true); location.hash = "#/commande"; });

// ================================================================
// Démarrage
// ================================================================
$("#year").textContent = new Date().getFullYear();

// Le contenu publié est relu à chaque visite (avec un paramètre anti-cache)
async function fetchPublished() {
  const r = await fetch(`data/site.json?v=${Date.now()}`, { cache: "no-store" });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}
// Appelé après chaque modification : recalcule et réaffiche tout
function refreshSite() {
  applySite();
  renderStatic();
  renderStatusPill();
  renderCart();
  if (currentRoute !== "admin") renderView();
}

async function boot() {
  try {
    published = await fetchPublished();
  } catch (err) {
    document.body.classList.add("is-error");
    $("#app").innerHTML = `<div class="wrap narrow"><div class="card empty"><span>🚚</span><p>Impossible de charger le site pour le moment. Vérifiez votre connexion puis rechargez la page.</p></div></div>`;
    return;
  }
  site = (window.Admin && Admin.initialSite(published)) || structuredClone(published);
  applySite();
  renderStatic();
  for (const o of state.orders) lastStatus[o.id] = orderStatus(o);
  route();
  renderStatusPill();
  tick();
  setInterval(tick, 1000);
  setInterval(() => { renderStatusPill(); if (currentRoute === "accueil") renderHome(); }, 60e3);
  window.Admin?.boot();
  document.body.classList.add("is-ready");
}
boot();

if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
