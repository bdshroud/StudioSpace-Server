import { createHmac } from "node:crypto";
import { betterAuth } from "better-auth";
import { jwt } from "better-auth/plugins";
import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { MongoClient } from "mongodb";

const mongoUri = process.env.MONGODB_URI;
const configuredBaseUrl = process.env.BETTER_AUTH_URL?.trim().replace(
  /\/+$/,
  ""
);
const vercelHost =
  process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
const betterAuthBaseUrl =
  configuredBaseUrl ||
  (vercelHost
    ? `https://${vercelHost.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`
    : "http://localhost:5000");
const betterAuthJwtIssuer =
  process.env.BETTER_AUTH_JWT_ISSUER?.trim().replace(/\/+$/, "") ||
  "https://b-14-a-08-client.vercel.app";
const jwtSecret = process.env.JWT_SECRET;
const betterAuthSecret =
  process.env.BETTER_AUTH_SECRET ||
  (jwtSecret
    ? createHmac("sha256", jwtSecret)
        .update("better-auth")
        .digest("hex")
    : undefined);

if (!mongoUri) {
  throw new Error("MONGODB_URI environment variable is required");
}

if (!betterAuthSecret) {
  throw new Error(
    "Set JWT_SECRET or BETTER_AUTH_SECRET to configure authentication"
  );
}

const client = new MongoClient(mongoUri);

await client.connect();

const db = client.db("studio-space");
const googleClientId = process.env.BETTER_AUTH_GOOGLE_CLIENT_ID;
const googleClientSecret = process.env.BETTER_AUTH_GOOGLE_SECRET;

const socialProviders = {};
if (googleClientId && googleClientSecret) {
  socialProviders.google = {
    clientId: googleClientId,
    clientSecret: googleClientSecret,
  };
} else {
  console.warn(
    "Google sign-in is disabled; set BETTER_AUTH_GOOGLE_CLIENT_ID and BETTER_AUTH_GOOGLE_SECRET."
  );
}

const trustedOrigins = [
  "http://localhost:3000",
  "https://b-14-a-08-client.vercel.app",
 
];

export const auth = betterAuth({
  baseURL: betterAuthBaseUrl,
  trustedOrigins,
  secret: betterAuthSecret,
  database: mongodbAdapter(db),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 6,
  maxPasswordLength: 128,
  },
  socialProviders,
  plugins: [
    jwt({
      jwt: {
        issuer: betterAuthJwtIssuer,
        audience: betterAuthJwtIssuer,
      },
    }),
  ],
  advanced: {
    defaultCookieAttributes: {
      sameSite: "none",
      secure: true,
    },
  },
});