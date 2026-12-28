import crypto from "crypto";
import { cookies, headers } from "next/headers";
import { PrismaClient } from "@prisma/client";
import { prisma } from "@/server/db/prisma";
import { DEFAULT_ALLOCATION_TARGETS, DEFAULT_FX_RATES_MICROS } from "@/lib/taxonomy";
import { formatLocalDate } from "@/lib/dates";

const SESSION_COOKIE_NAME = "nwd_session";
const SESSION_TTL_DAYS = 30;
export const API_TOKEN_PREFIX = "nwd_";

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, originalHex] = parts;
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  const originalBuf = Buffer.from(originalHex, "hex");
  if (derivedBuf.length !== originalBuf.length) return false;
  return crypto.timingSafeEqual(derivedBuf, originalBuf);
}

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export async function createApiToken(userId: string, name: string) {
  const rawSecret = `${API_TOKEN_PREFIX}${crypto.randomBytes(24).toString("hex")}`;
  const tokenHash = hashToken(rawSecret);
  const tokenPrefix = rawSecret.slice(0, 12);

  const record = await prisma.apiToken.create({
    data: {
      userId,
      name: name.trim() || "MCP Client Token",
      tokenHash,
      tokenPrefix,
    },
  });

  return {
    id: record.id,
    name: record.name,
    tokenPrefix: record.tokenPrefix,
    createdAt: record.createdAt.toISOString(),
    token: rawSecret,
  };
}

export async function authenticateBearerToken(
  rawToken: string,
  db: PrismaClient = prisma
) {
  if (!rawToken.startsWith(API_TOKEN_PREFIX)) return null;
  const tokenHash = hashToken(rawToken);
  const record = await db.apiToken.findUnique({
    where: { tokenHash },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          name: true,
          baseCurrency: true,
          locale: true,
          monthlyExpenseBaselinePaise: true,
          createdAt: true,
        },
      },
    },
  });
  if (!record || record.revokedAt) return null;

  db.apiToken
    .update({ where: { id: record.id }, data: { lastUsedAt: new Date() } })
    .catch(() => {});

  return record.user;
}

/**
 * Seeds default Indian asset allocation targets (sum = 10000 bps)
 * and standard FX rates for a newly registered user.
 */
export async function bootstrapNewUser(db: PrismaClient, userId: string) {
  const today = formatLocalDate();

  await db.allocationTarget.createMany({
    data: DEFAULT_ALLOCATION_TARGETS.map((t) => ({
      userId,
      assetClass: t.assetClass,
      targetBps: t.targetBps,
    })),
  });

  const fxEntries = Object.entries(DEFAULT_FX_RATES_MICROS).filter(([c]) => c !== "INR");
  await db.fxRate.createMany({
    data: fxEntries.map(([fromCurrency, rateMicros]) => ({
      userId,
      fromCurrency,
      toCurrency: "INR",
      rateMicros,
      asOfDate: today,
    })),
  });
}

export async function createSession(userId: string): Promise<string> {
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);

  await prisma.session.create({
    data: { id: tokenHash, userId, expiresAt },
  });

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });

  return rawToken;
}

export async function destroySession() {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (rawToken) {
    const tokenHash = hashToken(rawToken);
    await prisma.session.deleteMany({ where: { id: tokenHash } });
  }
  cookieStore.delete(SESSION_COOKIE_NAME);
}

export async function getSessionUser() {
  try {
    const headerStore = await headers();
    const authHeader = headerStore.get("authorization");
    if (authHeader?.startsWith("Bearer ")) {
      const token = authHeader.slice(7).trim();
      const tokenUser = await authenticateBearerToken(token);
      if (tokenUser) return tokenUser;
    }
  } catch {
    // headers() unavailable outside request context
  }

  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!rawToken) return null;

  const tokenHash = hashToken(rawToken);
  const session = await prisma.session.findUnique({
    where: { id: tokenHash },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          name: true,
          baseCurrency: true,
          locale: true,
          monthlyExpenseBaselinePaise: true,
          createdAt: true,
        },
      },
    },
  });

  if (!session || session.expiresAt < new Date()) {
    if (session) {
      await prisma.session.deleteMany({ where: { id: tokenHash } });
    }
    return null;
  }

  return session.user;
}

export async function requireUser() {
  const user = await getSessionUser();
  if (!user) {
    throw new Error("UNAUTHORIZED");
  }
  return user;
}
