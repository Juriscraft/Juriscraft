import { createJurisCraftClient, SUPABASE_ANON_KEY, SUPABASE_URL } from "./core/supabase-client.js";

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

function appendProfileText(container, label, value) {
  if (typeof value !== "string" || !value.trim()) return;
  const section = document.createElement("div");
  section.className = "jlsc-profile-field";
  const heading = document.createElement("h3");
  heading.textContent = label;
  const paragraph = document.createElement("p");
  paragraph.textContent = value;
  section.append(heading, paragraph);
  container.append(section);
}

async function refreshPublishedOfficeProfile() {
  const office = document.querySelector("[data-office-title][data-office-code]");
  const content = document.getElementById("office-profile-content");
  if (!office || !content) return;
  const designationCode = office.dataset.officeCode;
  if (!/^JLSC-(0[1-9]|10)$/.test(designationCode || "")) return;

  try {
    const url = new URL(`${SUPABASE_URL}/functions/v1/jlsc-office-profile`);
    url.searchParams.set("designation_code", designationCode);
    const response = await fetch(url, {
      method: "GET",
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      },
    });
    if (!response.ok) return;
    const payload = await response.json();
    const profile = payload?.profile;
    const fields = profile?.fields;
    if (!profile || profile.designationCode !== designationCode || !fields || typeof fields !== "object") return;

    const card = document.createElement("div");
    card.className = "jlsc-profile-card";
    const identity = document.createElement("div");
    identity.className = "jlsc-profile-identity";
    if (typeof fields.photoUrl === "string") {
      try {
        const photoUrl = new URL(fields.photoUrl);
        const expectedHost = new URL(SUPABASE_URL).host;
        if (photoUrl.protocol === "https:" && photoUrl.host === expectedHost && photoUrl.pathname.includes("/storage/v1/object/sign/jlsc-office-profile-private/")) {
          const image = document.createElement("img");
          image.className = "jlsc-profile-photo";
          image.src = photoUrl.href;
          image.alt = fields.displayName ? `${fields.displayName} — ${office.dataset.officeTitle}` : `Approved photo for ${office.dataset.officeTitle}`;
          image.referrerPolicy = "no-referrer";
          identity.append(image);
        }
      } catch {
        // Ignore malformed or cross-origin photo URLs.
      }
    }
    const name = document.createElement("h3");
    name.className = "jlsc-profile-name";
    name.textContent = typeof fields.displayName === "string" && fields.displayName.trim()
      ? fields.displayName
      : office.dataset.officeTitle;
    identity.append(name);
    card.append(identity);
    appendProfileText(card, "Institution", fields.institution);
    appendProfileText(card, "Biography", fields.biography);
    appendProfileText(card, "Public commitments", fields.publicCommitments);
    content.replaceChildren(card);
  } catch {
    // Leave the crawler-visible no-profile message intact if the public endpoint is unavailable.
  }
}

refreshPublishedOfficeDuties();
refreshPublishedOfficeProfile();
