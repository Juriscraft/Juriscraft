// Add "syllabus" to the VIEWS map (merge into the existing VIEWS object in app-main.js):
//   syllabus: "#v-syllabus"

// Syllabus tabs (merged from the Law Syllabus Portal) — purely static content, no backend.
function sylShow(tab) {
  document.querySelectorAll(".syl-panel").forEach(p => p.style.display = (p.id === "syl-panel-" + tab) ? "block" : "none");
  document.querySelectorAll(".syl-tab-btn").forEach(b => b.classList.toggle("active", b.dataset.sylTab === tab));
  scrollTo(0, 0);
  return false;
}
window.sylShow = sylShow;

// Add this line inside route(), alongside the other `if (name === ...)` checks:
//   if (name === "syllabus") sylShow("overview");
