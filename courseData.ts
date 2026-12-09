import { and, desc, eq, inArray } from "drizzle-orm";
import { courseEnrollments, courseLessons, courseModules, moduleAccess, orders, paymentEvents, userProgress } from "../drizzle/schema";
import { CURRICULUM, getSeedModule } from "./courseCatalog";
import { getDb } from "./db";

function parseObjectives(value: string): string[] {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function moduleView(module: typeof courseModules.$inferSelect, unlocked: boolean, progress = 0) {
  return {
    id: module.id,
    slug: module.slug,
    title: module.title,
    shortDescription: module.shortDescription,
    description: module.description,
    moduleOrder: module.moduleOrder,
    accessType: module.accessType,
    priceMinor: module.priceMinor,
    currency: module.currency.toUpperCase(),
    durationMinutes: module.durationMinutes,
    lessonCount: module.lessonCount,
    objectives: parseObjectives(module.objectives),
    unlocked: module.accessType === "free" || unlocked,
    progress,
  };
}

async function seedCatalogIfEmpty(db: NonNullable<Awaited<ReturnType<typeof getDb>>>) {
  const existing = await db.select({ id: courseModules.id }).from(courseModules).limit(1);
  if (existing.length > 0) return;

  await db.insert(courseModules).values(CURRICULUM.map(module => ({
    slug: module.slug,
    title: module.title,
    shortDescription: module.shortDescription,
    description: module.description,
    moduleOrder: module.moduleOrder,
    accessType: module.accessType,
    priceMinor: module.priceMinor,
    currency: module.currency,
    durationMinutes: module.durationMinutes,
    lessonCount: module.lessons.length,
    objectives: JSON.stringify(module.objectives),
    status: "published" as const,
  })));

  const inserted = await db.select({ id: courseModules.id, slug: courseModules.slug }).from(courseModules);
  const ids = new Map(inserted.map(row => [row.slug, row.id]));
  const lessons = CURRICULUM.flatMap(module => {
    const moduleId = ids.get(module.slug);
    if (!moduleId) return [];
    return module.lessons.map(lesson => ({ ...lesson, moduleId }));
  });
  if (lessons.length > 0) await db.insert(courseLessons).values(lessons);
}

function fallbackCatalog() {
  return CURRICULUM.map((module, index) => ({
    id: index + 1,
    slug: module.slug,
    title: module.title,
    shortDescription: module.shortDescription,
    description: module.description,
    moduleOrder: module.moduleOrder,
    accessType: module.accessType,
    priceMinor: module.priceMinor,
    currency: module.currency.toUpperCase(),
    durationMinutes: module.durationMinutes,
    lessonCount: module.lessons.length,
    objectives: module.objectives,
    unlocked: module.accessType === "free",
    progress: 0,
  }));
}

export async function getCatalog(userId?: number) {
  const db = await getDb();
  if (!db) return fallbackCatalog();

  await seedCatalogIfEmpty(db);
  const modules = await db.select().from(courseModules).where(eq(courseModules.status, "published")).orderBy(courseModules.moduleOrder);
  if (!userId) return modules.map(module => moduleView(module, false));

  const accesses = await db.select({ moduleId: moduleAccess.moduleId }).from(moduleAccess).where(and(eq(moduleAccess.userId, userId), eq(moduleAccess.status, "active")));
  const progressRows = await db.select({ moduleId: userProgress.moduleId, percent: userProgress.percent }).from(userProgress).where(eq(userProgress.userId, userId));
  const accessIds = new Set(accesses.map(row => row.moduleId));
  const progressMap = new Map(progressRows.map(row => [row.moduleId, row.percent]));
  return modules.map(module => moduleView(module, accessIds.has(module.id), progressMap.get(module.id) ?? 0));
}

export async function getModule(slug: string, userId?: number) {
  const db = await getDb();
  if (!db) {
    const seed = getSeedModule(slug);
    if (!seed) return null;
    const unlocked = seed.accessType === "free";
    const base = fallbackCatalog().find(module => module.slug === slug);
    if (!base) return null;
    return { ...base, lessons: unlocked ? seed.lessons : [], locked: !unlocked };
  }

  await seedCatalogIfEmpty(db);
  const rows = await db.select().from(courseModules).where(and(eq(courseModules.slug, slug), eq(courseModules.status, "published"))).limit(1);
  const module = rows[0];
  if (!module) return null;

  let unlocked = module.accessType === "free";
  if (!unlocked && userId) {
    const access = await db.select({ id: moduleAccess.id }).from(moduleAccess).where(and(eq(moduleAccess.userId, userId), eq(moduleAccess.moduleId, module.id), eq(moduleAccess.status, "active"))).limit(1);
    unlocked = access.length > 0;
  }
  const lessons = unlocked
    ? await db.select().from(courseLessons).where(eq(courseLessons.moduleId, module.id)).orderBy(courseLessons.lessonOrder)
    : [];
  const progress = userId ? await getProgressForModule(userId, module.id) : 0;
  return { ...moduleView(module, unlocked, progress), locked: !unlocked, lessons };
}

export async function getProgressForModule(userId: number, moduleId: number) {
  const db = await getDb();
  if (!db) return 0;
  const rows = await db.select({ percent: userProgress.percent }).from(userProgress).where(and(eq(userProgress.userId, userId), eq(userProgress.moduleId, moduleId))).limit(1);
  return rows[0]?.percent ?? 0;
}

export async function saveProgress(userId: number, slug: string, percent: number) {
  const db = await getDb();
  if (!db) return { percent: Math.max(0, Math.min(100, percent)) };
  const module = await db.select({ id: courseModules.id }).from(courseModules).where(eq(courseModules.slug, slug)).limit(1);
  if (!module[0]) return null;
  const safePercent = Math.max(0, Math.min(100, Math.round(percent)));
  await db.insert(userProgress).values({ userId, moduleId: module[0].id, percent: safePercent, completedAt: safePercent === 100 ? new Date() : null }).onConflictDoUpdate({ target: [userProgress.userId, userProgress.moduleId], set: { percent: safePercent, completedAt: safePercent === 100 ? new Date() : null } });
  return { percent: safePercent };
}

export async function ensureEnrollment(userId: number) {
  const db = await getDb();
  if (!db) return;
  await db.insert(courseEnrollments).values({ userId, courseSlug: "lat-core" }).onConflictDoUpdate({ target: [courseEnrollments.userId, courseEnrollments.courseSlug], set: { courseSlug: "lat-core" } });
}

export async function createPendingOrder(input: { userId: number; sessionId: string; currency: string; totalMinor: number; moduleSlugs: string[]; }) {
  const db = await getDb();
  if (!db) return;
  await db.insert(orders).values({ userId: input.userId, stripeCheckoutSessionId: input.sessionId, status: "pending", currency: input.currency, totalMinor: input.totalMinor, moduleSlugs: JSON.stringify(input.moduleSlugs) }).onConflictDoUpdate({ target: orders.stripeCheckoutSessionId, set: { status: "pending", totalMinor: input.totalMinor } });
}

export async function getOrderHistory(userId: number) {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.select().from(orders).where(eq(orders.userId, userId)).orderBy(desc(orders.createdAt));
  return rows.map(order => ({ ...order, moduleSlugs: JSON.parse(order.moduleSlugs) as string[] }));
}

export async function hasPaymentEvent(eventId: string) {
  const db = await getDb();
  if (!db) return false;
  const rows = await db.select({ id: paymentEvents.id }).from(paymentEvents).where(eq(paymentEvents.stripeEventId, eventId)).limit(1);
  return rows.length > 0;
}

export async function recordPaymentEvent(eventId: string, eventType: string) {
  const db = await getDb();
  if (!db) return;
  await db.insert(paymentEvents).values({ stripeEventId: eventId, eventType }).onConflictDoUpdate({ target: paymentEvents.stripeEventId, set: { eventType } });
}

export async function markOrderPaid(sessionId: string, paymentIntentId: string | null) {
  const db = await getDb();
  if (!db) return null;
  await db.update(orders).set({ status: "paid", stripePaymentIntentId: paymentIntentId }).where(eq(orders.stripeCheckoutSessionId, sessionId));
  const rows = await db.select({ userId: orders.userId, moduleSlugs: orders.moduleSlugs }).from(orders).where(eq(orders.stripeCheckoutSessionId, sessionId)).limit(1);
  return rows[0] ? { userId: rows[0].userId, moduleSlugs: JSON.parse(rows[0].moduleSlugs) as string[] } : null;
}

export async function markOrderStatus(sessionId: string, status: "canceled" | "failed") {
  const db = await getDb();
  if (!db) return;
  await db.update(orders).set({ status }).where(eq(orders.stripeCheckoutSessionId, sessionId));
}

export async function grantAccess(input: { userId: number; moduleSlugs: string[]; source: "purchase" | "bundle"; sessionId: string; paymentIntentId: string | null; }) {
  const db = await getDb();
  if (!db) return;
  const modules = await db.select({ id: courseModules.id, slug: courseModules.slug }).from(courseModules).where(inArray(courseModules.slug, input.moduleSlugs));
  for (const module of modules) {
    await db.insert(moduleAccess).values({ userId: input.userId, moduleId: module.id, source: input.source, status: "active", stripeCheckoutSessionId: input.sessionId, stripePaymentIntentId: input.paymentIntentId }).onDuplicateKeyUpdate({ set: { status: "active", source: input.source, stripeCheckoutSessionId: input.sessionId, stripePaymentIntentId: input.paymentIntentId } });
  }
}
