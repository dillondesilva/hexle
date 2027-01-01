import type {
  AgentSetting,
  AgentStatus,
  CodeFile,
  DiagramSummary,
  JotConfigResponse,
  JotDocument,
  JotSummary,
  JotVisibility,
  JotVisibilityState,
  OpenSpecFile,
  PlansResponse,
  PlanSummary,
  SaveDiagramPayload,
  SaveJotPayload,
  SnapshotCommit,
  SnapshotResult,
  SnapshotStatus,
  ValidationResult,
  WorkspaceEvent,
} from "@shared/types";
import type { SnipRun, StartSnipPayload } from "@shared/snips";
import type { CommentChatReply, CommentChatRequest } from "@shared/commentChat";

/** Save refused because the jot on disk is newer than the copy this tab loaded. */
export class JotSaveConflictError extends Error {
  readonly jot: JotDocument | undefined;
  constructor(message: string, jot?: JotDocument) {
    super(message);
    this.name = "JotSaveConflictError";
    this.jot = jot;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const jotApi = {
  getConfig(): Promise<JotConfigResponse> {
    return requestJson<JotConfigResponse>("/api/config");
  },

  updateConfig(
    patch: {
      planner?: "openspec" | "none";
      agent?: AgentSetting;
      opencodeModel?: string;
      cursorModel?: string;
      vimMode?: boolean;
      onboardingComplete?: boolean;
    },
    scope: "project" | "system" | "both" = "project"
  ): Promise<JotConfigResponse> {
    return requestJson<JotConfigResponse>("/api/config", {
      method: "PATCH",
      body: JSON.stringify({ ...patch, scope }),
    });
  },

  getSnapshotStatus(): Promise<SnapshotStatus> {
    return requestJson<SnapshotStatus>("/api/snapshot");
  },

  takeSnapshot(options: { push?: boolean; message?: string } = {}): Promise<SnapshotResult> {
    return requestJson<SnapshotResult>("/api/snapshot", { method: "POST", body: JSON.stringify(options) });
  },

  initGit(): Promise<SnapshotStatus> {
    return requestJson<SnapshotStatus>("/api/snapshot/init", { method: "POST", body: "{}" });
  },

  jotVisibility(slug: string): Promise<JotVisibilityState> {
    return requestJson<JotVisibilityState>(`/api/jots/${encodeURIComponent(slug)}/visibility`);
  },

  setJotVisibility(slug: string, visibility: JotVisibility): Promise<JotVisibilityState> {
    return requestJson<JotVisibilityState>(`/api/jots/${encodeURIComponent(slug)}/visibility`, {
      method: "POST",
      body: JSON.stringify({ visibility }),
    });
  },

  jotHistory(slug: string): Promise<SnapshotCommit[]> {
    return requestJson<SnapshotCommit[]>(`/api/jots/${encodeURIComponent(slug)}/history`);
  },

  jotVersion(slug: string, hash: string): Promise<{ content: string }> {
    return requestJson<{ content: string }>(`/api/jots/${encodeURIComponent(slug)}/history/${hash}`);
  },

  restoreJot(slug: string, hash: string): Promise<{ ok: boolean }> {
    return requestJson<{ ok: boolean }>(`/api/jots/${encodeURIComponent(slug)}/restore`, {
      method: "POST",
      body: JSON.stringify({ hash }),
    });
  },

  getAgents(): Promise<AgentStatus> {
    return requestJson<AgentStatus>("/api/agents");
  },

  /** Asks the default agent about a highlighted passage. */
  commentChat(payload: CommentChatRequest, signal?: AbortSignal): Promise<CommentChatReply> {
    return requestJson<CommentChatReply>("/api/ai/comment", {
      method: "POST",
      body: JSON.stringify(payload),
      signal,
    });
  },

  async startSnip(payload: StartSnipPayload): Promise<SnipRun> {
    const res = await requestJson<{ run: SnipRun }>("/api/snips", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return res.run;
  },

  async getSnip(id: string): Promise<SnipRun> {
    const res = await requestJson<{ run: SnipRun }>(`/api/snips/${encodeURIComponent(id)}`);
    return res.run;
  },

  async cancelSnip(id: string): Promise<SnipRun> {
    const res = await requestJson<{ run: SnipRun }>(`/api/snips/${encodeURIComponent(id)}/cancel`, {
      method: "POST",
      body: "{}",
    });
    return res.run;
  },

  reinstallSkill(): Promise<{ ok: boolean; skillPath: string }> {
    return requestJson<{ ok: boolean; skillPath: string }>("/api/skill/reinstall", {
      method: "POST",
    });
  },

  async listJots(): Promise<JotSummary[]> {
    const res = await requestJson<{ jots: JotSummary[] }>("/api/jots");
    return res.jots;
  },

  async getJot(slug: string): Promise<JotDocument> {
    const res = await requestJson<{ jot: JotDocument }>(`/api/jots/${encodeURIComponent(slug)}`);
    return res.jot;
  },

  async saveJot(payload: SaveJotPayload): Promise<JotDocument> {
    const res = await fetch("/api/jots", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string; jot?: JotDocument };
    if (res.status === 409) {
      throw new JotSaveConflictError(data.error || "This jot changed in another tab or on disk.", data.jot);
    }
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    if (!data.jot) throw new Error("Failed to save jot.");
    return data.jot;
  },

  /**
   * Best-effort save that can finish after the page starts unloading.
   * Returns false when the body is over the browser's 64 KB keepalive cap.
   */
  saveJotKeepalive(payload: SaveJotPayload): boolean {
    const body = JSON.stringify(payload);
    if (new TextEncoder().encode(body).length > 64 * 1024) return false;
    void fetch("/api/jots", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: true,
    });
    return true;
  },

  deleteJot(slug: string): Promise<{ ok: boolean }> {
    return requestJson<{ ok: boolean }>(`/api/jots/${encodeURIComponent(slug)}`, {
      method: "DELETE",
    });
  },

  async listDiagrams(): Promise<DiagramSummary[]> {
    const res = await requestJson<{ diagrams: DiagramSummary[] }>("/api/diagrams");
    return res.diagrams;
  },

  async getDiagram(name: string): Promise<{ name: string; sceneJson: string; hasSvg: boolean }> {
    const res = await requestJson<{ diagram: { name: string; sceneJson: string; hasSvg: boolean } }>(
      `/api/diagrams/${encodeURIComponent(name)}`
    );
    return res.diagram;
  },

  saveDiagram(payload: SaveDiagramPayload): Promise<{
    name: string;
    markdownEmbed: string;
    excalidrawPath: string;
    svgPath: string;
  }> {
    return requestJson("/api/diagrams", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  uploadImage(dataUrl: string, fileName?: string): Promise<{
    fileName: string;
    markdownEmbed: string;
  }> {
    return requestJson("/api/images", {
      method: "POST",
      body: JSON.stringify({ dataUrl, fileName }),
    });
  },

  getPlans(): Promise<PlansResponse> {
    return requestJson<PlansResponse>("/api/plans");
  },

  initPlanner(): Promise<PlansResponse & { output: string }> {
    return requestJson("/api/plans/init", { method: "POST" });
  },

  async createPlan(name: string, sourceJot?: string): Promise<PlanSummary> {
    const res = await requestJson<{ plan: PlanSummary }>("/api/plans", {
      method: "POST",
      body: JSON.stringify({ name, sourceJot }),
    });
    return res.plan;
  },

  /** Make (or find) the plan's worktree and branch; returns where to start the agent and what to run. */
  applyPlan(name: string): Promise<{ projectDir: string; root: string; branch: string; created: boolean; command: string }> {
    return requestJson(`/api/plans/${encodeURIComponent(name)}/apply`, { method: "POST" });
  },

    removePlanWorktree(name: string): Promise<{ removed: boolean }> {
    return requestJson(`/api/plans/${encodeURIComponent(name)}/worktree`, { method: "DELETE" });
  },

    validatePlan(name: string): Promise<ValidationResult> {
    return requestJson<ValidationResult>(`/api/plans/${encodeURIComponent(name)}/validate`, {
      method: "POST",
    });
  },

  listCodeFiles(): Promise<{ files: string[]; truncated: boolean }> {
    return requestJson<{ files: string[]; truncated: boolean }>("/api/code/files");
  },

  /** A project file for the read-only viewer; `cwd` resolves paths clicked in a terminal. */
  async readCodeFile(path: string, cwd?: string): Promise<CodeFile> {
    const params = new URLSearchParams({ path });
    if (cwd) params.set("cwd", cwd);
    const res = await requestJson<{ file: CodeFile }>(`/api/code/file?${params}`);
    return res.file;
  },

  /** Whether a path (as printed in a terminal) is a project file; null if not. */
  async resolveCodePath(path: string, cwd?: string): Promise<{ path: string; absPath: string } | null> {
    const params = new URLSearchParams({ path });
    if (cwd) params.set("cwd", cwd);
    const res = await fetch(`/api/code/resolve?${params}`);
    if (!res.ok) return null;
    const data = (await res.json()) as { path: string; absPath: string; isFile: boolean };
    return data.isFile ? data : null;
  },

  codeRawUrl(absPath: string): string {
    return `/api/code/raw?${new URLSearchParams({ path: absPath })}`;
  },

  async readOpenSpecFile(path: string): Promise<OpenSpecFile> {
    const res = await requestJson<{ file: OpenSpecFile }>(
      `/api/openspec/file?path=${encodeURIComponent(path)}`
    );
    return res.file;
  },

  async writeOpenSpecFile(path: string, content: string): Promise<OpenSpecFile> {
    const res = await requestJson<{ file: OpenSpecFile }>("/api/openspec/file", {
      method: "PUT",
      body: JSON.stringify({ path, content }),
    });
    return res.file;
  },

  /** Subscribe to file-watcher events (jots, diagrams, plans changing on disk). */
  subscribeWorkspaceEvents(onEvent: (events: WorkspaceEvent[]) => void): () => void {
    const source = new EventSource("/api/events");
    source.onmessage = (msg) => {
      try {
        onEvent(JSON.parse(String(msg.data)) as WorkspaceEvent[]);
      } catch {
        // ignore malformed events
      }
    };
    return () => source.close();
  },
};
