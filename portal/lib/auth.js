import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SignJWT, jwtVerify } from "jose";

const COOKIE = "o2c_session";
const secret = () => new TextEncoder().encode(process.env.SESSION_SECRET || "dev-only-secret-change-me");

export const ROLE_CAN = {
  admin: ["customers", "quotes", "operations", "billing"],
  sales: ["customers", "quotes"],
  accounts: ["operations", "billing"],
  viewer: [],
};

export function can(user, area) {
  return !!user && (ROLE_CAN[user.role] || []).includes(area);
}

export async function createSession(user) {
  const token = await new SignJWT({ email: user.email, name: user.full_name, role: user.role })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("8h")
    .sign(secret());
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 8 * 3600,
  });
}

export async function destroySession() {
  (await cookies()).delete(COOKIE);
}

export async function getUser() {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    return { email: payload.email, name: payload.name, role: payload.role };
  } catch {
    return null;
  }
}

export async function requireUser() {
  const user = await getUser();
  if (!user) redirect("/login");
  return user;
}

/** For server actions: user must be logged in and allowed in this area. */
export async function requireArea(area) {
  const user = await requireUser();
  if (!can(user, area)) throw new Error(`Your role (${user.role}) can't do this. Try another demo login.`);
  return user;
}
