import { isValidElement, useEffect, useRef, useState, type ReactNode } from "react";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, drawSelection, highlightActiveLine, keymap, lineNumbers } from "@codemirror/view";
import { defaultKeymap } from "@codemirror/commands";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { highlightCode } from "@lezer/highlight";
import { syntaxHighlighting, type Language } from "@codemirror/language";
import { StyleModule } from "style-mod";
import { codeHighlight, loadLanguage } from "@/lib/code";

const viewTheme = EditorView.theme({
  "&": { height: "100%", fontSize: "12.5px", backgroundColor: "#ffffff" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": {
    fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
    lineHeight: "1.6",
  },
  ".cm-gutters": { backgroundColor: "#f8f8fc", color: "#a0a4c0", borderRight: "1px solid #e4e5f0" },
  ".cm-activeLine": { backgroundColor: "#f8f8fc" },
  ".cm-activeLineGutter": { backgroundColor: "#f1f2f8", color: "#535985" },
  ".cm-line.jot-target-line": { backgroundColor: "#ede4ff" },
  ".cm-panels": { backgroundColor: "#f8f8fc", borderColor: "#e4e5f0" },
});

/** A whole file, read-only, with line numbers and ⌘F search. Scrolls to `line` (1-based) if given. */
export function CodeView({ content, fileName, line }: { content: string; fileName: string; line?: number }) {
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const language = new Compartment();
    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: content,
        extensions: [
          EditorState.readOnly.of(true),
          lineNumbers(),
          highlightActiveLine(),
          drawSelection(),
          search({ top: true }),
          highlightSelectionMatches(),
          keymap.of([...searchKeymap, ...defaultKeymap]),
          syntaxHighlighting(codeHighlight),
          language.of([]),
          viewTheme,
          EditorView.contentAttributes.of({ "aria-label": `Contents of ${fileName}` }),
        ],
      }),
    });

    let cancelled = false;
    void loadLanguage(fileName).then((lang) => {
      if (!cancelled && lang) view.dispatch({ effects: language.reconfigure(lang) });
    });

    if (line && line >= 1 && line <= view.state.doc.lines) {
      const target = view.state.doc.line(line);
      view.dispatch({
        selection: { anchor: target.from },
        effects: EditorView.scrollIntoView(target.from, { y: "center" }),
      });
    }
    view.focus();

    return () => {
      cancelled = true;
      view.destroy();
    };
  }, [content, fileName, line]);

  return <div ref={hostRef} className="h-full min-h-0" />;
}

/** Syntax-highlighted code as plain markup, for notebook cells (cheaper than an editor per cell). */
export function HighlightedCode({
  code,
  language: languageName,
  highlightLines,
}: {
  code: string;
  language: string;
  /** 1-based lines to mark, used when a snip result names a failing line. */
  highlightLines?: Set<number>;
}) {
  const [language, setLanguage] = useState<Language | null>(null);

  useEffect(() => {
    // Outside an editor the colours' stylesheet has to be added by hand
    if (codeHighlight.module) StyleModule.mount(document, codeHighlight.module);
    let cancelled = false;
    void loadLanguage(languageName).then((lang) => {
      if (!cancelled) setLanguage(lang);
    });
    return () => {
      cancelled = true;
    };
  }, [languageName]);

  const nodes: ReactNode[] = [];
  const lineNodes: ReactNode[][] = [[]];
  let key = 0;
  const pushText = (text: string, classes?: string) => {
    const node = classes ? (
      <span key={key++} className={classes}>
        {text}
      </span>
    ) : (
      text
    );
    nodes.push(node);
    lineNodes[lineNodes.length - 1].push(node);
  };
  if (language) {
    highlightCode(
      code,
      language.parser.parse(code),
      codeHighlight,
      (text, classes) => pushText(text, classes),
      () => {
        nodes.push("\n");
        lineNodes.push([]);
      }
    );
  } else {
    const parts = code.split("\n");
    parts.forEach((part, i) => {
      pushText(part);
      if (i < parts.length - 1) {
        nodes.push("\n");
        lineNodes.push([]);
      }
    });
  }

  if (highlightLines && highlightLines.size > 0) {
    return (
      <code className="block whitespace-pre font-mono text-[12.5px] leading-[1.6] text-ink-800">
        {lineNodes.map((line, i) => (
          <span key={i} className={highlightLines.has(i + 1) ? "block bg-[#ffc9c9]" : "block"}>
            {line.length > 0 ? line : " "}
          </span>
        ))}
      </code>
    );
  }

  return <code className="block whitespace-pre font-mono text-[12.5px] leading-[1.6] text-ink-800">{nodes}</code>;
}

/** A fenced code block in rendered markdown, for ReactMarkdown's `pre`. */
export function MarkdownPre({ children }: { children?: ReactNode }) {
  const props = isValidElement<{ className?: string; children?: ReactNode }>(children) ? children.props : null;
  const language = /language-(\S+)/.exec(props?.className ?? "")?.[1] ?? "";
  // `not-prose` keeps the inline code chip's colours off the block
  return (
    <pre className="not-prose my-5 overflow-x-auto rounded-lg border border-ink-200 bg-ink-50 px-4 py-3">
      <HighlightedCode code={String(props?.children ?? "").replace(/\n$/, "")} language={language} />
    </pre>
  );
}
