import "./jc-supabase.js";

const supabase = window.jcSupabase;
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const trackNames = { llb_course: "LL.B. Courses", lat: "LAT Preparation", gat: "GAT Preparation", llm: "LLM in Law", phd_law: "PhD in Law", bar_vocational: "Bar Vocational Course", judiciary_prep: "Judiciary Preparation" };

function money(fee) {
  if (!fee) return `<span class="jc-badge jc-badge--free">Free</span>`;
  const amount = Number(fee.amount || 0);
  const formatted = amount.toLocaleString(undefined, { maximumFractionDigits: 0 });
  return `<span class="jc-price-amount">${esc(fee.currency || "PKR")} ${formatted}</span><span class="jc-price-note">one-time, unlocks remaining modules</span>`;
}

function priceCard(course, fee) {
  const track = trackNames[course.track] || course.track || "Course";
  return `<article class="card jc-price-card">
    <div class="jc-eyebrow-sm">${esc(track)}</div>
    <h2 class="jc-row-title">${esc(course.title)}</h2>
    ${course.description ? `<p class="jc-row-sub">${esc(course.description)}</p>` : ""}
    <p class="jc-free-line">✓ First module always free to preview</p>
    <div class="jc-price-box">${money(fee)}</div>
    ${fee && fee.discount_note ? `<p class="jc-muted-sm">${esc(fee.discount_note)}</p>` : ""}
    <a class="cta jc-row-btn" href="/course-detail.html?course=${course.id}">View curriculum →</a>
  </article>`;
}

async function renderPricing() {
  const box = document.querySelector("#pricing-box"); if (!box) return;
  try {
    const { data: courses, error } = await supabase.from("courses")
      .select("id,title,description,track").eq("status", "published").eq("format", "course").order("sort_order");
    if (error) throw error;
    const ids = (courses || []).map((c) => c.id);
    let fees = [];
    if (ids.length) {
      const { data } = await supabase.from("course_fees")
        .select("course_id,amount,currency,discount_note,fee_type,is_active").in("course_id", ids).eq("is_active", true);
      fees = data || [];
    }
    const feeMap = {};
    fees.forEach((f) => { if (!feeMap[f.course_id]) feeMap[f.course_id] = f; });
    box.innerHTML = (courses && courses.length)
      ? courses.map((c) => priceCard(c, feeMap[c.id])).join("")
      : `<p>Pricing will appear here once courses are published.</p>`;
  } catch (error) {
    box.innerHTML = `<p role="alert">Pricing is temporarily unavailable. Please try again later.</p>`;
    console.error("Pricing load failed", error);
  }
}

renderPricing();
