import { decodeBase64Utf8, encodeBase64Utf8 } from "./helpers.ts";
import { sealSecretForGitHub } from "./sealedBox.ts";

export interface GitHubRepo {
  id: number;
  full_name: string;
  private: boolean;
  default_branch: string;
  updated_at: string;
  html_url: string;
}

export interface WorkflowRun {
  id: number;
  name: string;
  display_title?: string;
  workflow_id: number;
  path: string;
  status: "queued" | "in_progress" | "completed" | "waiting" | string;
  conclusion: string | null;
  event: string;
  head_branch: string;
  head_sha: string;
  html_url: string;
  created_at: string;
  run_started_at?: string;
  updated_at: string;
  run_number: number;
}

export interface WorkflowJob {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  html_url: string;
  steps?: Array<{
    name: string;
    status: string;
    conclusion: string | null;
    number: number;
    started_at?: string | null;
    completed_at?: string | null;
  }>;
}

export interface WorkflowArtifact {
  id: number;
  name: string;
  size_in_bytes: number;
  archive_download_url: string;
  expired: boolean;
  created_at: string;
}

export interface RepoCommit {
  sha: string;
  html_url: string;
  commit: {
    message: string;
    author: { name: string; date: string };
  };
}

export interface RepoContentItem {
  name: string;
  path: string;
  sha: string;
  type: "file" | "dir";
  content?: string;
  html_url: string;
}

export interface GitHubIssue {
  id: number;
  number: number;
  title: string;
  body: string | null;
  state: string;
  html_url: string;
  created_at: string;
  labels: Array<{ name: string }>;
}

export interface CodeScanningAlert {
  number: number;
  state: string;
  rule: {
    id: string;
    severity?: string;
    description: string;
  };
  tool: { name: string };
  html_url: string;
  created_at: string;
}

export interface RepoSecretMeta {
  name: string;
  created_at: string;
  updated_at: string;
}

export class GitHubClient {
  private readonly token: string;

  constructor(token: string) {
    this.token = token.trim();
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers: Record<string, string> = {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(init.headers as Record<string, string> | undefined),
    };
    if (this.token) {
      headers.Authorization = `Bearer ${this.token}`;
    }

    const res = await fetch(`https://api.github.com${path}`, { ...init, headers });
    if (res.status === 204) {
      return undefined as T;
    }
    const text = await res.text();
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = text;
    }
    if (!res.ok) {
      const msg =
        typeof parsed === "object" && parsed !== null && "message" in parsed
          ? String((parsed as { message: unknown }).message)
          : res.statusText;
      throw new Error(`GitHub API ${res.status}: ${msg}`);
    }
    return parsed as T;
  }

  getViewer() {
    return this.request<{ login: string; avatar_url: string }>("/user");
  }

  listUserRepos() {
    return this.request<GitHubRepo[]>("/user/repos?sort=updated&per_page=50");
  }

  listCommits(owner: string, repo: string, branchOrSha?: string) {
    const qs = branchOrSha ? `?sha=${encodeURIComponent(branchOrSha)}&per_page=10` : "?per_page=10";
    return this.request<RepoCommit[]>(`/repos/${owner}/${repo}/commits${qs}`);
  }

  async listRuns(owner: string, repo: string, perPage = 20) {
    const data = await this.request<{ workflow_runs: WorkflowRun[] }>(
      `/repos/${owner}/${repo}/actions/runs?per_page=${perPage}`
    );
    return data.workflow_runs || [];
  }

  async listJobs(owner: string, repo: string, runId: number) {
    const data = await this.request<{ jobs: WorkflowJob[] }>(
      `/repos/${owner}/${repo}/actions/runs/${runId}/jobs`
    );
    return data.jobs || [];
  }

  async listArtifacts(owner: string, repo: string, runId: number) {
    const data = await this.request<{ artifacts: WorkflowArtifact[] }>(
      `/repos/${owner}/${repo}/actions/runs/${runId}/artifacts`
    );
    return data.artifacts || [];
  }

  deleteRun(owner: string, repo: string, runId: number) {
    return this.request<void>(`/repos/${owner}/${repo}/actions/runs/${runId}`, {
      method: "DELETE",
    });
  }

  async getSecretMeta(owner: string, repo: string, name: string): Promise<RepoSecretMeta | null> {
    try {
      return await this.request<RepoSecretMeta>(
        `/repos/${owner}/${repo}/actions/secrets/${encodeURIComponent(name)}`
      );
    } catch (err) {
      if (err instanceof Error && (err.message.includes("404") || err.message.includes("403"))) {
        return null;
      }
      throw err;
    }
  }

  async saveEncryptedSecret(owner: string, repo: string, name: string, plaintext: string): Promise<void> {
    const pk = await this.request<{ key_id: string; key: string }>(
      `/repos/${owner}/${repo}/actions/secrets/public-key`
    );
    const encrypted_value = sealSecretForGitHub(plaintext, pk.key);
    await this.request<void>(
      `/repos/${owner}/${repo}/actions/secrets/${encodeURIComponent(name)}`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ encrypted_value, key_id: pk.key_id }),
      }
    );
  }

  dispatchWorkflow(
    owner: string,
    repo: string,
    workflowFile: string,
    ref: string,
    inputs: Record<string, string>
  ) {
    return this.request<void>(
      `/repos/${owner}/${repo}/actions/workflows/${workflowFile}/dispatches`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ref, inputs }),
      }
    );
  }

  async getVariable(owner: string, repo: string, name: string): Promise<string | null> {
    try {
      const data = await this.request<{ value: string }>(
        `/repos/${owner}/${repo}/actions/variables/${encodeURIComponent(name)}`
      );
      return data.value ?? "";
    } catch (err) {
      if (err instanceof Error && err.message.includes("404")) {
        return null;
      }
      throw err;
    }
  }

  async saveVariable(owner: string, repo: string, name: string, value: string): Promise<void> {
    const existing = await this.getVariable(owner, repo, name);
    if (existing === null) {
      await this.request<void>(`/repos/${owner}/${repo}/actions/variables`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, value }),
      });
    } else {
      await this.request<void>(
        `/repos/${owner}/${repo}/actions/variables/${encodeURIComponent(name)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, value }),
        }
      );
    }
  }

  async getFile(owner: string, repo: string, path: string): Promise<{ text: string; sha: string }> {
    const data = await this.request<RepoContentItem>(
      `/repos/${owner}/${repo}/contents/${path}`
    );
    return {
      text: data.content ? decodeBase64Utf8(data.content) : "",
      sha: data.sha,
    };
  }

  listDirectory(owner: string, repo: string, path: string) {
    return this.request<RepoContentItem[]>(`/repos/${owner}/${repo}/contents/${path}`);
  }

  updateFile(
    owner: string,
    repo: string,
    path: string,
    content: string,
    message: string,
    sha?: string,
    branch?: string
  ) {
    return this.request<unknown>(`/repos/${owner}/${repo}/contents/${path}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message,
        content: encodeBase64Utf8(content),
        ...(sha ? { sha } : {}),
        ...(branch ? { branch } : {}),
      }),
    });
  }

  listTaskIssues(owner: string, repo: string) {
    return this.request<GitHubIssue[]>(
      `/repos/${owner}/${repo}/issues?state=open&labels=secbox-task&per_page=20`
    );
  }

  createTaskIssue(owner: string, repo: string, title: string, body: string) {
    return this.request<GitHubIssue>(`/repos/${owner}/${repo}/issues`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, body, labels: ["secbox-task"] }),
    });
  }

  async listCodeScanningAlerts(owner: string, repo: string): Promise<CodeScanningAlert[]> {
    try {
      return await this.request<CodeScanningAlert[]>(
        `/repos/${owner}/${repo}/code-scanning/alerts?per_page=30`
      );
    } catch {
      return [];
    }
  }

  async getRepoTree(owner: string, repo: string, ref = "HEAD"): Promise<string[]> {
    const data = await this.request<{ tree?: Array<{ path: string; type: string }> }>(
      `/repos/${owner}/${repo}/git/trees/${encodeURIComponent(ref)}?recursive=1`
    );
    return (data.tree || [])
      .filter((item) => item.type === "blob" && item.path)
      .slice(0, 400)
      .map((item) => item.path);
  }

  async getReadme(owner: string, repo: string): Promise<string> {
    try {
      const data = await this.request<RepoContentItem>(`/repos/${owner}/${repo}/readme`);
      return data.content ? decodeBase64Utf8(data.content).slice(0, 2600) : "";
    } catch {
      return "";
    }
  }
}

export async function craftPromptWithGemini(params: {
  apiKey: string;
  model: string;
  repo: string;
  focusLabel: string;
  stacks: string[];
  keyFiles: string[];
  fileExcerpts: Array<{ path: string; content: string }>;
  recentCommits: string[];
  readme: string;
  targetInstructions: string;
}): Promise<string> {
  const excerptBlock = params.fileExcerpts
    .map((f) => `### ${f.path}\n\`\`\`\n${f.content.slice(0, 1400)}\n\`\`\``)
    .join("\n\n");

  const promptText =
    `You are SecBox's security architect. Deeply read the repository files, commit activity, and Target Instructions below BEFORE writing a tailored security audit prompt (under 200 words) for SecBox's container runner.\n` +
    `Target Repo: ${params.repo}\n` +
    `Focus Lens: ${params.focusLabel}\n` +
    `Detected Stacks: ${params.stacks.join(", ") || "general"}\n` +
    `Key Files Found: ${params.keyFiles.slice(0, 12).join(", ") || "(root)"}\n` +
    `Target Instructions: ${params.targetInstructions || "None provided"}\n` +
    (params.recentCommits.length > 0 ? `\nRecent Commits:\n${params.recentCommits.slice(0, 6).join("\n")}\n` : "") +
    (params.readme ? `\nREADME excerpt:\n${params.readme.slice(0, 1000)}\n` : "") +
    (excerptBlock ? `\nCode & Config Excerpts Inspected:\n${excerptBlock}\n` : "") +
    `\nReturn ONLY the tailored security audit prompt referencing specific files, resources, functions, or risks you observed in those excerpts, plus the Target Instructions.`;

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(params.model)}:generateContent?key=${encodeURIComponent(params.apiKey.trim())}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contents: [{ parts: [{ text: promptText }] }] }),
    }
  );
  if (!res.ok) {
    throw new Error(`Gemini API ${res.status}`);
  }
  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const out = data.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("\n").trim();
  if (!out) throw new Error("Empty Gemini response");
  return out;
}
