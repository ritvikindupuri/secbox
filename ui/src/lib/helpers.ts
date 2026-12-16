export function normalizeRepoInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const urlMatch = trimmed.match(/(?:https?:\/\/)?github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)/i);
  const candidate = urlMatch ? urlMatch[1] : trimmed;
  return candidate.replace(/\.git$/i, "").replace(/[\/.,;:)]+$/, "");
}

export function encodeBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function decodeBase64Utf8(b64: string): string {
  const clean = b64.replace(/\s+/g, "");
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function parseTargetReposVar(raw: string): string[] {
  return raw
    .split(/[\s,]+/)
    .map((item) => item.trim())
    .filter((item) => item.includes("/"));
}

export function extractCronFromWorkflowYaml(yamlText: string): string | null {
  const match = yamlText.match(/^\s*-\s*cron:\s*["']([^"']+)["']/m);
  return match ? match[1].trim() : null;
}

export function updateCronInWorkflowYaml(yamlText: string, nextCron: string): string {
  const cleaned = nextCron.trim();
  const parts = cleaned.split(/\s+/);
  if (parts.length !== 5) {
    throw new Error("Cron expression must have exactly 5 fields (minute hour day month weekday).");
  }
  const regex = /^(\s*-\s*cron:\s*)["'][^"']+["']/m;
  if (!regex.test(yamlText)) {
    throw new Error("Could not find a `- cron: \"...\"` line in workflow YAML.");
  }
  return yamlText.replace(regex, `$1"${cleaned}"`);
}

export function formatDuration(startedAt?: string | null, updatedAt?: string | null): string {
  if (!startedAt || !updatedAt) return "—";
  const ms = new Date(updatedAt).getTime() - new Date(startedAt).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "—";
  const sec = Math.floor(ms / 1000);
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return mins > 0 ? `${mins}m ${rem}s` : `${rem}s`;
}
