import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "fs";
import { homedir } from "os";
import { join } from "path";

export interface SessionInfo {
  isLoggedIn: boolean;
  memberName?: string;
  memberId?: string;
  lastUpdated?: string;
}

export interface AuthData {
  cookies: Record<string, string>[];
  sessionToken?: string;
  csrfToken?: string;
  savedAt: string;
}

export function getConfigDir(): string {
  return join(homedir(), ".strider", "usaa");
}

export function hasSavedAuth(): boolean {
  const authFile = join(getConfigDir(), "auth.json");
  return existsSync(authFile);
}

export function saveAuthData(data: AuthData): void {
  const dir = getConfigDir();
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  writeFileSync(join(dir, "auth.json"), JSON.stringify(data, null, 2));
}

export function loadAuthData(): AuthData | null {
  const authFile = join(getConfigDir(), "auth.json");
  if (!existsSync(authFile)) return null;
  try {
    return JSON.parse(readFileSync(authFile, "utf-8")) as AuthData;
  } catch {
    return null;
  }
}

export function saveSessionInfo(info: SessionInfo): void {
  const dir = getConfigDir();
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  writeFileSync(join(dir, "session.json"), JSON.stringify(info, null, 2));
}

export function loadSessionInfo(): SessionInfo | null {
  const sessionFile = join(getConfigDir(), "session.json");
  if (!existsSync(sessionFile)) return null;
  try {
    return JSON.parse(readFileSync(sessionFile, "utf-8")) as SessionInfo;
  } catch {
    return null;
  }
}

export function clearAuthData(): void {
  const dir = getConfigDir();
  const authFile = join(dir, "auth.json");
  const sessionFile = join(dir, "session.json");
  if (existsSync(authFile)) rmSync(authFile);
  if (existsSync(sessionFile)) rmSync(sessionFile);
}
