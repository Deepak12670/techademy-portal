/**
 * Programming languages for coding questions.
 *  - `judge0`: how the code runner (Judge0) names the language; the newest matching version is used.
 *  - `fallbackId`: Judge0 CE language id, used if the runner's language list cannot be read.
 *  - `browser`: can also run inside the learner's browser (when no code runner is configured).
 */
export interface Language {
  id: string;
  label: string;
  judge0: RegExp;
  fallbackId: number;
  browser?: 'javascript' | 'python';
  starter?: string;
}

const READ = 'Read the input from standard input and print the answer to standard output.';

export const LANGUAGES: Language[] = [
  { id: 'python', label: 'Python 3', judge0: /^Python \(3/, fallbackId: 71, browser: 'python', starter: `# ${READ}\nimport sys\n\ndef main():\n    data = sys.stdin.read().split()\n    # your code here\n    print(data)\n\nmain()\n` },
  { id: 'javascript', label: 'JavaScript (Node.js)', judge0: /^JavaScript \(Node/, fallbackId: 63, browser: 'javascript', starter: `// ${READ}\nconst input = require('fs').readFileSync(0, 'utf8').trim().split(/\\s+/);\n\n// your code here\nconsole.log(input);\n` },
  { id: 'java', label: 'Java', judge0: /^Java \(OpenJDK/, fallbackId: 62, starter: `// ${READ}\n// The class must be called Main.\nimport java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner in = new Scanner(System.in);\n        // your code here\n    }\n}\n` },
  { id: 'c', label: 'C', judge0: /^C \(GCC/, fallbackId: 50, starter: `// ${READ}\n#include <stdio.h>\n\nint main(void) {\n    // your code here\n    return 0;\n}\n` },
  { id: 'cpp', label: 'C++', judge0: /^C\+\+ \(GCC/, fallbackId: 54, starter: `// ${READ}\n#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    ios::sync_with_stdio(false);\n    cin.tie(nullptr);\n    // your code here\n    return 0;\n}\n` },
  { id: 'csharp', label: 'C#', judge0: /^C# \(Mono/, fallbackId: 51, starter: `// ${READ}\nusing System;\n\npublic class Program {\n    public static void Main() {\n        // your code here\n    }\n}\n` },
  { id: 'typescript', label: 'TypeScript', judge0: /^TypeScript/, fallbackId: 74, starter: `// ${READ}\ndeclare var require: any;\nconst input: string[] = require('fs').readFileSync(0, 'utf8').trim().split(/\\s+/);\n\n// your code here\nconsole.log(input);\n` },
  { id: 'go', label: 'Go', judge0: /^Go \(/, fallbackId: 60, starter: `// ${READ}\npackage main\n\nimport (\n\t"bufio"\n\t"fmt"\n\t"os"\n)\n\nfunc main() {\n\treader := bufio.NewReader(os.Stdin)\n\t_ = reader\n\t// your code here\n\tfmt.Println()\n}\n` },
  { id: 'rust', label: 'Rust', judge0: /^Rust/, fallbackId: 73, starter: `// ${READ}\nuse std::io::{self, Read};\n\nfn main() {\n    let mut input = String::new();\n    io::stdin().read_to_string(&mut input).unwrap();\n    // your code here\n}\n` },
  { id: 'kotlin', label: 'Kotlin', judge0: /^Kotlin/, fallbackId: 78, starter: `// ${READ}\nfun main() {\n    val line = readLine()\n    // your code here\n}\n` },
  { id: 'swift', label: 'Swift', judge0: /^Swift/, fallbackId: 83, starter: `// ${READ}\nif let line = readLine() {\n    // your code here\n    print(line)\n}\n` },
  { id: 'ruby', label: 'Ruby', judge0: /^Ruby/, fallbackId: 72, starter: `# ${READ}\ninput = STDIN.read.split\n# your code here\nputs input.inspect\n` },
  { id: 'php', label: 'PHP', judge0: /^PHP/, fallbackId: 68, starter: `<?php\n// ${READ}\n$input = trim(stream_get_contents(STDIN));\n// your code here\necho $input, PHP_EOL;\n` },
  { id: 'scala', label: 'Scala', judge0: /^Scala/, fallbackId: 81, starter: `// ${READ}\nobject Main extends App {\n  val lines = scala.io.Source.stdin.getLines().toList\n  // your code here\n}\n` },
  { id: 'dart', label: 'Dart', judge0: /^Dart/, fallbackId: 90, starter: `// ${READ}\nimport 'dart:io';\n\nvoid main() {\n  final line = stdin.readLineSync();\n  // your code here\n  print(line);\n}\n` },
  { id: 'r', label: 'R', judge0: /^R \(/, fallbackId: 80, starter: `# ${READ}\ninput <- readLines(file("stdin"))\n# your code here\ncat(input, sep = "\\n")\n` },
  { id: 'perl', label: 'Perl', judge0: /^Perl/, fallbackId: 85 },
  { id: 'haskell', label: 'Haskell', judge0: /^Haskell/, fallbackId: 61, starter: `-- ${READ}\nmain :: IO ()\nmain = do\n  input <- getContents\n  -- your code here\n  putStrLn input\n` },
  { id: 'lua', label: 'Lua', judge0: /^Lua/, fallbackId: 64 },
  { id: 'bash', label: 'Bash', judge0: /^Bash/, fallbackId: 46, starter: `#!/bin/bash\n# ${READ}\nread -r line\n# your code here\necho "$line"\n` },
  { id: 'sql', label: 'SQL (SQLite)', judge0: /^SQL/, fallbackId: 82, starter: `-- Write your query here.\n` },
  { id: 'objectivec', label: 'Objective-C', judge0: /^Objective-C/, fallbackId: 79 },
  { id: 'fsharp', label: 'F#', judge0: /^F#/, fallbackId: 87 },
  { id: 'vbnet', label: 'Visual Basic .NET', judge0: /^Visual Basic/, fallbackId: 84 },
  { id: 'elixir', label: 'Elixir', judge0: /^Elixir/, fallbackId: 57 },
  { id: 'erlang', label: 'Erlang', judge0: /^Erlang/, fallbackId: 58 },
  { id: 'clojure', label: 'Clojure', judge0: /^Clojure/, fallbackId: 86 },
  { id: 'groovy', label: 'Groovy', judge0: /^Groovy/, fallbackId: 88 },
  { id: 'ocaml', label: 'OCaml', judge0: /^OCaml/, fallbackId: 65 },
  { id: 'lisp', label: 'Common Lisp', judge0: /^Common Lisp/, fallbackId: 55 },
  { id: 'd', label: 'D', judge0: /^D \(/, fallbackId: 56 },
  { id: 'pascal', label: 'Pascal', judge0: /^Pascal/, fallbackId: 67 },
  { id: 'fortran', label: 'Fortran', judge0: /^Fortran/, fallbackId: 59 },
  { id: 'cobol', label: 'COBOL', judge0: /^COBOL/, fallbackId: 77 },
  { id: 'assembly', label: 'Assembly (NASM)', judge0: /^Assembly/, fallbackId: 45 },
  { id: 'octave', label: 'Octave', judge0: /^Octave/, fallbackId: 66 },
  { id: 'prolog', label: 'Prolog', judge0: /^Prolog/, fallbackId: 69 },
  { id: 'basic', label: 'Basic (FreeBASIC)', judge0: /^Basic/, fallbackId: 47 },
];

export const LANGUAGE_BY_ID: Record<string, Language> = Object.fromEntries(LANGUAGES.map((l) => [l.id, l]));

/** The languages a question allows (all of them when the question names none). */
export const allowedLanguages = (ids: string[] | undefined) => (ids?.length ? LANGUAGES.filter((l) => ids.includes(l.id)) : LANGUAGES);

export function starterFor(lang: string, own?: Record<string, string>) {
  return own?.[lang] ?? LANGUAGE_BY_ID[lang]?.starter ?? `${lang === 'lisp' || lang === 'clojure' ? ';;' : lang === 'haskell' || lang === 'sql' ? '--' : lang === 'erlang' || lang === 'prolog' || lang === 'octave' ? '%' : lang === 'fortran' ? '!' : lang === 'basic' || lang === 'vbnet' ? "'" : lang === 'cobol' || lang === 'assembly' ? ';' : '#'} ${READ}\n`;
}
