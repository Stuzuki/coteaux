"use strict";
/* Espace admin de L'Imprévu.
   - Sur GitHub Pages : connexion avec une clé GitHub (jeton) ayant le droit
     d'écrire dans le dépôt. « Publier » enregistre data/site.json (et les
     photos importées) directement dans le dépôt : tout le monde voit les
     changements une à deux minutes plus tard.
   - Ailleurs (aperçu, localhost) : mode démo, les modifications restent
     sur l'appareil.
   Sans connexion, rien n'est modifiable. */
(() => {
  const DRAFT_KEY = "imp-admin-draft";
  const SESSION_KEY = "imp-admin-session";
  const LOCAL_PUB_KEY = "imp-admin-last-published";
  const DEMO_PASSWORD = "admin";
  const DAYS_ORDER = [1, 2, 3, 4, 5, 6, 0];
  const DAY_LABELS = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];
  const PRESETS = [
    { keys: ["formule", "side", "drink"], label: "Formule menu (accompagnement + boisson)" },
    { keys: ["pain"], label: "Choix du pain" },
    { keys: ["cuisson"], label: "Cuisson du steak" },
    { keys: ["extras"], label: "Suppléments" },
    { keys: ["sauces"], label: "Sauces" },
    { keys: ["size"], label: "Taille (moyenne / grande)" },
    { keys: ["size33"], label: "Taille boisson (33 / 50 cl)" },
  ];
  const TAG_LABELS = { best: "Best-seller", new: "Nouveau", veg: "Végé", spicy: "Relevé" };
  const TABS = [
    ["general", "Général"], ["home", "Accueil"], ["planning", "Lieux & horaires"], ["menu", "La carte"],
    ["options", "Options des menus"], ["promos", "Promos & offres"], ["loyalty", "Fidélité"],
    ["events", "Privatisation"], ["settings", "Réglages"],
  ];

  let session = readSession();
  let tab = "general";
  let busy = false;
  const openItems = new Set();

  // ---------- Stockage ----------
  function readSession() {
    try { return JSON.parse(sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY)) || null; } catch { return null; }
  }
  function storeSession(s, remember) {
    try { (remember ? localStorage : sessionStorage).setItem(SESSION_KEY, JSON.stringify(s)); } catch {}
  }
  function clearSession() {
    try { localStorage.removeItem(SESSION_KEY); sessionStorage.removeItem(SESSION_KEY); localStorage.removeItem(DRAFT_KEY); } catch {}
  }
  const isDirty = () => JSON.stringify(site) !== JSON.stringify(published);
  function saveDraft() {
    try {
      if (isDirty()) localStorage.setItem(DRAFT_KEY, JSON.stringify(site));
      else localStorage.removeItem(DRAFT_KEY);
    } catch {
      toast("Mémoire pleine : publiez maintenant pour ne pas perdre vos photos.");
    }
  }

  // ---------- Dépôt GitHub ----------
  function repoConfig() {
    const g = (site || published)?.github || {};
    let { owner, repo, branch, dir } = g;
    const host = location.hostname;
    if (host.endsWith(".github.io")) {
      const parts = location.pathname.split("/").filter(Boolean);
      if (parts.length && /\.html?$/i.test(parts[parts.length - 1])) parts.pop();
      owner = owner || host.split(".")[0];
      if (!repo) repo = parts.length && host.split(".")[0] + ".github.io" !== parts[0] ? parts.shift() : host;
      else if (parts[0] === repo) parts.shift();
      if (!dir) dir = parts.join("/");
    }
    if (!owner || !repo) return null;
    return { owner, repo, branch: branch || session?.defaultBranch || "", dir: String(dir || "").replace(/^\/+|\/+$/g, "") };
  }
  const githubMode = () => !!repoConfig();

  async function gh(path, opts = {}) {
    const cfg = repoConfig();
    const token = opts.token || session?.token;
    const url = path.startsWith("https://") ? path : `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}${path}`;
    return fetch(url, {
      method: opts.method || "GET",
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", ...(opts.body ? { "Content-Type": "application/json" } : {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
  }
  const encPath = (p) => p.split("/").map(encodeURIComponent).join("/");
  function b64utf8(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  async function ghError(r) {
    let msg = "";
    try { msg = (await r.json()).message || ""; } catch {}
    if (r.status === 401) return "Clé GitHub invalide ou expirée. Reconnectez-vous.";
    if (r.status === 403 || r.status === 404) return "Cette clé n'a pas le droit d'écrire dans le dépôt (permission « Contents : Read and write » nécessaire).";
    if (r.status === 409 || r.status === 422) return "Le dépôt a changé entre-temps. Rechargez la page et réessayez.";
    return `Erreur GitHub ${r.status}${msg ? " : " + msg : ""}`;
  }

  // ---------- Chemins dans l'objet site ----------
  const BAD = new Set(["__proto__", "constructor", "prototype"]);
  const getPath = (obj, path) => path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
  function setPath(obj, path, val) {
    const ks = path.split(".");
    if (ks.some((k) => BAD.has(k))) return;
    const last = ks.pop();
    const tgt = ks.reduce((o, k) => (o == null ? o : o[k]), obj);
    if (tgt != null) tgt[last] = val;
  }
  const v = (path) => getPath(site, path);
  const ea = (x) => esc(x ?? "");
  const newId = (p) => `${p}-${Math.random().toString(36).slice(2, 7)}`;
  const slug = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "x";

  // ---------- Petits composants de formulaire ----------
  function fText(path, label, o = {}) {
    const input = o.area
      ? `<textarea data-path="${path}" rows="${o.rows || 3}" placeholder="${ea(o.ph)}">${ea(v(path))}</textarea>`
      : `<input data-path="${path}" value="${ea(v(path))}" placeholder="${ea(o.ph)}" ${o.upper ? 'data-upper="1"' : ""} ${o.max ? `maxlength="${o.max}"` : ""} />`;
    return `<label class="af ${o.cls || ""}"><span>${label}</span>${input}${o.hint ? `<small>${o.hint}</small>` : ""}</label>`;
  }
  const fNum = (path, label, o = {}) =>
    `<label class="af af--num ${o.cls || ""}"><span>${label}</span><input type="number" inputmode="decimal" data-path="${path}" data-kind="num" value="${ea(v(path))}" step="${o.step || 1}" min="${o.min ?? 0}" /></label>`;
  const fBool = (path, label) =>
    `<label class="af-check"><input type="checkbox" data-path="${path}" data-kind="bool" ${v(path) ? "checked" : ""} /><span>${label}</span></label>`;
  const fCsv = (path, label, o = {}) =>
    `<label class="af"><span>${label}</span><input data-path="${path}" data-kind="csv" value="${ea((v(path) || []).join(", "))}" placeholder="${ea(o.ph)}" />${o.hint ? `<small>${o.hint}</small>` : ""}</label>`;
  const fColor = (path, label) =>
    `<label class="af af--color"><span>${label}</span><input type="color" data-path="${path}" value="${ea(v(path))}" /></label>`;
  const fTime = (path, label) =>
    `<label class="af af--time"><span>${label}</span><input type="time" data-path="${path}" value="${ea(v(path))}" step="300" /></label>`;
  const fSelect = (path, label, opts) =>
    `<label class="af"><span>${label}</span><select data-path="${path}">${opts.map(([val, l]) => `<option value="${ea(val)}" ${String(v(path)) === String(val) ? "selected" : ""}>${ea(l)}</option>`).join("")}</select></label>`;
  const btn = (act, label, attrs = "", cls = "") => `<button type="button" class="abtn ${cls}" data-aact="${act}" ${attrs}>${label}</button>`;

  function imgField(path, label, o = {}) {
    const src = safeImg(v(path));
    return `<div class="aimg">
      <div class="aimg__prev" style="--bg:${ea(o.bg || "#f3e6cf")}">${src ? `<img src="${ea(src)}" alt="" />` : `<span>${ea(o.emoji || "📷")}</span>`}</div>
      <div class="aimg__side">
        <span class="aimg__label">${label}</span>
        <div class="aimg__btns">
          <label class="abtn abtn--file">${src ? "Changer la photo" : "Ajouter une photo"}<input type="file" accept="image/*" data-img="${path}" /></label>
          ${src ? btn("clearimg", "Retirer", `data-path="${path}"`) : ""}
        </div>
        <small>${o.hint || "JPG ou PNG, redimensionnée automatiquement."}</small>
      </div>
    </div>`;
  }

  function rowTools(list, i, len) {
    return `<div class="arow__tools">
      ${btn("up", "↑", `data-list="${list}" data-i="${i}" aria-label="Monter" ${i === 0 ? "disabled" : ""}`)}
      ${btn("down", "↓", `data-list="${list}" data-i="${i}" aria-label="Descendre" ${i === len - 1 ? "disabled" : ""}`)}
      ${btn("del", "Supprimer", `data-list="${list}" data-i="${i}"`, "abtn--danger")}
    </div>`;
  }
  function listBlock(title, list, renderRow, tpl, addLabel, intro = "") {
    const arr = v(list) || [];
    return `<section class="ablock"><h3>${title}</h3>${intro ? `<p class="muted ablock__intro">${intro}</p>` : ""}
      ${arr.map((item, i) => `<div class="arow"><div class="arow__fields">${renderRow(`${list}.${i}`, item, i)}</div>${rowTools(list, i, arr.length)}</div>`).join("") || `<p class="muted">Aucun élément pour l'instant.</p>`}
      ${btn("add", `+ ${addLabel}`, `data-list="${list}" data-tpl="${tpl}"`, "abtn--add")}
    </section>`;
  }
  function picks(list, label, intro) {
    const sel = new Set(v(list) || []);
    return `<section class="ablock"><h3>${label}</h3><p class="muted ablock__intro">${intro}</p><div class="apicks">
      ${site.products.map((p) => `<label class="af-check"><input type="checkbox" data-pick="${list}" value="${ea(p.id)}" ${sel.has(p.id) ? "checked" : ""} /><span>${ea(p.emoji)} ${ea(p.name)}</span></label>`).join("")}
    </div></section>`;
  }

  const TPL = {
    fact: () => ({ value: "", label: "" }),
    step: () => ({ title: "", text: "" }),
    review: () => ({ text: "", author: "" }),
    faq: () => ({ q: "", a: "" }),
    service: () => ["11:30", "14:00"],
    category: () => ({ id: newId("cat"), label: "Nouvelle catégorie", emoji: "🍽️" }),
    promo: () => ({ code: `CODE${Math.floor(Math.random() * 90 + 10)}`, type: "percent", value: 10, min: 0, firstOrder: false, active: true }),
    offer: () => ({ style: "red", emoji: "🔥", kicker: "Nouveau", title: "Nouvelle offre", button: "Voir la carte", action: "go:menu" }),
    reward: () => ({ id: newId("r"), pts: 300, label: "Nouvelle récompense", emoji: "🎁", pid: site.products[0]?.id || "", menu: false }),
    level: () => ({ min: 0, name: "Nouveau niveau", emoji: "⭐" }),
    formula: () => ({ id: newId("f"), name: "Nouvelle formule", pp: 20, desc: "", best: false }),
    choice: () => ({ id: newId("c"), label: "Nouveau choix", price: 0 }),
  };

  // ---------- Choix personnalisés : « Citron, Framboise +0,50 » ----------
  const fmtPrice = (n) => String(Number(n).toFixed(2)).replace(".", ",").replace(/,00$/, "");
  const formatChoices = (choices) => (choices || []).map((c) => c.label + (Number(c.price) ? ` +${fmtPrice(c.price)}` : "")).join(", ");
  function parseChoices(text, old = []) {
    const used = new Set();
    return text.split(",").map((x) => x.trim()).filter(Boolean).map((item) => {
      const m = item.match(/^(.*?)\s*(?:\+\s*(\d+(?:[.,]\d+)?)\s*€?)?$/);
      const label = (m?.[1] || item).trim();
      const price = m?.[2] ? Number(m[2].replace(",", ".")) : 0;
      let id = old.find((c) => c.label === label)?.id || slug(label);
      while (used.has(id)) id += "x";
      used.add(id);
      const c = { id, label };
      if (price) c.price = price;
      return c;
    });
  }

  // ================================================================
  // Onglets
  // ================================================================
  const PANELS = {
    general: () => `
      <section class="ablock"><h3>Identité</h3>
        ${fText("brand.name", "Nom du food truck")}
        ${imgField("brand.logo", "Logo", { hint: "Affiché en haut du site, sur l'accueil et dans le pied de page." })}
        ${fText("brand.tagline", "Phrase de présentation (pied de page)", { area: true, rows: 2 })}
      </section>
      <section class="ablock"><h3>Contact & pied de page</h3>
        <div class="agrid">
          ${fText("brand.phone", "Téléphone")}
          ${fText("brand.email", "E-mail")}
          ${fText("brand.instagram", "Lien Instagram", { ph: "https://www.instagram.com/…" })}
          ${fText("brand.facebook", "Lien Facebook", { ph: "https://www.facebook.com/…" })}
        </div>
        ${fText("brand.footerNote", "Petite mention tout en bas")}
        ${fText("brand.legal", "Mentions légales (page dédiée)", { area: true, rows: 5 })}
      </section>
      <section class="ablock"><h3>Couleurs du site</h3>
        <div class="agrid agrid--5">
          ${fColor("theme.red", "Principale (boutons)")}${fColor("theme.yellow", "Secondaire")}${fColor("theme.green", "Bandeau privatisation")}${fColor("theme.bg", "Fond")}${fColor("theme.ink", "Texte")}
        </div>
      </section>`,

    home: () => `
      <section class="ablock"><h3>Haut de la page d'accueil</h3>
        ${fText("hero.kicker", "Petit titre au-dessus")}
        <div class="agrid">${fText("hero.title", "Grand titre")}${fText("hero.highlight", "Fin du titre, en couleur", { hint: "Ex. : « d'ici ». Laissez vide si inutile." })}</div>
        ${fText("hero.lead", "Texte de présentation", { area: true })}
      </section>
      ${listBlock("Chiffres clés", "hero.facts", (p) => `<div class="agrid">${fText(p + ".value", "Chiffre")}${fText(p + ".label", "Légende")}</div>`, "fact", "Ajouter un chiffre", "Ne mettez que des chiffres vrais (note Google, temps d'attente…).")}
      ${listBlock("Étapes « Comment ça marche »", "steps", (p) => `${fText(p + ".title", "Titre")}${fText(p + ".text", "Texte", { area: true, rows: 2 })}`, "step", "Ajouter une étape")}
      <section class="ablock"><h3>Bandeau privatisation</h3>
        ${fText("banner.kicker", "Petit titre")}${fText("banner.title", "Titre")}${fText("banner.text", "Texte")}
      </section>
      <section class="ablock"><h3>Notre histoire</h3>
        ${fText("story.kicker", "Petit titre")}${fText("story.title", "Titre")}${fText("story.text", "Texte", { area: true, rows: 5 })}
        ${fText("story.emojis", "4 emojis décoratifs (séparés par des espaces)")}
      </section>
      ${listBlock("Avis clients", "reviews", (p) => `${fText(p + ".text", "Avis", { area: true, rows: 2 })}${fText(p + ".author", "Auteur et note", { ph: "Camille · ★★★★★" })}`, "review", "Ajouter un avis", "Uniquement de vrais avis de vos clients.")}
      ${listBlock("Questions fréquentes", "faq", (p) => `${fText(p + ".q", "Question")}${fText(p + ".a", "Réponse", { area: true, rows: 2 })}`, "faq", "Ajouter une question")}
      ${picks("bestsellers", "Produits « incontournables »", "Mis en avant sur l'accueil.")}
      ${picks("upsell", "Suggestions du panier « Et avec ceci ? »", "Proposées au client avant de commander (les 3 premières non présentes dans le panier).")}`,

    planning: () => `
      <p class="muted apanel__intro">Indiquez où se trouve le truck chaque jour de la semaine et ses horaires de service. Le site calcule tout seul « Ouvert / Fermé », le planning et les créneaux de retrait.</p>
      ${DAYS_ORDER.map((d) => {
        const p = `schedule.${d}`;
        const day = site.schedule[d];
        return `<section class="ablock aday ${day.open ? "" : "is-off"}">
          <div class="aday__head"><h3>${DAY_LABELS[d]}</h3>${fBool(`${p}.open`, "Le truck sort ce jour-là")}</div>
          ${day.open ? `
            <div class="agrid">${fText(`${p}.place`, "Lieu")}${fText(`${p}.address`, "Adresse")}</div>
            <div class="aservices">
              ${(day.services || []).map((_, i) => `<div class="aservice"><b>Service ${i + 1}</b>${fTime(`${p}.services.${i}.0`, "De")}${fTime(`${p}.services.${i}.1`, "À")}${btn("del", "Retirer", `data-list="${p}.services" data-i="${i}"`, "abtn--danger")}</div>`).join("")}
              ${(day.services || []).length < 3 ? btn("add", "+ Ajouter un service", `data-list="${p}.services" data-tpl="service"`, "abtn--add") : ""}
            </div>` : ""}
        </section>`;
      }).join("")}
      <section class="ablock"><h3>Commandes en ligne</h3>
        <div class="agrid agrid--3">
          ${fNum("ordering.prepMin", "Délai minimum avant retrait (min)")}
          ${fNum("ordering.cutoffMin", "Fin des commandes avant fermeture (min)")}
          ${fNum("ordering.slotMin", "Intervalle entre créneaux (min)", { min: 5, step: 5 })}
        </div>
      </section>`,

    menu: () => {
      const cats = site.categories;
      const catOpts = cats.map((c) => [c.id, `${c.emoji || ""} ${c.label}`]);
      return `
      ${listBlock("Catégories", "categories", (p) => `<div class="agrid agrid--cat">${fText(p + ".emoji", "Emoji", { cls: "af--emoji", max: 4 })}${fText(p + ".label", "Nom de la catégorie")}</div>`, "category", "Ajouter une catégorie", "Une catégorie doit être vide pour être supprimée.")}
      ${cats.map((c) => {
        const items = site.products.map((p, i) => ({ p, i })).filter((x) => x.p.cat === c.id);
        return `<section class="ablock"><h3>${ea(c.emoji)} ${ea(c.label)} <small class="muted">· ${items.length} produit${items.length > 1 ? "s" : ""}</small></h3>
          ${items.map(({ p, i }, k) => productEditor(p, i, catOpts, k, items.length)).join("")}
          ${btn("addprod", "+ Ajouter un produit", `data-cat="${ea(c.id)}"`, "abtn--add")}
        </section>`;
      }).join("")}
      ${orphanProducts(catOpts)}`;
    },

    options: () => `
      <p class="muted apanel__intro">Ces listes de choix sont partagées par tous les produits qui les utilisent (cochez-les dans la fiche de chaque produit, onglet « La carte »).</p>
      ${Object.keys(site.optionGroups).map((key) => {
        const base = `optionGroups.${key}`;
        const g = site.optionGroups[key];
        const users = site.products.filter((p) => (p.groups || []).includes(key)).length;
        return `<section class="ablock"><h3>${ea(g.label)} <small class="muted">· utilisé par ${users} produit${users > 1 ? "s" : ""}${g.menuOnly ? " · seulement en menu" : ""}</small></h3>
          <div class="agrid">${fText(base + ".label", "Titre affiché au client")}${g.type === "many" ? fNum(base + ".max", "Nombre de choix maximum", { min: 1 }) : ""}</div>
          <div class="achoices">
            ${(g.choices || []).map((c, i) => `<div class="arow arow--tight"><div class="arow__fields"><div class="agrid agrid--choice">${fText(`${base}.choices.${i}.label`, i === 0 && g.type === "one" ? "Choix (par défaut)" : "Choix")}${fNum(`${base}.choices.${i}.price`, "Supplément €", { step: 0.1 })}</div></div>${rowTools(`${base}.choices`, i, g.choices.length)}</div>`).join("")}
            ${btn("add", "+ Ajouter un choix", `data-list="${base}.choices" data-tpl="choice"`, "abtn--add")}
          </div>
        </section>`;
      }).join("")}`,

    promos: () => {
      const actions = [["go:menu", "Ouvrir la carte"], ["go:fidelite", "Ouvrir la fidélité"], ["go:reserver", "Ouvrir la privatisation"],
        ...site.promos.filter((p) => p.code).map((p) => [`promo:${p.code}`, `Appliquer le code ${p.code}`]),
        ...site.products.map((p) => [`open:${p.id}`, `Ouvrir : ${p.name}`])];
      return `
      ${listBlock("Codes de réduction", "promos", (p, pr) => `
        <div class="agrid agrid--promo">
          ${fText(p + ".code", "Code", { upper: true, hint: "Lettres et chiffres, sans espace." })}
          ${fSelect(p + ".type", "Type", [["percent", "Pourcentage (%)"], ["amount", "Montant (€)"]])}
          ${fNum(p + ".value", pr.type === "percent" ? "Réduction (%)" : "Réduction (€)", { step: 0.5 })}
          ${fNum(p + ".min", "Minimum d'achat (€)", { step: 1 })}
        </div>
        <div class="achecks">${fBool(p + ".firstOrder", "Première commande uniquement")}${fBool(p + ".active", "Code actif")}</div>
        <p class="apreview">Le client verra : <b data-live-promo="${p}">${ea(promoLabel(pr))}</b></p>`, "promo", "Ajouter un code")}
      ${listBlock("Offres du moment (cartes de l'accueil)", "offers", (p) => `
        <div class="agrid agrid--3">
          ${fSelect(p + ".style", "Couleur", [["red", "Rouge"], ["yellow", "Jaune"], ["green", "Vert"], ["dark", "Foncé"]])}
          ${fText(p + ".emoji", "Emoji", { cls: "af--emoji", max: 4 })}
          ${fText(p + ".kicker", "Petit titre")}
        </div>
        <div class="agrid agrid--3">
          ${fText(p + ".title", "Titre")}
          ${fText(p + ".button", "Texte du bouton")}
          ${fSelect(p + ".action", "Le bouton…", actions)}
        </div>`, "offer", "Ajouter une offre")}`;
    },

    loyalty: () => `
      <section class="ablock"><h3>Points</h3>
        <div class="agrid">${fNum("loyalty.pointsPerEuro", "Points gagnés par euro dépensé")}${fNum("loyalty.welcome", "Points offerts à l'inscription")}</div>
      </section>
      ${listBlock("Récompenses", "loyalty.rewards", (p) => `
        <div class="agrid agrid--3">
          ${fText(p + ".emoji", "Emoji", { cls: "af--emoji", max: 4 })}
          ${fText(p + ".label", "Nom de la récompense")}
          ${fNum(p + ".pts", "Points nécessaires", { step: 10 })}
        </div>
        <div class="agrid">
          ${fSelect(p + ".pid", "Produit offert", site.products.map((x) => [x.id, x.name]))}
          <div class="achecks">${fBool(p + ".menu", "Offert en menu (avec accompagnement et boisson)")}</div>
        </div>`, "reward", "Ajouter une récompense")}
      ${listBlock("Niveaux de fidélité", "loyalty.levels", (p) => `
        <div class="agrid agrid--3">${fText(p + ".emoji", "Emoji", { cls: "af--emoji", max: 4 })}${fText(p + ".name", "Nom du niveau")}${fNum(p + ".min", "À partir de (points cumulés)", { step: 100 })}</div>`, "level", "Ajouter un niveau")}`,

    events: () => `
      <section class="ablock"><h3>Demandes de privatisation</h3>
        ${fCsv("events.types", "Types d'événements proposés", { hint: "Séparés par des virgules." })}
        <div class="agrid agrid--4">
          ${fNum("events.minGuests", "Convives minimum")}
          ${fNum("events.maxGuests", "Convives maximum")}
          ${fNum("events.travelFee", "Déplacement & installation (€)", { step: 10 })}
          ${fNum("events.minBilling", "Minimum de facturation (€)", { step: 50 })}
        </div>
      </section>
      ${listBlock("Formules", "events.formulas", (p) => `
        <div class="agrid">${fText(p + ".name", "Nom")}${fNum(p + ".pp", "Prix par personne (€)", { step: 0.5 })}</div>
        ${fText(p + ".desc", "Description")}
        <div class="achecks">${fBool(p + ".best", "Badge « Le plus choisi »")}</div>`, "formula", "Ajouter une formule")}`,

    settings: () => {
      const cfg = repoConfig();
      return `
      <section class="ablock"><h3>Publication sur GitHub</h3>
        <p class="muted ablock__intro">${cfg ? `Le site publie dans <b>${ea(cfg.owner)}/${ea(cfg.repo)}</b>${cfg.dir ? `, dossier <b>${ea(cfg.dir)}</b>` : ""}${cfg.branch ? `, branche <b>${ea(cfg.branch)}</b>` : ""}.` : "Le site n'est pas sur GitHub Pages : mode démo."} Laissez ces champs vides pour la détection automatique.</p>
        <div class="agrid agrid--4">
          ${fText("github.owner", "Compte GitHub")}${fText("github.repo", "Dépôt")}${fText("github.branch", "Branche")}${fText("github.dir", "Dossier du site")}
        </div>
      </section>
      <section class="ablock"><h3>Mot de passe admin</h3>
        ${session.mode !== "github" ? `<p class="muted ablock__intro">En mode démo, le mot de passe est « ${DEMO_PASSWORD} ». Sur le vrai site, vous choisirez le vôtre ici.</p>` : `
        <p class="muted ablock__intro">${published?.security?.lock ? "✅ Un mot de passe est défini. Vous pouvez le changer ici." : "Choisissez un mot de passe pour ne plus avoir à coller la clé GitHub."} Il chiffre votre clé GitHub, qui est enregistrée dans le site : choisissez-le long et unique (10 caractères minimum, par exemple trois mots et un chiffre).</p>
        <div class="agrid">
          <label class="af"><span>Nouveau mot de passe</span><input type="password" id="apw1" autocomplete="new-password" /></label>
          <label class="af"><span>Confirmer</span><input type="password" id="apw2" autocomplete="new-password" /></label>
        </div>
        <p class="form-msg form-msg--err" id="apwMsg" role="alert"></p>
        <div class="aimg__btns">
          ${btn("setpw", published?.security?.lock ? "Changer le mot de passe" : "Définir le mot de passe", "", "abtn--primary")}
          ${published?.security?.lock ? btn("delpw", "Supprimer le mot de passe", "", "abtn--danger") : ""}
        </div>`}
      </section>
      <section class="ablock"><h3>Sauvegarde</h3>
        <p class="muted ablock__intro">Tout le contenu du site tient dans un seul fichier. Gardez-en une copie de temps en temps.</p>
        <div class="aimg__btns">
          ${btn("download", "Télécharger une sauvegarde")}
          ${btn("copyjson", "Copier le contenu")}
          <label class="abtn abtn--file">Restaurer une sauvegarde<input type="file" accept="application/json,.json" id="importFile" /></label>
        </div>
      </section>`;
    },
  };

  function productEditor(p, i, catOpts, k, n) {
    const base = `products.${i}`;
    const presetChecked = (keys) => keys.every((key) => (p.groups || []).includes(key));
    const open = openItems.has(p.id);
    return `<details class="aprod ${p.available === false ? "is-off" : ""}" data-key="${ea(p.id)}" ${open ? "open" : ""}>
      <summary>
        <span class="thumb" style="--bg:${ea(bgOf(p))}">${visual(p)}</span>
        <span class="aprod__name"><b data-live="${base}.name">${ea(p.name)}</b><small>${euro(Number(p.price) || 0)}${p.available === false ? " · indisponible" : ""}</small></span>
        <span class="aprod__chev" aria-hidden="true">›</span>
      </summary>
      <div class="aprod__body">
        ${imgField(base + ".image", "Photo du plat", { emoji: p.emoji, bg: bgOf(p), hint: "Sans photo, l'emoji ci-dessous est affiché." })}
        <div class="agrid agrid--prod">
          ${fText(base + ".name", "Nom")}
          ${fNum(base + ".price", "Prix (€)", { step: 0.1 })}
          ${fSelect(base + ".cat", "Catégorie", catOpts)}
          ${fText(base + ".emoji", "Emoji", { cls: "af--emoji", max: 4 })}
          ${fColor(base + ".bg", "Couleur de fond")}
        </div>
        ${fText(base + ".desc", "Description", { area: true, rows: 2 })}
        <div class="achecks"><span class="achecks__label">Badges</span>
          ${Object.entries(TAG_LABELS).map(([t, l]) => `<label class="af-check"><input type="checkbox" data-tag="${base}" value="${t}" ${(p.tags || []).includes(t) ? "checked" : ""} /><span>${l}</span></label>`).join("")}
        </div>
        <div class="agrid agrid--3">
          ${fNum(base + ".kcal", "Calories (kcal)", { step: 10 })}
          ${fCsv(base + ".allergens", "Allergènes", { ph: "gluten, lait, œuf" })}
          ${fCsv(base + ".removable", "Ingrédients que le client peut retirer", { ph: "Oignons, Cornichons" })}
        </div>
        <div class="asub"><h4>Options proposées au client</h4>
          <div class="achecks">${PRESETS.filter((pr) => pr.keys.every((key) => site.optionGroups[key])).map((pr) => `<label class="af-check"><input type="checkbox" data-preset="${base}" data-keys="${pr.keys.join(",")}" ${presetChecked(pr.keys) ? "checked" : ""} /><span>${pr.label}</span></label>`).join("")}</div>
          ${(p.groups || []).map((g, gi) => (typeof g === "object" ? `
            <div class="ainline">
              <div class="agrid">${fText(`${base}.groups.${gi}.label`, "Titre du choix", { ph: "Parfum" })}${fSelect(`${base}.groups.${gi}.type`, "Le client choisit", [["one", "1 seule option"], ["many", "Plusieurs options"]])}</div>
              <label class="af"><span>Options, séparées par des virgules (supplément facultatif : « Framboise +0,50 »)</span><input data-choices="${base}.groups.${gi}" value="${ea(formatChoices(g.choices))}" /></label>
              ${btn("del", "Retirer ce choix", `data-list="${base}.groups" data-i="${gi}"`, "abtn--danger")}
            </div>` : "")).join("")}
          ${btn("addinline", "+ Ajouter un choix personnalisé (parfum, garniture…)", `data-base="${base}"`, "abtn--add")}
        </div>
        <div class="aprod__foot">
          ${fBool(base + ".available", "Disponible à la commande")}
          <div class="arow__tools">
            ${btn("pmove", "↑", `data-i="${i}" data-dir="-1" aria-label="Monter" ${k === 0 ? "disabled" : ""}`)}
            ${btn("pmove", "↓", `data-i="${i}" data-dir="1" aria-label="Descendre" ${k === n - 1 ? "disabled" : ""}`)}
            ${btn("delprod", "Supprimer le produit", `data-i="${i}"`, "abtn--danger")}
          </div>
        </div>
      </div>
    </details>`;
  }
  function orphanProducts(catOpts) {
    const ids = new Set(site.categories.map((c) => c.id));
    const items = site.products.map((p, i) => ({ p, i })).filter((x) => !ids.has(x.p.cat));
    if (!items.length) return "";
    return `<section class="ablock"><h3>Sans catégorie <small class="muted">· invisibles sur le site</small></h3>${items.map(({ p, i }, k) => productEditor(p, i, catOpts, k, items.length)).join("")}</section>`;
  }

  // ================================================================
  // Rendu
  // ================================================================
  const root = () => $("#adminRoot");

  function render() {
    if (!root()) return;
    session ? renderEditor() : renderLogin();
  }

  function renderLogin() {
    const cfg = repoConfig();
    const logo = safeImg(site?.brand?.logo) || "icons/icon-192.png";
    root().innerHTML = `<div class="alogin card">
      <img src="${ea(logo)}" alt="" width="84" height="84" />
      <h1>Espace admin</h1>
      ${cfg ? `
        ${published?.security?.lock ? `
        <form id="loginForm" class="alogin__form">
          <label class="field"><span>Mot de passe admin</span><input type="password" name="password" autocomplete="current-password" required /></label>
          <label class="af-check"><input type="checkbox" name="remember" checked /><span>Rester connecté sur cet appareil</span></label>
          <button class="btn btn--primary btn--lg btn--block" type="submit">Se connecter</button>
          <p class="form-msg form-msg--err" id="loginErr" role="alert"></p>
        </form>
        <details class="ahelp"><summary>Mot de passe oublié ou clé expirée ?</summary>
          <p>Connectez-vous avec une clé GitHub (voir ci-dessous), puis définissez un nouveau mot de passe dans <b>Réglages</b>.</p>
          <form id="loginForm" class="alogin__form" data-alt="1">
            <label class="field"><span>Clé GitHub</span><input type="password" name="token" autocomplete="off" required placeholder="github_pat_…" /></label>
            <button class="btn btn--ghost btn--block" type="submit">Se connecter avec la clé</button>
          </form>
        </details>` : `
        <p class="muted">Première connexion : utilisez une <b>clé GitHub</b> avec le droit de modifier le dépôt <b>${ea(cfg.owner)}/${ea(cfg.repo)}</b>. Ensuite, vous pourrez choisir un mot de passe dans <b>Réglages</b>.</p>
        <form id="loginForm" class="alogin__form">
          <label class="field"><span>Clé GitHub</span><input type="password" name="token" autocomplete="off" required placeholder="github_pat_…" /></label>
          <label class="af-check"><input type="checkbox" name="remember" checked /><span>Rester connecté sur cet appareil</span></label>
          <button class="btn btn--primary btn--lg btn--block" type="submit">Se connecter</button>
          <p class="form-msg form-msg--err" id="loginErr" role="alert"></p>
        </form>
        <details class="ahelp"><summary>Comment obtenir ma clé ?</summary>
          <ol>
            <li>Sur github.com : votre photo de profil → <b>Settings</b> → <b>Developer settings</b> → <b>Personal access tokens</b> → <b>Fine-grained tokens</b> → <b>Generate new token</b>.</li>
            <li><b>Repository access</b> : « Only select repositories » → <b>${ea(cfg.repo)}</b>.</li>
            <li><b>Permissions</b> → Repository permissions → <b>Contents</b> : « Read and write ».</li>
            <li>Générez la clé, copiez-la (elle commence par <code>github_pat_</code>) et collez-la ici. Ne la donnez à personne.</li>
          </ol>
        </details>`}` : `
        <p class="muted">Mode démonstration : le site n'est pas encore sur GitHub Pages, donc les modifications restent sur cet appareil.</p>
        <form id="loginForm" class="alogin__form">
          <label class="field"><span>Mot de passe de démo</span><input type="password" name="password" autocomplete="off" required /></label>
          <button class="btn btn--primary btn--lg btn--block" type="submit">Se connecter</button>
          <p class="form-msg form-msg--err" id="loginErr" role="alert"></p>
          <p class="fine">Mot de passe de démo : <b>${DEMO_PASSWORD}</b>. Une fois le site sur GitHub Pages, la connexion demandera une vraie clé GitHub.</p>
        </form>`}
    </div>`;
  }

  function renderEditor() {
    const dirty = isDirty();
    const cfg = repoConfig();
    root().innerHTML = `
      <div class="ahead">
        <div>
          <h1>Espace admin</h1>
          <p class="muted">${session.mode === "github" ? `Connecté au dépôt ${ea(cfg?.owner)}/${ea(cfg?.repo)}${session.login ? ` · ${ea(session.login)}` : ""}` : "Mode démo · modifications visibles sur cet appareil uniquement"}</p>
        </div>
        <div class="ahead__actions">
          <span class="astatus ${dirty ? "is-dirty" : ""}" id="aStatus">${dirty ? "Modifications non publiées" : "Tout est publié ✓"}</span>
          <a href="#/" class="abtn">Voir le site</a>
          ${btn("discard", "Annuler les modifications", dirty && !busy ? "" : "disabled")}
          ${btn("publish", busy ? "Publication…" : "Publier", dirty && !busy ? "" : "disabled", "abtn--primary")}
          ${btn("logout", "Se déconnecter")}
        </div>
      </div>
      <nav class="atabs" aria-label="Sections à modifier">${TABS.map(([id, l]) => `<button type="button" class="atab ${tab === id ? "is-active" : ""}" data-aact="tab" data-tab="${id}">${l}</button>`).join("")}</nav>
      <div class="apanel">${PANELS[tab]()}</div>`;
  }

  function updateStatus() {
    const dirty = isDirty();
    const st = $("#aStatus");
    if (st) {
      st.textContent = dirty ? "Modifications non publiées" : "Tout est publié ✓";
      st.classList.toggle("is-dirty", dirty);
      $('[data-aact="publish"]').disabled = !dirty || busy;
      $('[data-aact="discard"]').disabled = !dirty || busy;
    }
    updateBar();
  }

  function updateBar() {
    let bar = $("#adminbar");
    if (!session) { bar?.remove(); document.body.classList.remove("is-admin"); return; }
    document.body.classList.add("is-admin");
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "adminbar";
      bar.className = "adminbar";
      $(".topbar").after(bar);
    }
    const dirty = isDirty();
    bar.innerHTML = `<span>🔧 Mode admin${session.mode === "demo" ? " (démo)" : ""} · ${dirty ? "<b>modifications non publiées</b>" : "tout est publié"}</span>
      <a href="#/admin">Modifier le site</a>`;
  }

  let refreshTimer;
  function changed(structural = false) {
    saveDraft();
    clearTimeout(refreshTimer);
    if (structural) { refreshSite(); renderEditor(); }
    else refreshTimer = setTimeout(refreshSite, 120);
    updateStatus();
  }

  // ================================================================
  // Événements
  // ================================================================
  function onField(e) {
    if (!session || !e.target.closest("#adminRoot")) return;
    const t = e.target;
    const isChange = e.type === "change";

    if (t.dataset.path) {
      const kind = t.dataset.kind;
      if (!isChange && (kind === "bool" || t.tagName === "SELECT" || kind === "csv")) return;
      let val;
      if (kind === "bool") val = t.checked;
      else if (kind === "num") { val = t.value === "" ? 0 : Number(String(t.value).replace(",", ".")); if (!Number.isFinite(val)) return; }
      else if (kind === "csv") val = t.value.split(",").map((x) => x.trim()).filter(Boolean);
      else val = t.value;
      if (t.dataset.upper) {
        val = String(val).toUpperCase().replace(/[^A-Z0-9_-]/g, "");
        if (isChange) t.value = val;
      }
      const path = t.dataset.path;
      const oldCode = t.dataset.upper ? v(path) : null;
      setPath(site, path, val);
      // Renommer un code promo met à jour les offres qui l'utilisent
      if (oldCode && oldCode !== val) site.offers.forEach((o) => { if (o.action === `promo:${oldCode}`) o.action = `promo:${val}`; });
      // Ouvrir un jour sans horaire : on propose un service par défaut
      if (/^schedule\.\d\.open$/.test(path) && val) {
        const day = getPath(site, path.replace(/\.open$/, ""));
        if (!day.services?.length) day.services = [["11:30", "14:00"]];
      }
      if (/\.groups\.\d+\.type$/.test(path)) {
        const g = getPath(site, path.replace(/\.type$/, ""));
        if (val === "many") g.max = g.choices.length; else delete g.max;
      }
      $$(`[data-live="${path}"]`).forEach((el) => (el.textContent = val));
      const promoPath = path.replace(/\.(code|type|value|min|firstOrder|active)$/, "");
      const promoEl = $(`[data-live-promo="${promoPath}"]`);
      if (promoEl) promoEl.textContent = promoLabel(getPath(site, promoPath));
      const structural = kind === "bool" || t.tagName === "SELECT" || /\.(image|logo)$/.test(path) || (isChange && /^categories\.\d+\.(label|emoji)$/.test(path));
      changed(structural);
      return;
    }
    if (!isChange) return;
    if (t.dataset.choices) {
      const g = getPath(site, t.dataset.choices);
      g.choices = parseChoices(t.value, g.choices);
      if (!g.choices.length) g.choices = [{ id: "choix", label: "Choix" }];
      if (g.type === "many") g.max = g.choices.length;
      t.value = formatChoices(g.choices);
      return changed(false);
    }
    if (t.dataset.tag) {
      const p = getPath(site, t.dataset.tag);
      const tags = new Set(p.tags || []);
      t.checked ? tags.add(t.value) : tags.delete(t.value);
      p.tags = Object.keys(TAG_LABELS).filter((k) => tags.has(k));
      return changed(true);
    }
    if (t.dataset.preset) {
      const p = getPath(site, t.dataset.preset);
      const keys = t.dataset.keys.split(",");
      const current = new Set((p.groups || []).filter((g) => typeof g === "string"));
      keys.forEach((k) => (t.checked ? current.add(k) : current.delete(k)));
      const inline = (p.groups || []).filter((g) => typeof g === "object");
      const order = PRESETS.flatMap((pr) => pr.keys);
      const menu = ["formule", "side", "drink"].filter((k) => current.has(k));
      const rest = order.filter((k) => current.has(k) && !menu.includes(k));
      p.groups = [...menu, ...inline, ...rest];
      return changed(false);
    }
    if (t.dataset.pick) {
      const list = t.dataset.pick;
      const sel = new Set(v(list) || []);
      t.checked ? sel.add(t.value) : sel.delete(t.value);
      setPath(site, list, site.products.map((p) => p.id).filter((id) => sel.has(id)));
      return changed(false);
    }
    if (t.dataset.img && t.files?.[0]) {
      const path = t.dataset.img;
      readImage(t.files[0], path === "brand.logo" ? 800 : 1000)
        .then((url) => { setPath(site, path, url); changed(true); toast("Photo ajoutée. Pensez à publier."); })
        .catch(() => toast("Impossible de lire cette image."));
      return;
    }
    if (t.id === "importFile" && t.files?.[0]) {
      t.files[0].text().then((txt) => {
        const data = JSON.parse(txt);
        if (!data || !Array.isArray(data.products) || !Array.isArray(data.schedule) || !data.brand) throw new Error("format");
        site = data;
        changed(true);
        toast("Sauvegarde restaurée. Vérifiez puis publiez.");
      }).catch(() => toast("Ce fichier n'est pas une sauvegarde valide."));
    }
  }

  function armed(b, label) {
    if (b.dataset.armed === "1") return true;
    b.dataset.armed = "1";
    b.dataset.orig = b.textContent;
    b.textContent = label;
    setTimeout(() => { if (b.isConnected && b.dataset.armed === "1") { b.dataset.armed = ""; b.textContent = b.dataset.orig; } }, 4000);
    return false;
  }

  function onClick(e) {
    const b = e.target.closest("[data-aact]");
    if (!b || !session || !b.closest("#adminRoot")) return;
    const act = b.dataset.aact;
    const list = b.dataset.list;
    const i = Number(b.dataset.i);
    const arr = list ? getPath(site, list) : null;

    switch (act) {
      case "tab":
        tab = b.dataset.tab;
        renderEditor();
        $(".atabs")?.scrollIntoView({ block: "start" });
        return;
      case "add":
        arr.push(TPL[b.dataset.tpl]());
        return changed(true);
      case "del": {
        if (list === "categories") {
          const id = arr[i].id;
          if (site.products.some((p) => p.cat === id)) return toast("Déplacez ou supprimez d'abord les produits de cette catégorie.");
          if (arr.length <= 1) return toast("Il faut au moins une catégorie.");
        }
        if (list === "promos") {
          const code = arr[i].code;
          site.offers = site.offers.filter((o) => o.action !== `promo:${code}`);
        }
        arr.splice(i, 1);
        return changed(true);
      }
      case "up":
      case "down": {
        const j = act === "up" ? i - 1 : i + 1;
        if (j < 0 || j >= arr.length) return;
        [arr[i], arr[j]] = [arr[j], arr[i]];
        return changed(true);
      }
      case "addprod": {
        const p = { id: newId("p"), cat: b.dataset.cat, name: "Nouveau produit", desc: "", price: 0, emoji: "🍽️", image: "", bg: "#ffe2b8", tags: [], kcal: 0, allergens: [], groups: [], removable: [], available: true };
        site.products.push(p);
        openItems.add(p.id);
        changed(true);
        $(`.aprod[data-key="${p.id}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
        $(`.aprod[data-key="${p.id}"] input[data-path$=".name"]`)?.select();
        return;
      }
      case "delprod": {
        if (!armed(b, "Confirmer la suppression")) return;
        const [p] = site.products.splice(i, 1);
        site.bestsellers = site.bestsellers.filter((id) => id !== p.id);
        site.upsell = site.upsell.filter((id) => id !== p.id);
        site.offers = site.offers.filter((o) => o.action !== `open:${p.id}`);
        openItems.delete(p.id);
        toast(`« ${p.name} » supprimé.`);
        return changed(true);
      }
      case "pmove": {
        const dir = Number(b.dataset.dir);
        const cat = site.products[i].cat;
        let j = i + dir;
        while (j >= 0 && j < site.products.length && site.products[j].cat !== cat) j += dir;
        if (j < 0 || j >= site.products.length) return;
        [site.products[i], site.products[j]] = [site.products[j], site.products[i]];
        return changed(true);
      }
      case "addinline": {
        const p = getPath(site, b.dataset.base);
        p.groups = p.groups || [];
        p.groups.push({ id: newId("g"), label: "Parfum", type: "one", always: true, choices: [{ id: "choix-1", label: "Choix 1" }, { id: "choix-2", label: "Choix 2" }] });
        return changed(true);
      }
      case "clearimg":
        setPath(site, b.dataset.path, "");
        return changed(true);
      case "discard":
        if (!armed(b, "Confirmer : tout annuler")) return;
        site = structuredClone(published);
        return changed(true);
      case "publish":
        return publish(null);
      case "setpw": {
        const p1 = $("#apw1").value, p2 = $("#apw2").value, msg = $("#apwMsg");
        msg.textContent = "";
        const pb = passwordProblem(p1);
        if (pb) { msg.textContent = pb; return; }
        if (p1 !== p2) { msg.textContent = "Les deux mots de passe ne sont pas identiques."; return; }
        b.disabled = true; b.textContent = "Chiffrement…";
        lockToken(session.token, p1).then((lock) => {
          site.security = { lock };
          return publish("Mot de passe enregistré ✅ Utilisez-le pour vous connecter.");
        }).catch(() => { toast("Impossible de chiffrer la clé sur ce navigateur."); renderEditor(); });
        return;
      }
      case "delpw":
        if (!armed(b, "Confirmer la suppression")) return;
        delete site.security;
        return publish("Mot de passe supprimé : la connexion se fera avec la clé GitHub.");
      case "logout":
        if (isDirty() && !armed(b, "Non publié : confirmer")) return;
        session = null;
        clearSession();
        site = structuredClone(published);
        refreshSite();
        updateBar();
        render();
        toast("Vous êtes déconnecté.");
        return;
      case "download": {
        const blob = new Blob([JSON.stringify(site, null, 1)], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `sauvegarde-site-${isoDay(new Date())}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        return;
      }
      case "copyjson":
        navigator.clipboard?.writeText(JSON.stringify(site, null, 1)).then(() => toast("Contenu copié."), () => toast("Copie impossible sur ce navigateur."));
        return;
    }
  }

  async function onSubmit(e) {
    if (e.target.id !== "loginForm") return;
    e.preventDefault();
    const f = e.target;
    const err = $("#loginErr") || { textContent: "" };
    err.textContent = "";
    const cfg = repoConfig();
    const submit = f.querySelector('[type="submit"]');
    const lock = published?.security?.lock;
    const remember = f.remember ? f.remember.checked : true;
    if (!cfg) {
      if (f.password.value !== DEMO_PASSWORD) { err.textContent = "Mot de passe incorrect."; return; }
      session = { mode: "demo" };
      storeSession(session, false);
    } else {
      submit.disabled = true;
      submit.textContent = "Vérification…";
      try {
        let token;
        if (f.password) {
          if (!lock) throw new Error("Aucun mot de passe n'est encore défini : connectez-vous avec la clé GitHub.");
          try { token = await unlockToken(lock, f.password.value); }
          catch { throw new Error("Mot de passe incorrect."); }
        } else {
          token = f.token.value.trim();
        }
        if (!token) throw new Error("Indiquez votre clé GitHub.");
        await loginWithToken(token, remember, cfg, !!f.password);
      } catch (ex) {
        err.textContent = ex.message || "Connexion impossible.";
        submit.disabled = false;
        submit.textContent = "Se connecter";
        return;
      }
    }
    try {
      const d = JSON.parse(localStorage.getItem(DRAFT_KEY));
      if (d && Array.isArray(d.products)) site = d;
    } catch {}
    refreshSite();
    updateBar();
    render();
    toast("Bienvenue dans l'espace admin !");
  }

  async function loginWithToken(token, remember, cfg, viaPassword) {
    const r = await gh("", { token });
    if (!r.ok) {
      if (r.status === 401) throw new Error(viaPassword ? "La clé GitHub enregistrée a expiré : connectez-vous avec une nouvelle clé, puis redéfinissez le mot de passe dans Réglages." : "Clé GitHub invalide ou expirée.");
      throw new Error(`Cette clé ne donne pas accès au dépôt ${cfg.owner}/${cfg.repo}.`);
    }
    const repo = await r.json();
    if (!repo.permissions?.push) throw new Error("Cette clé ne donne pas le droit de modifier le dépôt.");
    let login = "";
    try { const u = await gh("https://api.github.com/user", { token }); if (u.ok) login = (await u.json()).login || ""; } catch {}
    session = { mode: "github", token, login, defaultBranch: repo.default_branch };
    storeSession(session, remember);
  }

  // ---------- Mot de passe admin : la clé GitHub est chiffrée avec ----------
  // PBKDF2 (600 000 tours) + AES-GCM. Sans le bon mot de passe, la clé
  // enregistrée dans data/site.json est illisible.
  const PW_ITER = 600000;
  const WEAK = ["admin", "administrateur", "motdepasse", "password", "azerty", "qwerty", "imprevu", "limprevu", "foodtruck", "123456"];
  const toB64 = (buf) => { let bin = ""; new Uint8Array(buf).forEach((x) => (bin += String.fromCharCode(x))); return btoa(bin); };
  const fromB64 = (str) => Uint8Array.from(atob(str), (c) => c.charCodeAt(0));
  async function deriveKey(pw, salt, iter) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: iter, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }
  async function lockToken(token, pw) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(pw, salt, PW_ITER);
    const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(token));
    return { v: 1, iter: PW_ITER, salt: toB64(salt), iv: toB64(iv), data: toB64(data) };
  }
  async function unlockToken(lock, pw) {
    const key = await deriveKey(pw, fromB64(lock.salt), lock.iter || PW_ITER);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(lock.iv) }, key, fromB64(lock.data));
    return new TextDecoder().decode(plain);
  }
  function passwordProblem(pw) {
    const low = pw.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]/g, "");
    if (pw.length < 10) return "Au moins 10 caractères.";
    const rest = WEAK.reduce((x, w) => x.split(w).join(""), low);
    if (rest.length < 6 || /^\d+$/.test(rest) && rest.length < 8) return "Trop facile à deviner : évitez « admin », le nom du truck, « motdepasse »…";
    if (/^\d+$/.test(pw)) return "Pas uniquement des chiffres.";
    if (new Set(pw).size < 5) return "Trop répétitif.";
    return "";
  }

  // ---------- Images ----------
  async function readImage(file, max) {
    if (!file.type.startsWith("image/")) throw new Error("type");
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.round(img.naturalWidth * scale);
      c.height = Math.round(img.naturalHeight * scale);
      const ctx = c.getContext("2d");
      if (file.type === "image/png") {
        ctx.drawImage(img, 0, 0, c.width, c.height);
        const png = c.toDataURL("image/png");
        if (png.length < 700000) return png;
      }
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL("image/jpeg", 0.85);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  // ---------- Publication ----------
  async function publish(okMsg) {
    if (busy || !isDirty()) return;
    busy = true;
    renderEditor();
    const data = structuredClone(site);
    data.updatedAt = Date.now();
    try {
      if (session.mode === "github") {
        const cfg = repoConfig();
        const prefix = cfg.dir ? cfg.dir + "/" : "";
        const branch = cfg.branch || session.defaultBranch;
        const ref = branch ? `?ref=${encodeURIComponent(branch)}` : "";
        // 1. Les photos importées deviennent des fichiers du dépôt
        const slots = [];
        if (/^data:image\//.test(data.brand.logo || "")) slots.push({ obj: data.brand, key: "logo", name: "logo" });
        data.products.forEach((p) => { if (/^data:image\//.test(p.image || "")) slots.push({ obj: p, key: "image", name: slug(p.name) }); });
        for (const [n, s] of slots.entries()) {
          const [, mime, b64] = s.obj[s.key].match(/^data:image\/([a-z]+);base64,(.*)$/i);
          const ext = mime.toLowerCase() === "jpeg" ? "jpg" : mime.toLowerCase();
          const file = `uploads/${s.name}-${Date.now().toString(36)}${n}.${ext}`;
          const r = await gh(`/contents/${encPath(prefix + file)}`, { method: "PUT", body: { message: `Photo ${file} (espace admin)`, content: b64, ...(branch ? { branch } : {}) } });
          if (!r.ok) throw new Error(await ghError(r));
          s.obj[s.key] = file;
        }
        // 2. Le contenu du site
        const path = `/contents/${encPath(prefix + "data/site.json")}`;
        const cur = await gh(path + ref);
        const sha = cur.ok ? (await cur.json()).sha : undefined;
        const r = await gh(path, { method: "PUT", body: { message: "Mise à jour du site (espace admin)", content: b64utf8(JSON.stringify(data, null, 1)), ...(sha ? { sha } : {}), ...(branch ? { branch } : {}) } });
        if (!r.ok) throw new Error(await ghError(r));
      }
      published = data;
      site = structuredClone(data);
      try { localStorage.setItem(LOCAL_PUB_KEY, JSON.stringify(data)); localStorage.removeItem(DRAFT_KEY); } catch {}
      busy = false;
      refreshSite();
      renderEditor();
      updateBar();
      toast(typeof okMsg === "string" ? okMsg : session.mode === "github" ? "✅ Publié ! Visible par tout le monde d'ici 1 à 2 minutes." : "✅ Enregistré (mode démo : sur cet appareil).");
    } catch (ex) {
      busy = false;
      renderEditor();
      toast(ex.message || "La publication a échoué.");
      if (/invalide ou expirée/.test(ex.message || "")) { session = null; clearSessionKeepDraft(); render(); updateBar(); }
    }
  }
  function clearSessionKeepDraft() {
    try { localStorage.removeItem(SESSION_KEY); sessionStorage.removeItem(SESSION_KEY); } catch {}
  }

  // ================================================================
  // API utilisée par app.js
  // ================================================================
  window.Admin = {
    // Contenu à afficher au démarrage : brouillon si l'admin est connecté
    initialSite(pub) {
      if (session || !githubMode()) {
        try {
          const lp = JSON.parse(localStorage.getItem(LOCAL_PUB_KEY));
          if (lp && Array.isArray(lp.products) && (lp.updatedAt || 0) > (pub.updatedAt || 0)) published = lp;
        } catch {}
      }
      if (session) {
        try {
          const d = JSON.parse(localStorage.getItem(DRAFT_KEY));
          if (d && Array.isArray(d.products)) return d;
        } catch {}
      }
      return structuredClone(published);
    },
    boot() {
      document.addEventListener("input", onField);
      document.addEventListener("change", onField);
      document.addEventListener("click", onClick);
      document.addEventListener("submit", onSubmit);
      document.addEventListener("toggle", (e) => {
        const d = e.target;
        if (d.classList?.contains("aprod")) d.open ? openItems.add(d.dataset.key) : openItems.delete(d.dataset.key);
      }, true);
      updateBar();
    },
    render,
  };
})();
