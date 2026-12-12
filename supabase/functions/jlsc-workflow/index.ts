import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.8";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const ADMIN = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
const ALLOWED_ORIGINS = new Set(["https://juriscraft.vercel.app", "http://localhost:3000", "http://localhost:4173"]);

type Json = Record<string, unknown>;

function headers(origin: string | null): HeadersInit {
  const allowed = origin && ALLOWED_ORIGINS.has(origin) ? origin : "https://juriscraft.vercel.app";
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Headers": "authorization, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    Vary: "Origin",
  };
}

function response(body: Json, status: number, origin: string | null): Response {
  return new Response(JSON.stringify(body), { status, headers: headers(origin) });
}

function text(body: Json, key: string): string {
  const value = body[key];
  return typeof value === "string" ? value.trim() : "";
}

async function authenticatedUser(req: Request) {
  const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const client = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) return null;
  return data.user;
}

async function audit(actorId: string, eventType: string, entityType: string, entityId: string | null, unitId: string | null, payload: Json = {}) {
  await ADMIN.from("jlsc_audit_events").insert({ actor_id: actorId, event_type: eventType, entity_type: entityType, entity_id: entityId, unit_id: unitId, payload });
}

async function submitMembership(userId: string, body: Json) {
  const targetUnitId = text(body, "target_unit_id");
  const fullName = text(body, "full_name");
  const email = text(body, "email");
  if (!targetUnitId || fullName.length < 2 || !email.includes("@")) throw new Error("target_unit_id, full_name and a valid email are required");
  const row = {
    applicant_id: userId,
    target_unit_id: targetUnitId,
    full_name: fullName,
    email,
    law_programme: text(body, "law_programme") || null,
    province: text(body, "province") || null,
    institution_name: text(body, "institution_name") || null,
    membership_category: text(body, "membership_category") || "registered_student",
    status: "submitted",
    submitted_at: new Date().toISOString(),
  };
  const { data, error } = await ADMIN.from("jlsc_membership_applications").insert(row).select("id,target_unit_id,status,submitted_at").single();
  if (error) throw new Error(error.message);
  await ADMIN.from("jlsc_approval_actions").insert({ application_type: "membership", application_id: data.id, target_unit_id: targetUnitId, actor_id: userId, from_status: "draft", to_status: "submitted", note: "Authenticated submission" });
  await audit(userId, "membership_submitted", "membership_application", data.id, targetUnitId);
  return data;
}

async function submitUnit(userId: string, body: Json) {
  const parentUnitId = text(body, "parent_unit_id");
  const proposedName = text(body, "proposed_name");
  const proposedLevel = text(body, "proposed_level");
  if (!parentUnitId || proposedName.length < 2 || !["province", "division", "district", "tehsil", "sub_tehsil", "institution", "society"].includes(proposedLevel)) throw new Error("parent_unit_id, proposed_name and a valid proposed_level are required");
  const row = {
    applicant_id: userId,
    parent_unit_id: parentUnitId,
    proposed_name: proposedName,
    proposed_level: proposedLevel,
    province: text(body, "province") || null,
    description: text(body, "description") || null,
    status: "submitted",
    submitted_at: new Date().toISOString(),
  };
  const { data, error } = await ADMIN.from("jlsc_unit_applications").insert(row).select("id,parent_unit_id,status,submitted_at").single();
  if (error) throw new Error(error.message);
  await ADMIN.from("jlsc_approval_actions").insert({ application_type: "unit", application_id: data.id, target_unit_id: parentUnitId, actor_id: userId, from_status: "draft", to_status: "submitted", note: "Authenticated unit submission" });
  await audit(userId, "unit_submitted", "unit_application", data.id, parentUnitId);
  return data;
}

async function review(userId: string, body: Json) {
  const applicationType = text(body, "application_type");
  const applicationId = text(body, "application_id");
  const decision = text(body, "decision");
  if (!["membership", "unit"].includes(applicationType) || !applicationId || !["identity_review", "unit_review", "approve", "reject", "changes_requested"].includes(decision)) throw new Error("Invalid review request");
  const table = applicationType === "membership" ? "jlsc_membership_applications" : "jlsc_unit_applications";
  const { data: application, error: readError } = await ADMIN.from(table).select("id,status,target_unit_id,parent_unit_id").eq("id", applicationId).single();
  if (readError || !application) throw new Error("Application not found");
  const targetUnitId = applicationType === "membership" ? application.target_unit_id : application.parent_unit_id;
  if (!targetUnitId) throw new Error("Application has no review scope");
  const { data: canReview, error: scopeError } = await ADMIN.rpc("jlsc_can_review", { p_user_id: userId, p_unit_id: targetUnitId });
  if (scopeError || canReview !== true) throw new Error("Reviewer is outside the assigned JLSC scope");
  const nextStatus = decision === "approve" ? "approved" : decision === "reject" ? "rejected" : decision;
  const update = { status: nextStatus, decided_by: ["approved", "rejected"].includes(nextStatus) ? userId : null, decided_at: ["approved", "rejected"].includes(nextStatus) ? new Date().toISOString() : null, decision_note: text(body, "note") || null };
  const { data, error } = await ADMIN.from(table).update(update).eq("id", applicationId).select("id,status").single();
  if (error) throw new Error(error.message);
  await ADMIN.from("jlsc_approval_actions").insert({ application_type: applicationType, application_id: applicationId, target_unit_id: targetUnitId, actor_id: userId, from_status: application.status, to_status: nextStatus, note: text(body, "note") || null });
  await audit(userId, `application_${nextStatus}`, `${applicationType}_application`, applicationId, targetUnitId, { from_status: application.status });
  return data;
}

async function listMyApplications(userId: string) {
  const [memberships, units] = await Promise.all([
    ADMIN.from("jlsc_membership_applications").select("id,target_unit_id,full_name,status,submitted_at,decided_at,decision_note").eq("applicant_id", userId).order("created_at", { ascending: false }).limit(100),
    ADMIN.from("jlsc_unit_applications").select("id,parent_unit_id,proposed_name,proposed_level,status,submitted_at,decided_at,decision_note").eq("applicant_id", userId).order("created_at", { ascending: false }).limit(100),
  ]);
  if (memberships.error) throw new Error(memberships.error.message);
  if (units.error) throw new Error(units.error.message);
  return { memberships: memberships.data, units: units.data };
}

async function listReviewQueue(userId: string) {
  const { data: assignments, error: assignmentError } = await ADMIN.from("jlsc_role_assignments").select("unit_id").eq("user_id", userId).eq("status", "active").limit(100);
  if (assignmentError) throw new Error(assignmentError.message);
  const { data: allUnits, error: unitError } = await ADMIN.from("jlsc_directory_units").select("id,parent_id").limit(5000);
  if (unitError) throw new Error(unitError.message);
  const allowed = new Set((assignments ?? []).map((item) => item.unit_id));
  let changed = true;
  while (changed) {
    changed = false;
    for (const unit of allUnits ?? []) {
      if (unit.parent_id && allowed.has(unit.parent_id) && !allowed.has(unit.id)) { allowed.add(unit.id); changed = true; }
    }
  }
  const scopeIds = [...allowed];
  if (!scopeIds.length) return { memberships: [], units: [] };
  const [memberships, units] = await Promise.all([
    ADMIN.from("jlsc_membership_applications").select("id,target_unit_id,full_name,email,law_programme,institution_name,status,submitted_at").in("target_unit_id", scopeIds).in("status", ["submitted", "identity_review", "unit_review", "changes_requested"]).order("created_at", { ascending: true }).limit(100),
    ADMIN.from("jlsc_unit_applications").select("id,parent_unit_id,proposed_name,proposed_level,province,description,status,submitted_at").in("parent_unit_id", scopeIds).in("status", ["submitted", "identity_review", "unit_review", "changes_requested"]).order("created_at", { ascending: true }).limit(100),
  ]);
  if (memberships.error) throw new Error(memberships.error.message);
  if (units.error) throw new Error(units.error.message);
  return { memberships: memberships.data, units: units.data };
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: headers(origin) });
  if (req.method !== "POST") return response({ error: "Only POST is supported" }, 405, origin);
  const user = await authenticatedUser(req);
  if (!user) return response({ error: "Authentication required" }, 401, origin);
  try {
    const body = await req.json() as Json;
    const action = text(body, "action");
    const result = action === "submit_membership"
      ? await submitMembership(user.id, body)
      : action === "submit_unit"
      ? await submitUnit(user.id, body)
      : action === "review_application"
      ? await review(user.id, body)
      : action === "list_my_applications"
      ? await listMyApplications(user.id)
      : action === "list_review_queue"
      ? await listReviewQueue(user.id)
      : null;
    if (!result) return response({ error: "Unsupported action" }, 400, origin);
    return response({ ok: true, data: result }, 200, origin);
  } catch (error) {
    console.error("JLSC workflow error", error);
    return response({ error: error instanceof Error ? error.message : "Workflow failed" }, 400, origin);
  }
});
