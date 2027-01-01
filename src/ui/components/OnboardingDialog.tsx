import { useEffect, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ClipboardList,
  PenLine,
  Sparkles,
  Terminal,
} from "lucide-react";
import { AGENT_NAMES, type AgentStatus, type PlannerStatus } from "@shared/types";
import { HexleLogo } from "@/components/brand/HexleLogo";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { isMacPlatform, modShortcut } from "@shared/shortcutHint";

const SAVE_KEY = modShortcut("S", { mac: isMacPlatform(navigator.platform, navigator.userAgent) });

interface OnboardingDialogProps {
  open: boolean;
  agents: AgentStatus | null;
  planner: PlannerStatus | null;
  onSkip: () => void;
  onComplete: () => void;
}

interface Step {
  id: string;
  eyebrow: string;
  title: string;
  body: ReactNode;
}

function PaneSketch() {
  return (
    <div className="overflow-hidden rounded-xl border border-ink-200 bg-ink-50">
      <div className="flex h-7 items-center gap-1.5 border-b border-ink-200/80 bg-white px-2.5">
        <span className="h-1.5 w-1.5 rounded-full bg-ink-300" />
        <span className="h-1.5 w-1.5 rounded-full bg-ink-300" />
        <span className="h-1.5 w-1.5 rounded-full bg-ink-300" />
        <span className="ml-1 font-display text-[10px] font-medium text-ink-500">Hexle</span>
      </div>
      <div className="grid h-[7.5rem] grid-cols-[5.25rem_1fr_5.5rem] text-[10px] leading-tight">
        <div className="space-y-1.5 border-r border-ink-200/80 bg-ink-50 px-2 py-2 text-ink-500">
          <p className="font-display text-[9px] font-semibold uppercase tracking-wider">Jots</p>
          <p className="rounded bg-white px-1 py-0.5 text-ink-700 shadow-sm">Idea</p>
          <p className="font-display text-[9px] font-semibold uppercase tracking-wider">Plans</p>
          <p className="px-1 text-ink-400">—</p>
        </div>
        <div className="bg-white px-3 py-2.5">
          <p className="font-display text-sm font-semibold tracking-tight text-ink-900">Your jot</p>
          <p className="mt-1.5 text-ink-500">A few paragraphs, a sketch, the maths behind a decision.</p>
        </div>
        <div className="border-l border-night-800 bg-[#10122a] px-2 py-2 text-night-300">
          <p className="font-display text-[9px] font-semibold uppercase tracking-wider text-night-400">Agent</p>
          <p className="mt-1.5 font-mono text-[9px] text-night-200">claude</p>
        </div>
      </div>
    </div>
  );
}

function FlowRow({ n, title, detail }: { n: string; title: string; detail: string }) {
  return (
    <div className="flex gap-3">
      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-hexle-50 font-display text-[11px] font-semibold text-hexle-700">
        {n}
      </span>
      <div>
        <p className="text-sm font-medium text-ink-800">{title}</p>
        <p className="text-xs leading-relaxed text-ink-500">{detail}</p>
      </div>
    </div>
  );
}

function agentSummary(agents: AgentStatus | null): string {
  if (!agents) return "Hexle looks for Claude Code, OpenCode or Cursor on this computer.";
  const found = (["claude", "opencode", "cursor"] as const).filter((id) => agents[id].installed);
  if (found.length === 0) {
    return "No agent CLI is installed yet. You can still write. Install Claude Code, OpenCode or Cursor when you want Plan this or Apply, then pick one in Settings.";
  }
  return `Using ${AGENT_NAMES[agents.active]}. Plan this, Apply and the ✦ button start that agent in a terminal. Change it in Settings if you like.`;
}

function plannerSummary(planner: PlannerStatus | null): string {
  if (!planner) return "Plans turn a ready jot into an OpenSpec change you can read before any code is written.";
  if (planner.planner === "none") {
    return "Plans are off for this project. Turn OpenSpec on in Settings when you want Plan this.";
  }
  if (!planner.initialized) {
    return "Set up OpenSpec from the Plans sidebar when you want to turn a jot into a plan.";
  }
  return "Plan this turns the jot into an OpenSpec plan. Apply has your agent build it in its own worktree and open a pull request.";
}

/** First-run tour of the studio: what Hexle is, how a jot becomes a plan, and how to start writing. */
export function OnboardingDialog({ open, agents, planner, onSkip, onComplete }: OnboardingDialogProps) {
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (open) setStep(0);
  }, [open]);

  const steps: Step[] = [
    {
      id: "welcome",
      eyebrow: "Welcome",
      title: "A notepad for your codebase",
      body: (
        <div className="space-y-3">
          <p>
            Write ideas with diagrams and maths next to your code. Most jots stay notes. When one is ready, your agent
            turns it into a plan, then a pull request.
          </p>
          <p>Hexle never writes prose into your jot. The page is yours.</p>
        </div>
      ),
    },
    {
      id: "studio",
      eyebrow: "The studio",
      title: "Writing stays in the centre",
      body: (
        <div className="space-y-3">
          <PaneSketch />
          <ul className="space-y-1.5 text-sm text-ink-600">
            <li className="flex gap-2">
              <BookOpen className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-400" />
              <span>
                <span className="font-medium text-ink-800">Left:</span> jots, diagrams, plans and specs.
              </span>
            </li>
            <li className="flex gap-2">
              <PenLine className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-400" />
              <span>
                <span className="font-medium text-ink-800">Centre:</span> the jot you are writing.
              </span>
            </li>
            <li className="flex gap-2">
              <Terminal className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-400" />
              <span>
                <span className="font-medium text-ink-800">Right:</span> agent terminals, for research and small changes.
              </span>
            </li>
          </ul>
        </div>
      ),
    },
    {
      id: "write",
      eyebrow: "Write",
      title: "Start with a jot",
      body: (
        <div className="space-y-3">
          <p>
            A jot is a markdown file in <code className="font-mono text-[12px] text-ink-700">jots/</code>. Add an
            Excalidraw diagram, an equation, or an image. Type <code className="font-mono text-[12px] text-ink-700">[[</code>{" "}
            to link another jot.
          </p>
          <p>
            New jots stay private until you make them public. Press{" "}
            <kbd className="font-mono text-[12px] text-ink-700">{SAVE_KEY}</kbd> to save a new jot. After that, it
            autosaves.
          </p>
        </div>
      ),
    },
    {
      id: "plan",
      eyebrow: "Plan and build",
      title: "When a jot is ready",
      body: (
        <div className="space-y-3">
          <FlowRow n="1" title="Plan this" detail="Your agent drafts an OpenSpec plan from the jot and its diagrams." />
          <FlowRow n="2" title="Read the plan" detail="A plan is a record of what was decided. It opens read-only." />
          <FlowRow
            n="3"
            title="Apply"
            detail="The agent builds the plan on its own branch and opens a pull request."
          />
          {(planner?.planner === "none" || planner?.initialized === false) && (
            <p className="text-xs leading-relaxed text-ink-500">{plannerSummary(planner)}</p>
          )}
        </div>
      ),
    },
    {
      id: "ready",
      eyebrow: "Ready",
      title: "You're set to write",
      body: (
        <div className="space-y-3">
          <div className="flex gap-2 rounded-xl border border-ink-200 bg-ink-50/80 p-3">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-hexle-600" />
            <p className="text-sm leading-relaxed text-ink-600">{agentSummary(agents)}</p>
          </div>
          <p>
            Give the jot a title and a few paragraphs. Use <span className="font-medium text-ink-800">Attach</span> when
            you want the agent to read it. Most jots never need to go further.
          </p>
          <p className="flex items-center gap-1.5 text-xs text-ink-500">
            <ClipboardList className="h-3.5 w-3.5" />
            {planner?.planner === "none" || planner?.initialized === false
              ? "Plan this appears on a saved jot once plans are set up."
              : "Plan this appears once the jot is saved."}
          </p>
        </div>
      ),
    },
  ];

  const current = steps[step]!;
  const last = step === steps.length - 1;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onSkip();
      }}
    >
      <DialogContent className="max-w-lg gap-5" hideClose={false}>
        <DialogHeader>
          <div className="mb-2 flex items-center justify-between gap-3 pr-6">
            <HexleLogo className="text-[15px]" markClassName="h-5" />
            <span className="font-display text-[11px] font-semibold uppercase tracking-wider text-ink-400">
              {current.eyebrow}
            </span>
          </div>
          <DialogTitle className="font-display text-xl">{current.title}</DialogTitle>
          <DialogDescription className="sr-only">
            First-run tour of Hexle, step {step + 1} of {steps.length}.
          </DialogDescription>
        </DialogHeader>

        <div className="text-sm leading-relaxed text-ink-600">{current.body}</div>

        <div className="flex items-center justify-between gap-3 pt-1">
          <button
            type="button"
            onClick={onSkip}
            className="text-xs font-medium text-ink-400 transition-colors hover:text-ink-700"
          >
            Skip
          </button>

          <div className="flex items-center gap-1.5" aria-hidden="true">
            {steps.map((s, i) => (
              <span
                key={s.id}
                className={cn("h-1.5 rounded-full transition-all", i === step ? "w-4 bg-hexle-500" : "w-1.5 bg-ink-200")}
              />
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setStep((s) => Math.max(0, s - 1))}
              disabled={step === 0}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back
            </Button>
            {last ? (
              <Button
                type="button"
                size="sm"
                autoFocus
                className="bg-hexle-500 text-white hover:bg-hexle-600"
                onClick={onComplete}
              >
                Start writing
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                autoFocus
                className="bg-hexle-500 text-white hover:bg-hexle-600"
                onClick={() => setStep((s) => Math.min(steps.length - 1, s + 1))}
              >
                Next
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
