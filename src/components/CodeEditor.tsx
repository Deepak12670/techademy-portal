import { useEffect, useRef } from 'react';
import { EditorState, Compartment, type Extension } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { bracketMatching, indentOnInput, indentUnit, StreamLanguage, syntaxHighlighting, defaultHighlightStyle } from '@codemirror/language';
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { oneDark } from '@codemirror/theme-one-dark';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { java } from '@codemirror/lang-java';
import { cpp } from '@codemirror/lang-cpp';
import { rust } from '@codemirror/lang-rust';
import { php } from '@codemirror/lang-php';
import { sql } from '@codemirror/lang-sql';
import { go } from '@codemirror/lang-go';
import { csharp, scala, kotlin, objectiveC, dart } from '@codemirror/legacy-modes/mode/clike';
import { swift } from '@codemirror/legacy-modes/mode/swift';
import { ruby } from '@codemirror/legacy-modes/mode/ruby';
import { r } from '@codemirror/legacy-modes/mode/r';
import { perl } from '@codemirror/legacy-modes/mode/perl';
import { haskell } from '@codemirror/legacy-modes/mode/haskell';
import { lua } from '@codemirror/legacy-modes/mode/lua';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import { erlang } from '@codemirror/legacy-modes/mode/erlang';
import { clojure } from '@codemirror/legacy-modes/mode/clojure';
import { oCaml, fSharp } from '@codemirror/legacy-modes/mode/mllike';
import { pascal } from '@codemirror/legacy-modes/mode/pascal';
import { fortran } from '@codemirror/legacy-modes/mode/fortran';
import { cobol } from '@codemirror/legacy-modes/mode/cobol';
import { gas } from '@codemirror/legacy-modes/mode/gas';
import { groovy } from '@codemirror/legacy-modes/mode/groovy';
import { octave } from '@codemirror/legacy-modes/mode/octave';
import { vb } from '@codemirror/legacy-modes/mode/vb';
import { commonLisp } from '@codemirror/legacy-modes/mode/commonlisp';
import { d } from '@codemirror/legacy-modes/mode/d';

/** Syntax colouring for every language on the list (plain text where none exists). */
function languageSupport(id: string): Extension {
  const legacy = (m: Parameters<typeof StreamLanguage.define>[0]) => StreamLanguage.define(m);
  switch (id) {
    case 'python': return python();
    case 'javascript': return javascript();
    case 'typescript': return javascript({ typescript: true });
    case 'java': return java();
    case 'c': case 'cpp': return cpp();
    case 'rust': return rust();
    case 'php': return php({ plain: false });
    case 'sql': return sql();
    case 'go': return go();
    case 'csharp': return legacy(csharp);
    case 'scala': return legacy(scala);
    case 'kotlin': return legacy(kotlin);
    case 'objectivec': return legacy(objectiveC);
    case 'dart': return legacy(dart);
    case 'swift': return legacy(swift);
    case 'ruby': case 'elixir': return legacy(ruby);
    case 'r': return legacy(r);
    case 'perl': return legacy(perl);
    case 'haskell': return legacy(haskell);
    case 'lua': return legacy(lua);
    case 'bash': return legacy(shell);
    case 'erlang': case 'prolog': return legacy(erlang);
    case 'clojure': return legacy(clojure);
    case 'ocaml': return legacy(oCaml);
    case 'fsharp': return legacy(fSharp);
    case 'pascal': return legacy(pascal);
    case 'fortran': return legacy(fortran);
    case 'cobol': return legacy(cobol);
    case 'assembly': return legacy(gas);
    case 'groovy': return legacy(groovy);
    case 'octave': return legacy(octave);
    case 'vbnet': case 'basic': return legacy(vb);
    case 'lisp': return legacy(commonLisp);
    case 'd': return legacy(d);
    default: return [];
  }
}

/** Black editor surface (white text), as asked for the coding platform. */
const blackTheme = EditorView.theme({
  '&': { backgroundColor: '#050505', color: '#f5f5f5', height: '100%', fontSize: '14px' },
  '.cm-content': { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', caretColor: '#ffffff', padding: '10px 0' },
  '.cm-gutters': { backgroundColor: '#050505', color: '#6b7280', border: 'none', borderRight: '1px solid #1f2937' },
  '.cm-activeLine': { backgroundColor: '#ffffff0d' },
  '.cm-activeLineGutter': { backgroundColor: '#ffffff0d', color: '#e5e7eb' },
  '.cm-scroller': { overflow: 'auto', lineHeight: '1.6' },
  '&.cm-focused': { outline: 'none' },
}, { dark: true });

export default function CodeEditor({ value, language, onChange, readOnly = false, label }: { value: string; language: string; onChange?: (code: string) => void; readOnly?: boolean; label?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const lang = useRef(new Compartment());
  const ro = useRef(new Compartment());
  const cb = useRef(onChange);
  cb.current = onChange;

  useEffect(() => {
    view.current = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(), highlightActiveLineGutter(), history(), drawSelection(), indentOnInput(), bracketMatching(), closeBrackets(), highlightActiveLine(),
          indentUnit.of('    '), EditorState.tabSize.of(4),
          keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap, indentWithTab]),
          blackTheme, oneDark, syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
          lang.current.of(languageSupport(language)), ro.current.of(EditorState.readOnly.of(readOnly)),
          EditorView.updateListener.of((u) => { if (u.docChanged) cb.current?.(u.state.doc.toString()); }),
          EditorView.contentAttributes.of({ 'aria-label': label ?? 'Code editor', spellcheck: 'false', autocorrect: 'off', autocapitalize: 'off' }),
        ],
      }),
    });
    return () => view.current?.destroy();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { view.current?.dispatch({ effects: lang.current.reconfigure(languageSupport(language)) }); }, [language]);
  useEffect(() => { view.current?.dispatch({ effects: ro.current.reconfigure(EditorState.readOnly.of(readOnly)) }); }, [readOnly]);
  // a new value from outside (language switch, reset): replace the text
  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== value) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } });
  }, [value]);

  return <div ref={host} data-allow-typing data-testid="code-editor" className="h-full min-h-[240px] overflow-hidden" />;
}
