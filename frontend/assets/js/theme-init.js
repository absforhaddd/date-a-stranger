/* Zero-flash theme bootstrap: Warm Midnight Romance defaults to dark mode. */
(function () {
  var t = null;
  try { t = localStorage.getItem("das_theme"); } catch (e) {}
  if (t !== "light" && t !== "dark") t = "dark";
  document.documentElement.setAttribute("data-theme", t);
})();
