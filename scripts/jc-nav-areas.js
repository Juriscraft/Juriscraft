// scripts/jc-nav-areas.js
//
// Single source of truth for the "Practice Areas" nav submenu. Any page
// that includes this script and has an element with id="nav-area-menu"
// inside its nav will get the full, always-current list of practice
// areas (name + /practice-area?area=<slug> link) populated live from
// Supabase's practice_areas table — the same table practice-area.html
// reads from. No page should ever hardcode this list: add a new row in
// Supabase and every page picks it up automatically on next load, no
// per-page edits anywhere.
import "/scripts/jc-supabase.js";

(async function () {
  const navMenu = document.getElementById("nav-area-menu");
  if (!navMenu) return; // this page doesn't have the submenu slot

  try {
    const { data, error } = await window.jcSupabase
      .from("practice_areas")
      .select("name,slug")
      .order("sort_order");

    if (error || !data || !data.length) {
      navMenu.textContent = "Unavailable";
      return;
    }

    navMenu.innerHTML = "";
    data.forEach(function (row) {
      const a = document.createElement("a");
      a.href = "/practice-area?area=" + encodeURIComponent(row.slug);
      a.textContent = row.name;
      navMenu.appendChild(a);
    });
  } catch (e) {
    navMenu.textContent = "Unavailable";
  }
})();
