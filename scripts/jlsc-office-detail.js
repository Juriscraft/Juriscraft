import { createJurisCraftClient } from "./core/supabase-client.js";

async function refreshPublishedOfficeDuties() {
  const office = document.querySelector("[data-office-title]");
  const dutyList = document.getElementById("office-duty-list");
  const status = document.getElementById("office-duty-status");
  if (!office || !dutyList || !status) return;
  const client = createJurisCraftClient();
  const officeTitle = office.dataset.officeTitle;
  try {
    const { data, error } = await client
      .from("jlsc_governance_content")
      .select("table_data")
      .eq("slug", "office-duties")
      .eq("status", "published")
      .eq("is_public", true)
      .maybeSingle();
    const row = !error && Array.isArray(data?.table_data)
      ? data.table_data.find((entry) => entry?.office === officeTitle)
      : null;
    if (row && typeof row.duties === "string" && row.duties.trim()) {
      const points = row.duties.split(/;\s*/).filter(Boolean);
      if (points.length) {
        dutyList.replaceChildren(...points.map((point) => {
          const item = document.createElement("li");
          item.textContent = point;
          return item;
        }));
      }
      if (typeof row.accountability === "string" && row.accountability.trim()) {
        const accountability = document.getElementById("office-accountability");
        if (accountability) accountability.textContent = row.accountability;
      }
      status.textContent = "Synced with the current public JLSC duty record.";
    } else {
      status.textContent = "Showing the published JLSC office record.";
    }
  } catch {
    // The complete, crawler-visible page snapshot remains available without this refresh.
    status.textContent = "Showing the published JLSC office record.";
  }
}

refreshPublishedOfficeDuties();
