import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { PanelRightClose, PanelRightOpen, Plus, RotateCcw, Sparkles, SquareTerminal, X } from "lucide-react";
import { AGENT_NAMES, type AgentKind } from "@shared/types";
import { TerminalPane, type ConnectionState, type TerminalPaneHandle } from "@/components/TerminalPane";
import { cn } from "@/lib/utils";

export interface TerminalTabsHandle {
  /** Run an agent slash command (`/hexle-attach …`) in the active terminal, opening one if there's none. */
  runAgentCommand: (command: string) => void;
  /** Open a new terminal tab, optionally starting the agent in it. */
  newTab: (startAgent?: boolean) => void;
  /**
   * Start the agent on a command in a tab for this folder (a plan's worktree),
   * switching to that tab instead if one is already open there.
   */
  runInFolder: (cwd: string, label: string, command: string) => void;
  /** Start `/hexle-snip` in a tab labelled Snip, opening one if needed. */
  runSnipCommand: (command: string) => void;
  /** Stop the agent in the Snip tab, if that tab is open. */
  pauseSnip: () => void;
  /** Focus the active terminal, opening one if there's none. */
  focus: () => void;
  /** Switch to the previous (-1) or next (1) tab, wrapping around. */
  cycle: (direction: 1 | -1) => void;
  /** Switch to the tab at this position (0-based), if there is one. */
  select: (index: number) => void;
}

interface TerminalTabsProps {
  projectRoot?: string;
  agent?: AgentKind;
  /** Whether the terminals are on screen, so the active one can take focus. */
  visible: boolean;
  /** Shown as a slim rail of tabs: the shells and agents keep running. */
  minimised?: boolean;
  onMinimise?: () => void;
  /** Bring the terminals back from the rail. */
  onRestore?: () => void;
}

interface TabState {
  id: number;
  /** Shown until the shell reports what's running in it. */
  number: number;
  title: string;
  status: ConnectionState;
  /** Folder the shell runs in, when it isn't the project (a plan's worktree). */
  cwd?: string;
  /** Fixed name for the tab (the plan it's building). */
  label?: string;
}

/** Process names that mean the tab is just sitting at a shell prompt. */
const SHELLS = new Set(["bash", "zsh", "sh", "fish", "dash", "powershell.exe", "pwsh.exe", "cmd.exe", "login"]);

function tabLabel(tab: TabState): string {
  if (tab.label) return tab.label;
  if (!tab.title || SHELLS.has(tab.title)) return `Terminal ${tab.number}`;
  return tab.title;
}

/** Status dot colour: green at a prompt, purple while a program (an agent) runs. */
function statusDot(tab: TabState): string {
  if (tab.status === "connected") return SHELLS.has(tab.title) || !tab.title ? "bg-emerald-500" : "bg-hexle-400";
  if (tab.status === "connecting") return "animate-pulse bg-night-500";
  return "bg-red-400";
}

/**
 * Terminal tabs for the right sidebar. Each tab is its own shell, so several agent
 * sessions can run side by side. Hidden tabs keep running; closing a tab ends its shell.
 */
export const TerminalTabs = forwardRef<TerminalTabsHandle, TerminalTabsProps>(function TerminalTabs(
  { projectRoot, agent = "claude", visible, minimised = false, onMinimise, onRestore },
  ref
) {
  const nextId = useRef(1);
  const makeTab = (): TabState => {
    const id = nextId.current++;
    return { id, number: id, title: "", status: "connecting" };
  };
  const [tabs, setTabs] = useState<TabState[]>(() => [makeTab()]);
  const [activeId, setActiveId] = useState<number>(1);
  const panes = useRef(new Map<number, TerminalPaneHandle>());
  /** Work for a tab whose pane hasn't mounted yet. */
  const pending = useRef(new Map<number, (pane: TerminalPaneHandle) => void>());

  const withPane = useCallback((id: number, run: (pane: TerminalPaneHandle) => void) => {
    const pane = panes.current.get(id);
    if (pane) run(pane);
    else pending.current.set(id, run);
  }, []);

  const addTab = useCallback(
    (then?: (pane: TerminalPaneHandle) => void, extra?: Pick<TabState, "cwd" | "label">) => {
      const tab = { ...makeTab(), ...extra };
      setTabs((prev) => [...prev, tab]);
      setActiveId(tab.id);
      if (then) pending.current.set(tab.id, then);
      return tab.id;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const closeTab = useCallback((id: number) => {
    setTabs((prev) => {
      const index = prev.findIndex((t) => t.id === id);
      const next = prev.filter((t) => t.id !== id);
      setActiveId((current) => {
        if (current !== id) return current;
        const neighbour = next[Math.min(index, next.length - 1)];
        return neighbour ? neighbour.id : current;
      });
      return next;
    });
    panes.current.delete(id);
    pending.current.delete(id);
  }, []);

  const patchTab = useCallback((id: number, patch: Partial<TabState>) => {
    setTabs((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  }, []);

  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const activeRef = useRef(activeId);
  activeRef.current = activeId;

  useImperativeHandle(
    ref,
    () => ({
      runAgentCommand(command: string) {
        const current = tabsRef.current.find((t) => t.id === activeRef.current);
        if (current) withPane(current.id, (pane) => pane.sendClaudeCommand(command));
        else addTab((pane) => pane.sendClaudeCommand(command));
      },
      newTab(startAgent = false) {
        addTab(startAgent ? (pane) => pane.startAgent() : undefined);
      },
      runInFolder(cwd: string, label: string, command: string) {
        const existing = tabsRef.current.find((t) => t.cwd === cwd);
        if (existing) {
          setActiveId(existing.id);
          withPane(existing.id, (pane) => pane.focus());
          return;
        }
        addTab((pane) => pane.sendClaudeCommand(command), { cwd, label });
      },
      runSnipCommand(command: string) {
        const existing = tabsRef.current.find((t) => t.label === "Snip");
        if (existing) {
          setActiveId(existing.id);
          withPane(existing.id, (pane) => pane.sendClaudeCommand(command));
          return;
        }
        addTab((pane) => pane.sendClaudeCommand(command), { label: "Snip" });
      },
      pauseSnip() {
        const existing = tabsRef.current.find((t) => t.label === "Snip");
        if (!existing) return;
        // Restart so a stuck agent cannot keep writing a result after Pause
        withPane(existing.id, (pane) => pane.restart());
      },
      focus() {
        const current = tabsRef.current.find((t) => t.id === activeRef.current);
        if (current) withPane(current.id, (pane) => pane.focus());
        else addTab((pane) => pane.focus());
      },
      cycle(direction) {
        const list = tabsRef.current;
        if (list.length === 0) return;
        const index = list.findIndex((t) => t.id === activeRef.current);
        const next = list[(index + direction + list.length) % list.length];
        setActiveId(next.id);
      },
      select(index) {
        const tab = tabsRef.current[index];
        if (tab) setActiveId(tab.id);
      },
    }),
    [addTab, withPane]
  );

  useEffect(() => {
    if (visible) panes.current.get(activeId)?.focus();
  }, [visible, activeId]);

  const active = tabs.find((t) => t.id === activeId);
  const agentName = AGENT_NAMES[agent];
  const iconBtn =
    "inline-flex h-6 shrink-0 items-center justify-center gap-1 rounded px-1.5 text-[11px] text-night-400 transition-colors hover:bg-night-800 hover:text-night-100 disabled:opacity-40";

  const rail = minimised && (
    <nav className="flex h-full flex-col items-center gap-1 py-1.5" aria-label="Minimised terminals">
      <button
        type="button"
        onClick={onRestore}
        className="rounded-md p-1.5 text-night-400 transition-colors hover:bg-night-800 hover:text-night-100"
        title="Show the agent terminals (⌘⇧\)"
        aria-label="Show terminals"
      >
        <PanelRightOpen className="h-4 w-4" />
      </button>
      <span className="my-0.5 h-px w-5 bg-night-800" aria-hidden="true" />
      {tabs.map((tab, index) => (
        <button
          key={tab.id}
          type="button"
          onClick={() => {
            setActiveId(tab.id);
            onRestore?.();
          }}
          title={`${tabLabel(tab)}: still running`}
          aria-label={`Show ${tabLabel(tab)}`}
          className={cn(
            "relative flex h-7 w-7 items-center justify-center rounded-md font-mono text-[11px] transition-colors",
            tab.id === activeId ? "bg-night-800 text-night-100" : "text-night-400 hover:bg-night-800/60 hover:text-night-200"
          )}
        >
          {index + 1}
          <span className={cn("absolute right-1 top-1 h-1.5 w-1.5 rounded-full", statusDot(tab))} />
        </button>
      ))}
    </nav>
  );

  return (
    <section className="flex h-full flex-col bg-[#10122a] text-night-200">
      {rail}
      <header className={cn("flex h-9 shrink-0 items-center gap-1 border-b border-night-800/90 bg-[#151832] pl-1 pr-1.5", minimised && "hidden")}>
        <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none]" role="tablist">
          {tabs.map((tab) => (
            <div
              key={tab.id}
              role="tab"
              aria-selected={tab.id === activeId}
              ref={(el) => {
                if (el && tab.id === activeId) el.scrollIntoView({ block: "nearest", inline: "nearest" });
              }}
              tabIndex={0}
              onClick={() => setActiveId(tab.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") setActiveId(tab.id);
              }}
              onAuxClick={(e) => {
                if (e.button === 1) closeTab(tab.id);
              }}
              title={
                tab.cwd
                  ? `${tabLabel(tab)}: building in its own worktree · ${tab.cwd}`
                  : projectRoot
                    ? `${tabLabel(tab)} · ${projectRoot}`
                    : tabLabel(tab)
              }
              className={cn(
                "group flex h-7 max-w-[130px] shrink-0 cursor-pointer items-center gap-1.5 rounded-md pl-2 pr-0.5 text-xs transition-colors",
                tab.id === activeId ? "bg-night-800 text-night-100" : "text-night-400 hover:bg-night-800/60 hover:text-night-200"
              )}
            >
              <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", statusDot(tab))} />
              <span className="truncate font-mono text-[11px]">{tabLabel(tab)}</span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  closeTab(tab.id);
                }}
                className={cn(
                  "rounded p-0.5 text-night-500 hover:bg-night-700 hover:text-night-100",
                  tab.id === activeId ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                )}
                title="Close terminal (ends its shell)"
                aria-label={`Close ${tabLabel(tab)}`}
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => addTab()}
            className={iconBtn}
            title="New terminal (Ctrl+Shift+`)"
            aria-label="New terminal"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => addTab((pane) => pane.startAgent())}
          className={iconBtn}
          title={`New agent tab (Ctrl+Shift+A): starts your agent (${agentName}, set in Settings) in a new terminal`}
          aria-label="New agent tab"
        >
          <Sparkles className="h-3.5 w-3.5 text-hexle-400" />
        </button>
        <button
          type="button"
          onClick={() => active && panes.current.get(active.id)?.restart()}
          disabled={!active}
          className={iconBtn}
          title="Restart this terminal's shell"
          aria-label="Restart shell"
        >
          <RotateCcw className="h-3 w-3" />
        </button>
        {onMinimise && (
          <button
            type="button"
            onClick={onMinimise}
            className={iconBtn}
            title="Minimise the terminals (⌘⇧\). Shells and agents keep running"
            aria-label="Minimise terminals"
          >
            <PanelRightClose className="h-3.5 w-3.5" />
          </button>
        )}
      </header>

      {/* Stays mounted while minimised so every shell keeps running */}
      <div className={cn("relative min-h-0 flex-1", minimised && "hidden")}>
        {tabs.map((tab) => (
          <TerminalPane
            key={tab.id}
            cwd={tab.cwd}
            ref={(pane) => {
              if (!pane) return;
              panes.current.set(tab.id, pane);
              const run = pending.current.get(tab.id);
              if (run) {
                pending.current.delete(tab.id);
                run(pane);
              }
            }}
            active={visible && tab.id === activeId}
            onTitle={(title) => patchTab(tab.id, { title })}
            onStatus={(status) => patchTab(tab.id, { status })}
          />
        ))}
        {tabs.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
            <SquareTerminal className="h-6 w-6 text-night-600" />
            <p className="text-xs text-night-500">No terminals open.</p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => addTab()}
                className="inline-flex items-center gap-1.5 rounded-md border border-night-700 px-2.5 py-1 text-xs text-night-300 hover:bg-night-800"
              >
                <Plus className="h-3 w-3" /> Shell
              </button>
              <button
                type="button"
                onClick={() => addTab((pane) => pane.startAgent())}
                className="inline-flex items-center gap-1.5 rounded-md border border-night-700 px-2.5 py-1 text-xs text-night-300 hover:bg-night-800"
              >
                <Sparkles className="h-3 w-3 text-hexle-400" /> Agent
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
});
