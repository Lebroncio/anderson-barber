import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { createHash } from "node:crypto";
import { prisma } from "./prisma";

const appUrl =
  process.env.BETTER_AUTH_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : undefined);

const secret =
  process.env.BETTER_AUTH_SECRET ??
  createHash("sha256")
    .update(`better-auth:${process.env.DATABASE_URL ?? ""}`)
    .digest("hex");

const googleClientId = process.env.GOOGLE_CLIENT_ID;
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET;

export const isGoogleLoginEnabled = Boolean(
  googleClientId && googleClientSecret,
);

export const auth = betterAuth({
  baseURL: appUrl,
  secret,
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
  },
  socialProviders:
    googleClientId && googleClientSecret
      ? {
          google: {
            clientId: googleClientId,
            clientSecret: googleClientSecret,
          },
        }
      : {},
});
