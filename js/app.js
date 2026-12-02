(function () {
  "use strict";

  var COURSE = window.COURSE;
  // Les textes de l'interface viennent de content/Interface*.md (COURSE.ui).

  var $ = function (id) { return document.getElementById(id); };
  var els = {
    sidebar: $("sidebar"), content: $("content"), toc: $("toc"), pager: $("pager"),
    notice: $("notice"), main: $("main"), search: $("search"), results: $("search-results"),
    menuBtn: $("menu-btn"), backdrop: $("backdrop"), themeBtn: $("theme-btn"), crumbs: $("crumbs"),
    parts: $("parts")
  };

  // Le bandeau des sous-parties reste collé sous la barre du haut : on réserve sa hauteur (variable, il peut
  // passer à la ligne) pour qu'un titre atteint par un lien ou la table des matières ne se cache pas dessous.
  function trackStickyOffset() {
    var root = document.documentElement;
    function update() {
      root.style.setProperty("--parts-h", els.parts.hidden ? "0px" : els.parts.offsetHeight + "px");
    }
    if (window.ResizeObserver) new ResizeObserver(update).observe(els.parts);
    window.addEventListener("resize", update);
    update();
  }
  trackStickyOffset();

  // ---------- Couleurs et identité : définies dans les fichiers markdown ----------
  // Colors.md (COURSE.colors) : couleur de chaque type de sous-partie ; Theme.md (COURSE.theme) : accent, police,
  // logo, favicon. Chaque couleur a une variante pour le thème sombre. Tout est facultatif.
  function themed(selector, property, pair) {   // règles CSS clair / sombre (bouton ◐ ou réglage du système)
    var on = selector === ":root" ? "" : " " + selector;   // « :root » lui-même, ou un élément qu'il contient
    return selector + "{" + property + ":" + pair.light + "}" +
      ':root[data-theme="dark"]' + on + "{" + property + ":" + pair.dark + "}" +
      "@media (prefers-color-scheme: dark){:root:not([data-theme=\"light\"])" + on + "{" + property + ":" + pair.dark + "}}";
  }
  (function applyStyles() {
    var css = "", theme = COURSE.theme || {};
    Object.keys(COURSE.colors || {}).forEach(function (kind) {
      css += themed(".kind-" + kind, "--kind", COURSE.colors[kind]);
    });
    if (theme.accent) css += themed(":root", "--accent", theme.accent);
    if (theme.font) css += ":root{--font:" + theme.font + "}";
    var style = document.createElement("style");
    style.textContent = css;
    document.head.appendChild(style);
    if (theme.logo) {
      var logo = document.getElementById("logo");
      logo.src = theme.logo;
      logo.hidden = false;
    }
    if (theme.favicon) {
      var icon = document.createElement("link");
      icon.rel = "icon";
      icon.href = theme.favicon;
      document.head.appendChild(icon);
    }
  })();

  // ---------- Stockage (peut être indisponible) ----------
  function store(key, value) {
    try {
      if (value === undefined) return localStorage.getItem(key);
      if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value);
    } catch (e) { /* ignoré */ }
    return null;
  }

  // ---------- Données : un arbre récursif, sans niveau en dur ----------
  // Chaque noeud est une catégorie (page de sélection, avec children) ou un chapitre (avec parts).
  var root = COURSE.root;
  var allChapters = [];   // tous les chapitres, dans l'ordre de l'arbre (précédent / suivant, recherche)
  (function link(node, parent, path) {
    node.parent = parent;
    node.key = path.join("/");   // adresse : ids depuis la racine
    node.path = path;
    node.byId = {};
    if (node.kind === "chapter") {
      node.gi = allChapters.length;
      allChapters.push(node);
      node.parts.forEach(function (p) { p.chapter = node; });
    } else {
      node.children.forEach(function (c) { node.byId[c.id] = c; link(c, node, path.concat(c.id)); });
    }
  })(root, null, []);

  // Langues : définies dans Languages.md ; la première est la langue par défaut (repli).
  var LANGS = COURSE.languages;
  var DEFAULT = LANGS[0].code;
  function isLang(code) { return LANGS.some(function (l) { return l.code === code; }); }
  var saved = store("lang");
  var lang = isLang(saved) ? saved
    : (isLang((navigator.language || "").slice(0, 2)) ? navigator.language.slice(0, 2) : DEFAULT);

  var current = null;      // chapitre affiché (ou null)
  var currentSegs = [];    // segments de route après la langue
  var sidebarNode = null;  // module dont le menu est affiché (null hors d'un cours)
  var currentQuery = "";   // « ?s=ancre » de l'adresse, conservée au changement de langue
  var currentPart = null;  // sous-partie affichée

  // Valeur dans la langue courante, sinon dans la langue par défaut.
  function tr(map) { return (map && (map[lang] || map[DEFAULT])) || ""; }
  function partText(p) { return p.md[lang] || p.md[DEFAULT]; }
  function title(node) { return tr(node.title); }
  function summary(node) { return tr(node.summary); }
  // Texte d'interface (Interface*.md) : langue courante, sinon langue par défaut, sinon la clé.
  function tIn(key, l) {
    var ui = COURSE.ui;
    return (ui[l] && ui[l][key]) || (ui[DEFAULT] && ui[DEFAULT][key]) || "";
  }
  function t(key) { return tIn(key, lang) || key; }
  // Badge d'une sous-partie : son nom dans Names[.code].md du chapitre (p.label = {code: nom}, null sans badge).
  function partLabel(p, l) { return (p.label && (p.label[l || lang] || p.label[DEFAULT])) || ""; }
  // Textes statiques de index.html : data-i18n (contenu), data-i18n-aria, data-i18n-placeholder.
  function applyStaticTexts() {
    document.querySelectorAll("[data-i18n]").forEach(function (n) { n.textContent = t(n.dataset.i18n); });
    document.querySelectorAll("[data-i18n-aria]").forEach(function (n) { n.setAttribute("aria-label", t(n.dataset.i18nAria)); });
    document.querySelectorAll("[data-i18n-placeholder]").forEach(function (n) { n.placeholder = t(n.dataset.i18nPlaceholder); });
  }
  function href() { return "#/" + lang + (arguments.length ? "/" + Array.prototype.join.call(arguments, "/") : ""); }

  // --- aides sur l'arbre ---
  function nodeHref(node, partId) { return href.apply(null, partId ? node.path.concat(partId) : node.path); }
  function isCourse(n) {   // catégorie dont tous les enfants sont des chapitres : elle s'ouvre sur son premier chapitre
    return n.kind === "category" && n.course !== false && n.children.length > 0 &&
      n.children.every(function (c) { return c.kind === "chapter"; });
  }
  function startOf(n) { while (n.kind === "category") n = n.children[0]; return n; }   // 1er chapitre sous un noeud
  function cardTarget(n) { return nodeHref(isCourse(n) ? n.children[0] : n); }
  function itemWord(n) { return n.parent ? tr(n.parent.item) : ""; }   // « Module » : mot défini par le Summary du parent
  // Numéro d'un noeud, sauf si le Summary de son parent demande de ne pas les afficher (« - numbers: no »).
  function numberOf(n) {
    if (n.number === null || n.number === undefined) return "";
    if (n.parent && n.parent.numbers === false) return "";
    return String(n.number);
  }
  // « Module 3 – Claude Code… » : mot du parent + numéro + titre. Sans numéro affiché : le titre seul.
  function nodeLabel(n) {
    return numberOf(n) ? [itemWord(n), numberOf(n)].filter(Boolean).join(" ") + " – " + title(n) : title(n);
  }
  function ancestors(n) {   // du plus haut (sans la racine) jusqu'à n
    var chain = [];
    for (; n && n.parent; n = n.parent) chain.unshift(n);
    return chain;
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }
  function slug(s) {
    return s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "section";
  }

  // ---------- Markdown ----------
  marked.use({
    gfm: true,
    renderer: {
      // HTML brut désactivé : affiché comme texte.
      html: function (x) { return escapeHtml(typeof x === "object" ? x.text : x); }
    }
  });

  function renderMarkdown(md) {
    els.content.innerHTML = marked.parse(md);

    var seen = {};
    var tocItems = [];
    els.content.querySelectorAll("h1, h2, h3").forEach(function (h) {
      var base = slug(h.textContent), id = base, n = 2;
      while (seen[id]) id = base + "-" + n++;
      seen[id] = true;
      h.id = id;
      if (h.tagName !== "H1") tocItems.push({ id: id, text: h.textContent, level: h.tagName.toLowerCase() });
    });

    els.content.querySelectorAll("a[href]").forEach(function (a) {   // liens http(s) : nouvel onglet
      if (/^https?:/i.test(a.getAttribute("href"))) { a.target = "_blank"; a.rel = "noopener"; }
    });

    els.content.querySelectorAll("table").forEach(function (tb) {
      var wrap = document.createElement("div");
      wrap.className = "table-wrap";
      tb.parentNode.insertBefore(wrap, tb);
      wrap.appendChild(tb);
    });

    els.content.querySelectorAll("pre").forEach(function (pre) {
      var code = pre.querySelector("code");
      if (code) {
        var m = /language-([\w+-]+)/.exec(code.className);
        if (m && !hljs.getLanguage(m[1])) code.className = "";
        hljs.highlightElement(code);
      }
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "copy";
      btn.textContent = t("code.copy");
      btn.addEventListener("click", function () {
        var src = code ? code.textContent : pre.textContent;
        var done = function () {
          btn.textContent = t("code.copied");
          setTimeout(function () { btn.textContent = t("code.copy"); }, 1500);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(src).then(done, function () {});
        }
      });
      pre.appendChild(btn);
    });

    els.toc.innerHTML = "";
    if (tocItems.length > 1) {
      var head = document.createElement("strong");
      head.textContent = t("toc.title");
      els.toc.appendChild(head);
      tocItems.forEach(function (it) {
        var a = document.createElement("a");
        a.href = href(current.key, currentPart.id) + "?s=" + it.id;
        a.className = it.level === "h3" ? "l3" : "";
        a.textContent = it.text;
        a.addEventListener("click", function (e) {
          e.preventDefault();
          var target = document.getElementById(it.id);
          if (target) target.scrollIntoView();
        });
        els.toc.appendChild(a);
      });
    }
  }

  // ---------- Fil d'Ariane ----------
  function renderCrumbs(items) {
    // items : [{label, href?}] ; le dernier n'est pas un lien.
    els.crumbs.innerHTML = "";
    if (!items.length) return;
    var all = [{ label: t("site"), href: href() }].concat(items);
    all.forEach(function (it, i) {
      if (i) {
        var sep = document.createElement("span");
        sep.className = "sep";
        sep.textContent = t("icon.separator");
        els.crumbs.appendChild(sep);
      }
      var last = i === all.length - 1;
      var node = document.createElement(last || !it.href ? "span" : "a");
      if (!last && it.href) node.href = it.href;
      if (last) node.setAttribute("aria-current", "page");
      node.textContent = it.label;
      els.crumbs.appendChild(node);
    });
  }

  // ---------- Barre latérale : uniquement dans un cours (chapitre) ----------
  // En haut, un bouton « ← … » ramène à la catégorie qui contient le cours ; puis le cours courant et ses
  // chapitres.
  function renderSidebar(course) {
    sidebarNode = course;
    els.sidebar.innerHTML = "";
    var up = course.parent;

    var back = document.createElement("a");
    back.className = "side-back";
    back.href = nodeHref(up);
    var upLabel = up.parent ? title(up) : t("nav.home");
    back.textContent = t("icon.back") + " " + upLabel;
    back.title = t("nav.backTo").replace("{name}", upLabel);
    els.sidebar.appendChild(back);

    var h = document.createElement("h2");
    h.textContent = nodeLabel(course);
    els.sidebar.appendChild(h);

    var ol = document.createElement("ol");
    course.children.forEach(function (c) {
      if (c.kind !== "chapter") return;
      var li = document.createElement("li");
      var a = document.createElement("a");
      a.href = nodeHref(c);
      if (c === current) a.setAttribute("aria-current", "page");
      a.innerHTML = (numberOf(c) ? '<span class="num">' + escapeHtml(numberOf(c)) + "</span>" : "") + escapeHtml(title(c));
      li.appendChild(a);
      ol.appendChild(li);
    });
    els.sidebar.appendChild(ol);
    var active = ol.querySelector('[aria-current="page"]');
    if (active) active.scrollIntoView({ block: "nearest" });
  }

  // Lien « ← retour » en haut des pages de sélection (pas de barre latérale hors d'un cours).
  function backLink(target, label) {
    return '<a class="back-link" href="' + target + '">' + escapeHtml(t("icon.back") + " " + label) + "</a>";
  }

  // Fil d'Ariane d'un noeud : ses ancêtres cliquables, puis lui. Un cours (tous ses enfants sont des chapitres)
  // n'a pas de page de sélection : il est affiché en texte.
  function crumbTrail(node) {
    var chain = ancestors(node);
    return chain.map(function (n, i) {
      if (i === chain.length - 1) return { label: title(n) };
      return isCourse(n) ? { label: nodeLabel(n) } : { label: title(n), href: nodeHref(n) };
    });
  }

  // ---------- Pages ----------
  function resetPage(picker) {
    document.body.classList.toggle("picker", !!picker);
    els.notice.hidden = true;
    els.parts.hidden = true;
    els.parts.innerHTML = "";   // le bandeau n'existe que sur un chapitre qui a des sous-parties
    els.toc.innerHTML = "";
    els.pager.innerHTML = "";
    if (picker) { current = null; sidebarNode = null; els.sidebar.innerHTML = ""; }
    window.scrollTo(0, 0);
  }

  function cardsHtml(items) {
    return '<div class="grid">' + items.map(function (it) {
      return '<a class="card" href="' + it.href + '">' +
        (it.tag ? '<span class="tag">' + escapeHtml(it.tag) + "</span>" : "") +
        "<h3>" + escapeHtml(it.title) + "</h3>" +
        (it.desc ? "<p>" + escapeHtml(it.desc) + "</p>" : "") +
        (it.meta ? '<span class="meta">' + escapeHtml(it.meta) + "</span>" : "") + "</a>";
    }).join("") + "</div>";
  }

  // Une catégorie, quel que soit son niveau, s'affiche toujours pareil : titre, description et une carte
  // par enfant. Le vocabulaire (« Module », « sections »…) vient des lignes item/items de son Summary.
  function showCategory(node) {
    resetPage(true);
    renderCrumbs(crumbTrail(node));
    var cards = node.children.map(function (child) {
      var tag = [tr(node.item), numberOf(child)].filter(Boolean).join(" ");
      var meta = "";
      if (child.kind === "category") {
        var n = child.children.length;
        meta = n + " " + (n === 1 ? tr(child.item) || t("count.item.one") : tr(child.items) || t("count.item.many")).toLowerCase();
      }
      return { href: cardTarget(child), tag: tag, title: title(child), desc: summary(child), meta: meta };
    });
    els.content.innerHTML = '<div class="home">' +
      (node.parent ? backLink(nodeHref(node.parent), node.parent.parent ? title(node.parent) : t("nav.home")) : "") +
      "<h1>" + escapeHtml(title(node)) + "</h1>" +
      (summary(node) ? '<p class="lead">' + escapeHtml(summary(node)) + "</p>" : "") +
      cardsHtml(cards) + "</div>";
    document.title = ancestors(node).reverse().map(title).concat(t("site")).join(" – ") || t("site");
  }

  // ---------- Sous-parties d'un chapitre : un fichier par sous-partie, dans l'ordre des numéros ----------
  // Bandeau d'étapes au-dessus du chapitre : une pastille par fichier, colorée selon son type (nom du fichier).
  function renderStepper(c, idx) {
    els.parts.innerHTML = "";
    els.parts.hidden = c.parts.length < 2;
    if (c.parts.length < 2) return;
    var list = document.createElement("ol");
    c.parts.forEach(function (p, i) {
      var li = document.createElement("li");
      var a = document.createElement("a");
      a.href = href(c.key, p.id);
      a.className = "step" + (p.kind ? " kind-" + p.kind : "");
      a.textContent = a.title = partLabel(p);
      if (i === idx) a.setAttribute("aria-current", "step");
      li.appendChild(a);
      list.appendChild(li);
    });
    els.parts.appendChild(list);
    var progress = document.createElement("span");
    progress.className = "parts-progress";
    progress.textContent = t("parts.progress").replace("{n}", idx + 1).replace("{total}", c.parts.length);
    els.parts.appendChild(progress);
  }

  // Précédent / suivant : d'abord entre les sous-parties du chapitre, puis de chapitre en chapitre dans l'ordre
  // de l'arbre. Quand le voisin est dans un autre cours, le lien propose ce cours (« Module 2 – … »).
  function renderPager(c, idx) {
    els.pager.innerHTML = "";
    function link(target, cls, label, text) {
      var a = document.createElement("a");
      a.href = target;
      a.className = cls;
      a.innerHTML = '<span class="dir">' + escapeHtml(label) + "</span>" + escapeHtml(text);
      els.pager.appendChild(a);
    }
    function neighbour(other, cls, label) {
      if (!other) return;
      if (other.parent === c.parent) return link(nodeHref(other), cls, label, title(other));
      var start = cls === "prev" ? startOf(other.parent) : other;   // arrivée au début du cours voisin
      link(nodeHref(start), cls, label, nodeLabel(other.parent));
    }
    if (idx > 0) link(nodeHref(c, c.parts[idx - 1].id), "prev", t("parts.previous"), partLabel(c.parts[idx - 1]));
    else neighbour(allChapters[c.gi - 1], "prev", t("pager.previous"));
    if (idx < c.parts.length - 1) link(nodeHref(c, c.parts[idx + 1].id), "next", t("parts.next"), partLabel(c.parts[idx + 1]));
    else neighbour(allChapters[c.gi + 1], "next", t("pager.next"));
  }

  // Un chapitre s'ouvre sur sa première sous-partie, sauf si l'adresse en désigne une autre.
  function showChapter(c, partId, anchor) {
    resetPage(false);
    current = c;
    var idx = 0;
    c.parts.forEach(function (p, i) { if (p.id === partId) idx = i; });
    var part = currentPart = c.parts[idx];
    renderSidebar(c.parent);
    renderCrumbs(crumbTrail(c));
    els.notice.hidden = !!part.md[lang];
    if (!els.notice.hidden) els.notice.textContent = t("chapter.untranslated");
    renderMarkdown(partText(part));
    if (part.label) {   // badge : « Teaching », « Checkpoint 3 »… (nom du fichier)
      els.content.insertAdjacentHTML("afterbegin",
        '<p class="part-label' + (part.kind ? " kind-" + part.kind : "") + '">' + escapeHtml(partLabel(part)) + "</p>");
    }
    renderStepper(c, idx);
    renderPager(c, idx);
    document.title = title(c) + (c.parts.length > 1 ? " · " + partLabel(part) : "") + " – " + t("site");
    var target = anchor && document.getElementById(anchor);
    if (target) target.scrollIntoView();
  }

  function showNotFound() {
    resetPage(true);
    renderCrumbs([]);
    els.content.innerHTML = "<h1>" + escapeHtml(t("error.code")) + "</h1><p>" + escapeHtml(t("error.notFound")) +
      ' <a href="' + href() + '">' + escapeHtml(t("icon.back")) + "</a></p>";
    document.title = t("error.code") + " – " + t("site");
  }

  // ---------- Routage ----------
  // #/<lang>/<id>/<id>/…  : on descend dans l'arbre, quelle que soit sa profondeur.
  //   - catégorie            -> sa page de sélection (cartes) ; un cours (que des chapitres) s'ouvre sur son 1er chapitre
  //   - chapitre             -> sa 1re sous-partie ; un id de plus désigne la sous-partie : …/<chapitre>/<sous-partie>
  //   - ?s=<ancre> en fin d'adresse : titre à atteindre dans la page
  function resolve(segs) {
    var node = root;
    for (var i = 0; i < segs.length; i++) {
      if (node.kind === "chapter") return i === segs.length - 1 ? { node: node, partId: segs[i] } : null;
      node = node.byId[segs[i]];
      if (!node) return null;
    }
    return { node: node, partId: null };
  }

  function route() {
    closeMenu();
    hideResults();
    var raw = location.hash.replace(/^#\/?/, "");
    var qs = raw.split("?");
    var segs = qs[0].split("/").filter(Boolean);
    currentQuery = qs[1] ? "?" + qs[1] : "";
    var anchor = (/(?:^|&)s=([^&]+)/.exec(qs[1] || "") || [])[1];

    if (isLang(segs[0])) {
      if (segs[0] !== lang) setLang(segs[0], true);
      segs = segs.slice(1);
    }
    currentSegs = segs;

    var hit = resolve(segs);
    if (!hit) return showNotFound();
    if (hit.node.kind === "chapter") return showChapter(hit.node, hit.partId, anchor ? decodeURIComponent(anchor) : null);
    if (isCourse(hit.node)) { location.replace(nodeHref(hit.node.children[0])); return; }
    showCategory(hit.node);
  }

  function setLang(l, silent) {
    lang = l;
    store("lang", l);
    document.documentElement.lang = l;
    document.querySelectorAll(".lang button").forEach(function (b) {
      b.setAttribute("aria-pressed", String(b.dataset.lang === l));
    });
    applyStaticTexts();
    if (sidebarNode) renderSidebar(sidebarNode);
    if (!silent) location.hash = href.apply(null, currentSegs) + currentQuery;
  }

  // ---------- Recherche plein texte ----------
  var index = null;
  function buildIndex() {
    index = {};
    LANGS.forEach(function (l) { index[l.code] = []; });
    allChapters.forEach(function (c) {
      c.parts.forEach(function (p) {
        LANGS.forEach(function (lg) {
          var l = lg.code;
          var body = p.md[l] || p.md[DEFAULT];
          var ttl = (c.title[l] || c.title[DEFAULT]) + (p.label ? " · " + partLabel(p, l) : "");
          index[l].push({ c: c, p: p, title: ttl, tl: ttl.toLowerCase(), body: body, bl: body.toLowerCase() });
        });
      });
    });
  }

  function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

  function search(q) {
    if (!index) buildIndex();
    var terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return [];
    var hits = [];
    index[lang].forEach(function (e, n) {
      var score = 0;
      for (var i = 0; i < terms.length; i++) {
        var inTitle = e.tl.indexOf(terms[i]) !== -1;
        var pos = e.bl.indexOf(terms[i]);
        if (!inTitle && pos === -1) return;
        score += (inTitle ? 10 : 0) + (pos !== -1 ? 1 : 0);
      }
      var p = e.bl.indexOf(terms[0]);
      var snippet = "";
      if (p !== -1) {
        var from = Math.max(0, p - 50);
        snippet = (from > 0 ? "…" : "") + e.body.slice(from, p + 110).replace(/\s+/g, " ") + "…";
      }
      hits.push({ e: e, n: n, score: score, snippet: snippet });
    });
    hits.sort(function (a, b) { return b.score - a.score || a.n - b.n; });
    return hits.slice(0, 20).map(function (h) { h.terms = terms; return h; });
  }

  function highlight(s, terms) {
    return escapeHtml(s).replace(new RegExp(terms.map(function (x) { return escapeRe(escapeHtml(x)); }).join("|"), "gi"), function (m) {
      return "<mark>" + m + "</mark>";
    });
  }

  function hideResults() { els.results.hidden = true; }

  function renderResults() {
    var q = els.search.value.trim();
    if (q.length < 2) return hideResults();
    var hits = search(q);
    els.results.innerHTML = "";
    if (!hits.length) {
      var li = document.createElement("li");
      li.className = "empty";
      li.textContent = t("search.empty");
      els.results.appendChild(li);
    }
    hits.forEach(function (h) {
      var c = h.e.c;
      var li = document.createElement("li");
      var a = document.createElement("a");
      a.href = nodeHref(c, h.e.p.id);
      a.innerHTML = '<div class="r-title">' + highlight(h.e.title, h.terms) + "</div>" +
        '<div class="r-meta">' + escapeHtml(ancestors(c).slice(0, -1).map(function (n) { return isCourse(n) ? nodeLabel(n) : title(n); }).concat(numberOf(c) || []).join(" · ")) + "</div>" +
        (h.snippet ? '<div class="r-snip">' + highlight(h.snippet, h.terms) + "</div>" : "");
      a.addEventListener("click", function () { els.search.value = ""; });
      li.appendChild(a);
      els.results.appendChild(li);
    });
    els.results.hidden = false;
  }

  // ---------- Thème ----------
  var media = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  function isDark() {
    var explicit = document.documentElement.getAttribute("data-theme");
    return explicit ? explicit === "dark" : !!(media && media.matches);
  }
  function applyHlTheme() {
    $("hl-light").disabled = isDark();
    $("hl-dark").disabled = !isDark();
  }
  function initTheme() {
    var saved = store("theme");
    if (saved === "light" || saved === "dark") document.documentElement.setAttribute("data-theme", saved);
    applyHlTheme();
    if (media && media.addEventListener) media.addEventListener("change", applyHlTheme);
    els.themeBtn.addEventListener("click", function () {
      var next = isDark() ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      store("theme", next);
      applyHlTheme();
    });
  }

  // ---------- Menu mobile ----------
  function openMenu() {
    document.body.classList.add("menu-open");
    els.backdrop.hidden = false;
    els.menuBtn.setAttribute("aria-expanded", "true");
  }
  function closeMenu() {
    document.body.classList.remove("menu-open");
    els.backdrop.hidden = true;
    els.menuBtn.setAttribute("aria-expanded", "false");
  }

  // ---------- Init ----------
  // Sélecteur de langue généré depuis Languages.md.
  var langBox = document.querySelector(".lang");
  LANGS.forEach(function (l) {
    var b = document.createElement("button");
    b.type = "button";
    b.dataset.lang = l.code;
    b.textContent = tIn("language.display", DEFAULT) === "label" ? l.label : l.code.toUpperCase();
    b.title = l.label;
    b.addEventListener("click", function () { if (b.dataset.lang !== lang) setLang(b.dataset.lang); });
    langBox.appendChild(b);
  });
  els.menuBtn.addEventListener("click", function () {
    document.body.classList.contains("menu-open") ? closeMenu() : openMenu();
  });
  els.backdrop.addEventListener("click", closeMenu);
  els.search.addEventListener("input", renderResults);
  els.search.addEventListener("focus", renderResults);
  document.addEventListener("click", function (e) {
    if (!e.target.closest(".search")) hideResults();
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") { hideResults(); closeMenu(); }
    if (e.key === "/" && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) {
      e.preventDefault();
      els.search.focus();
    }
  });
  window.addEventListener("hashchange", route);

  // Rechargement automatique quand content.js change : seulement avec « index.html?live » servi en http (make dev).
  if (/^https?:$/.test(location.protocol) && /[?&]live\b/.test(location.search)) {
    var lastBuild = null;
    setInterval(function () {
      fetch("js/content.js", { method: "HEAD", cache: "no-store" }).then(function (r) {
        var version = r.headers.get("last-modified") || r.headers.get("etag");
        if (lastBuild && version && version !== lastBuild) location.reload();
        lastBuild = version || lastBuild;
      }).catch(function () {});
    }, 1500);
  }

  initTheme();
  setLang(lang, true);
  route();
})();
