var WA_NUMBER = "528683627506";
function link(m){return "https://wa.me/"+WA_NUMBER+"?text="+encodeURIComponent(m)}
document.querySelectorAll("a.wa[data-msg]").forEach(function(a){
  a.href=link(a.getAttribute("data-msg"));a.target="_blank";a.rel="noopener";
});