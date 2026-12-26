export const TEAM_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function slugifyTeam(value = "") {
  return String(value)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
}

export function isSafeTeamSlug(value = "") {
  return typeof value === "string" && value.length <= 80 && TEAM_SLUG_RE.test(value);
}

export function topLevelTeams(teams = []) {
  return teams.filter((team) => !team.parent_team_id);
}

export function findTeamByRoute(teams = [], { teamSlug = "", parentSlug = "" } = {}) {
  if (!isSafeTeamSlug(teamSlug)) return null;
  const team = teams.find((candidate) => candidate.slug === teamSlug);
  if (!team) return null;
  if (!parentSlug) return team.parent_team_id ? null : team;
  if (!isSafeTeamSlug(parentSlug)) return null;
  const parent = teams.find((candidate) => candidate.slug === parentSlug && !candidate.parent_team_id);
  return parent && team.parent_team_id === parent.id ? team : null;
}

export function teamRoutePath(team, teams = []) {
  if (!team || !isSafeTeamSlug(team.slug)) return "/my-teams";
  if (!team.parent_team_id) return `/teams/${encodeURIComponent(team.slug)}`;
  const parent = teams.find((candidate) => candidate.id === team.parent_team_id);
  if (!parent || !isSafeTeamSlug(parent.slug)) return "/my-teams";
  return `/teams/${encodeURIComponent(parent.slug)}/${encodeURIComponent(team.slug)}`;
}

export function teamParentOptions(teams = [], editingId = "") {
  return teams.filter((team) =>
    team.id !== editingId &&
    !team.parent_team_id &&
    typeof team.slug === "string" &&
    team.slug.startsWith("core-")
  );
}

export function validateTeamDraft(draft, teams = [], editingId = "") {
  const name = String(draft?.name || "").trim();
  const slug = String(draft?.slug || "").trim();
  const title = String(draft?.title || "").trim();
  const description = String(draft?.description || "").trim();
  const parentId = String(draft?.parent_team_id || "");
  if (!name || name.length > 120) return "Name is required and must be 120 characters or fewer.";
  if (!isSafeTeamSlug(slug)) return "Use a lowercase URL slug with letters, numbers and single hyphens only.";
  if (title.length > 160) return "Title must be 160 characters or fewer.";
  if (description.length > 2000) return "Description must be 2,000 characters or fewer.";
  if (teams.some((team) => team.slug === slug && team.id !== editingId)) return "That slug is already in use.";
  if (parentId) {
    const parent = teamParentOptions(teams, editingId).find((team) => team.id === parentId);
    if (!parent) return "Chapters can only be placed directly under a top-level Core Team.";
  }
  return "";
}

export function verifiedBadgeColor(role = "") {
  return /^founder$/i.test(String(role).trim()) ? "#d92d20" : "#1877f2";
}
