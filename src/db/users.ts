import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { db } from './index.ts';
import { subscriptionPlans, userProfiles, users } from './schema.ts';

async function ensureUserDefaults(userId: number) {
  await db
    .insert(userProfiles)
    .values({
      userId,
      defaultCrawlLimit: 10,
      themePreference: 'dark',
      emailNotifications: true,
      weeklyDigest: false,
    })
    .onConflictDoNothing({ target: userProfiles.userId });

  const nextMonth = new Date();
  nextMonth.setMonth(nextMonth.getMonth() + 1);

  await db
    .insert(subscriptionPlans)
    .values({
      userId,
      planTier: 'pro',
      monthlyScanLimit: 100,
      maxPagesPerScan: 25,
      scansUsedThisMonth: 0,
      status: 'active',
      renewsAt: nextMonth,
    })
    .onConflictDoNothing({ target: subscriptionPlans.userId });
}

export async function findUserByEmail(email: string) {
  try {
    const normalized = email.trim().toLowerCase();
    const [user] = await db.select().from(users).where(eq(users.email, normalized));
    return user ?? null;
  } catch (error) {
    console.error('Database user lookup failed:', error);
    throw new Error('Failed to look up user account.', { cause: error });
  }
}

export async function findUserById(userId: number) {
  try {
    const [user] = await db.select().from(users).where(eq(users.id, userId));
    return user ?? null;
  } catch (error) {
    console.error('Database user lookup by ID failed:', error);
    throw new Error('Failed to load user account.', { cause: error });
  }
}

export async function createEmailUser(params: {
  email: string;
  passwordHash: string;
  displayName: string;
}) {
  try {
    const normalized = params.email.trim().toLowerCase();
    const uid = `local:${crypto.randomUUID()}`;

    const [created] = await db
      .insert(users)
      .values({
        uid,
        email: normalized,
        passwordHash: params.passwordHash,
        authProvider: 'email',
        displayName: params.displayName.trim(),
        emailVerified: false,
        updatedAt: new Date(),
      })
      .returning();

    await ensureUserDefaults(created.id);
    return created;
  } catch (error) {
    console.error('Database create user failed:', error);
    throw new Error('Failed to register user account.', { cause: error });
  }
}

export async function upsertGoogleUser(params: {
  googleSub: string;
  email: string;
  displayName?: string | null;
  photoUrl?: string | null;
  emailVerified?: boolean;
}) {
  try {
    const normalized = params.email.trim().toLowerCase();
    const existingByEmail = await findUserByEmail(normalized);

    if (existingByEmail) {
      const [updated] = await db
        .update(users)
        .set({
          displayName: existingByEmail.displayName || params.displayName || null,
          photoUrl: params.photoUrl ?? existingByEmail.photoUrl,
          emailVerified: existingByEmail.emailVerified || Boolean(params.emailVerified),
          updatedAt: new Date(),
        })
        .where(eq(users.id, existingByEmail.id))
        .returning();
      await ensureUserDefaults(updated.id);
      return updated;
    }

    const uid = `google:${params.googleSub}`;
    const [created] = await db
      .insert(users)
      .values({
        uid,
        email: normalized,
        authProvider: 'google',
        displayName: params.displayName ?? null,
        photoUrl: params.photoUrl ?? null,
        emailVerified: Boolean(params.emailVerified),
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: normalized,
          ...(params.displayName ? { displayName: params.displayName } : {}),
          ...(params.photoUrl ? { photoUrl: params.photoUrl } : {}),
          emailVerified: Boolean(params.emailVerified),
          updatedAt: new Date(),
        },
      })
      .returning();

    await ensureUserDefaults(created.id);
    return created;
  } catch (error) {
    console.error('Database Google user upsert failed:', error);
    throw new Error('Failed to synchronize Google account.', { cause: error });
  }
}

export async function getUserWithProfile(userId: number) {
  try {
    const [user] = await db.select().from(users).where(eq(users.id, userId));
    if (!user) return null;
    const [profile] = await db.select().from(userProfiles).where(eq(userProfiles.userId, userId));
    const [plan] = await db
      .select()
      .from(subscriptionPlans)
      .where(eq(subscriptionPlans.userId, userId));

    const safeUser = {
      id: user.id,
      uid: user.uid,
      email: user.email,
      authProvider: user.authProvider,
      displayName: user.displayName,
      photoUrl: user.photoUrl,
      emailVerified: user.emailVerified,
      role: user.role,
      createdAt: user.createdAt,
    };

    return { user: safeUser, profile: profile ?? null, plan: plan ?? null };
  } catch (error) {
    console.error('Failed to fetch user profile:', error);
    throw new Error('Failed to load user profile.', { cause: error });
  }
}
