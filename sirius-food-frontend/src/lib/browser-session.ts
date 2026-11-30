type Role = "student" | "admin";
type Session = { token: string; email: string };

export function readSession(role: Role): Session | undefined {
  try {
    const session = JSON.parse(sessionStorage.getItem(`sirius-food:${role}`) ?? "null") as Session | null;
    if (!session) return;
    const payload = session.token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const { exp } = JSON.parse(atob(payload));
    if (typeof exp === "number" && exp * 1000 > Date.now()) return session;
    clearSession(role);
  } catch {
    return;
  }
}

export function saveSession(role: Role, token: string, email: string) {
  sessionStorage.setItem(`sirius-food:${role}`, JSON.stringify({ token, email }));
}

export function clearSession(role: Role) {
  sessionStorage.removeItem(`sirius-food:${role}`);
}
