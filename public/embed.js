/*
 * Eventro — formularz rejestracji, agenda lub prelegenci na Twojej stronie.
 * Użycie: <div data-eventro-event="adres-wydarzenia"></div>
 *         <script src="https://eventro.pl/embed.js" async></script>
 * Widok: data-eventro-view="agenda" albo "prelegenci" (bez atrybutu — formularz rejestracji).
 * Skrypt wstawia ramkę i dopasowuje jej wysokość do treści. Kilka widoków na jednej stronie — kilka elementów.
 */
(function () {
  var script = document.currentScript;
  var origin = script && script.src ? new URL(script.src).origin : "https://eventro.pl";
  var frames = [];
  var VIEWS = {
    formularz: { path: "", title: "Rejestracja na wydarzenie" },
    agenda: { path: "/agenda", title: "Agenda wydarzenia" },
    prelegenci: { path: "/prelegenci", title: "Prelegenci wydarzenia" },
  };

  function mount(el) {
    if (el.getAttribute("data-eventro-mounted")) return;
    var slug = (el.getAttribute("data-eventro-event") || "").trim();
    if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(slug)) return;
    var view = VIEWS[(el.getAttribute("data-eventro-view") || "formularz").trim().toLowerCase()];
    if (!view) return;
    el.setAttribute("data-eventro-mounted", "1");
    var iframe = document.createElement("iframe");
    var params = new URLSearchParams(window.location.search);
    var src = origin + "/embed/" + slug + view.path;
    if (params.get("utm_source")) src += "?utm_source=" + encodeURIComponent(params.get("utm_source"));
    iframe.src = src;
    iframe.title = view.title;
    iframe.loading = "lazy";
    iframe.setAttribute("allow", "clipboard-write");
    iframe.style.cssText = "width:100%;border:0;min-height:480px;display:block;background:transparent;";
    el.appendChild(iframe);
    frames.push(iframe);
  }

  window.addEventListener("message", function (event) {
    if (event.origin !== origin) return;
    var data = event.data;
    if (!data || data.type !== "eventro:embed-height" || typeof data.height !== "number") return;
    for (var i = 0; i < frames.length; i++) {
      if (frames[i].contentWindow === event.source) {
        frames[i].style.minHeight = "0";
        frames[i].style.height = Math.max(200, Math.min(data.height, 6000)) + "px";
      }
    }
  });

  function init() {
    var nodes = document.querySelectorAll("[data-eventro-event]");
    for (var i = 0; i < nodes.length; i++) mount(nodes[i]);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
