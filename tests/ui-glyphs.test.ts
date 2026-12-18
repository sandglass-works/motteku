/**
 * 画面の文言に絵文字と環境依存文字を書かせない（.claude/rules/ui.md）。
 *
 * OS やブラウザで絵柄が変わり、字形の無いフォントでは豆腐になり、色をテーマに合わせられず、
 * 読み上げでは記号の名前が読まれる。アイコンや記号は `Icon`（components/icons.ts の対応表・SVG）で描く。
 *
 * - 見るのは JSX の文字・文字列リテラル・テンプレートの字句。コメントは構文木に出ないので見ない
 * - 利用者が入力した文字（品目名・表示名）はソースに無いので対象外（消さず置き換えずに表示する）
 * - © ® ™ と JIS の通常の記号は許す（`ALLOWED`）。`\p{Extended_Pictographic}` はこれらの一部にも当たるので先に外す
 */
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { lineOf, sourceTexts } from "../lib/testing/sources.ts";

const ALLOWED = new Set([..."©®™※→←↑↓×÷○●◎△▲□■★☆・〜−＋"]);

/** 上から順に当て、最初に当たった理由で報告する。 */
const FORBIDDEN: readonly { re: RegExp; why: string }[] = [
  { re: /[\u{1F1E6}-\u{1F1FF}]/u, why: "国旗の部品" },
  { re: /\u{FE0F}/u, why: "異体字セレクタ" },
  { re: /\u{20E3}/u, why: "キーキャップ" },
  { re: /\p{Extended_Pictographic}/u, why: "絵文字" },
  { re: /[\u{2460}-\u{24FF}\u{2776}-\u{2793}]/u, why: "丸数字" },
  { re: /[\u{2160}-\u{217F}]/u, why: "ローマ数字" },
  { re: /[\u{3200}-\u{33FF}]/u, why: "組文字・単位記号" },
  { re: /[\u{2700}-\u{27BF}]/u, why: "Dingbats" },
];

function codePoint(ch: string): string {
  return `U+${(ch.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}`;
}

/** 文字列の中の当たりを `U+XXXX 理由` で返す（同じ文字は1回）。 */
export function forbiddenGlyphs(text: string): string[] {
  const out: string[] = [];
  for (const ch of new Set(text)) {
    if (ALLOWED.has(ch)) continue;
    const hit = FORBIDDEN.find(({ re }) => re.test(ch));
    if (hit !== undefined) out.push(`${codePoint(ch)} ${hit.why}`);
  }
  return out;
}

function isText(node: ts.Node): node is ts.LiteralLikeNode {
  return (
    ts.isJsxText(node) ||
    ts.isStringLiteral(node) ||
    ts.isNoSubstitutionTemplateLiteral(node) ||
    ts.isTemplateHead(node) ||
    ts.isTemplateMiddle(node) ||
    ts.isTemplateTail(node)
  );
}

export function glyphOffenders(files: readonly { rel: string; text: string }[]): string[] {
  return files.flatMap(({ rel, text }) => {
    const sf = ts.createSourceFile(
      rel,
      text,
      ts.ScriptTarget.Latest,
      true,
      rel.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    const out: string[] = [];
    const visit = (node: ts.Node) => {
      if (isText(node)) {
        const hits = forbiddenGlyphs(node.text);
        if (hits.length > 0) out.push(`${rel}:${lineOf(text, node.getStart(sf))}（${hits.join("・")}）`);
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
    return out;
  });
}

describe("画面の文言に絵文字と環境依存文字を書かせない", () => {
  // 文言の置き場は app/・components/・lib/（lib/copy/ を含む）。テスト専用と lint の設定は画面に出ないので外す
  const files = sourceTexts({ roots: ["app", "components", "lib"] }).filter(
    ({ rel }) => !/^lib\/(testing|eslint)\//.test(rel),
  );

  it("走査が空振りしていない", () => {
    expect(files.length).toBeGreaterThan(10);
    expect(files.some(({ rel }) => rel.startsWith("lib/copy/"))).toBe(true);
    expect(
      glyphOffenders([
        {
          rel: "components/Sample.tsx",
          text: [
            `export const a = <p>✅ できた</p>;`,
            `export const b = <span>{"⚠️"}</span>;`,
            `export const c = "①品目";`,
            "export const d = `第Ⅱ部 ${n}㌔`;",
            `export const e = <p aria-label="✓">🇯🇵</p>;`,
            `// ✅ コメントは見ない`,
            `export const f = <p>© ® ™ ※ → ← ↑ ↓ × ÷ ○ ● ◎ △ ▲ □ ■ ★ ☆ ・ 〜 − ＋</p>;`,
            `export const g = "❶㈱";`,
            `export const h = "1️⃣";`,
          ].join("\n"),
        },
      ]),
    ).toEqual([
      "components/Sample.tsx:1（U+2705 絵文字）",
      "components/Sample.tsx:2（U+26A0 絵文字・U+FE0F 異体字セレクタ）",
      "components/Sample.tsx:3（U+2460 丸数字）",
      "components/Sample.tsx:4（U+2161 ローマ数字）",
      "components/Sample.tsx:4（U+3314 組文字・単位記号）",
      "components/Sample.tsx:5（U+2713 Dingbats）",
      "components/Sample.tsx:5（U+1F1EF 国旗の部品・U+1F1F5 国旗の部品）",
      "components/Sample.tsx:8（U+2776 丸数字・U+3231 組文字・単位記号）",
      "components/Sample.tsx:9（U+FE0F 異体字セレクタ・U+20E3 キーキャップ）",
    ]);
  });

  it("app/・components/・lib/ の文言に絵文字と環境依存文字が無い", () => {
    expect(
      glyphOffenders(files),
      "絵文字と環境依存文字は書かない。アイコンや記号は `Icon`（components/icons.ts の対応表・SVG）で描き、意味の名前が無ければ対応表に足す",
    ).toEqual([]);
  });
});
