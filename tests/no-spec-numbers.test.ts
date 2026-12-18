/**
 * 外部の仕様集の名前と番号（「仕様 <英小文字の名前> の <英大文字＋数字>」）を書かない。
 *
 * このリポジトリは public で、読む人はその仕様集を開けない。番号だけでは何を守っているのかが分からないので、
 * 守ることと理由をこのリポジトリの言葉で書く。「仕様」という一般の語は当たらない。
 */
import { describe, expect, it } from "vitest";
import { lineOf, trackedTextFiles } from "../lib/testing/sources.ts";

const SPEC_NUMBER = /仕様\s*`?[a-z][a-z0-9-]*`?\s*の\s*([A-Z]{1,4}[0-9]+)/;

/** 見本を持つこのテスト自身だけを外す。ほかを足さない。 */
const SELF = "tests/no-spec-numbers.test.ts";

/** 陽性の見本を組み立てる（このファイルが `git grep` で当たらないように、名前と番号を分けて書く）。 */
const spec = (name: string, rest: string) => `仕様 ${name} の ${rest}`;

export function specNumberOffenders(files: readonly { rel: string; text: string }[]): string[] {
  return files.flatMap(({ rel, text }) => {
    const found = SPEC_NUMBER.exec(text);
    return found ? [`${rel}:${lineOf(text, found.index)}（${found[0]}）`] : [];
  });
}

describe("外部の仕様集の番号を書かない", () => {
  const files = trackedTextFiles({ exclude: [SELF] });

  it("走査が空振りしていない", () => {
    expect(files.length).toBeGreaterThan(50);
    expect(specNumberOffenders([{ rel: "a.ts", text: `x\n * 楽観ロック（${spec("db", "DB9")}）。` }])).toEqual([
      `a.ts:2（${spec("db", "DB9")}）`,
    ]);
    for (const offending of [spec("ui-parts", "UI4〜UI6"), spec("`new-project`", "NP17"), spec("design-gate", "D5")]) {
      expect(specNumberOffenders([{ rel: "b.md", text: offending }]), offending).toHaveLength(1);
    }
    for (const allowed of ["仕様の手順0", "仕様の番号は書かない", "仕様を取り入れる", "D1 の仕様の差"]) {
      expect(specNumberOffenders([{ rel: "c.md", text: allowed }]), allowed).toEqual([]);
    }
  });

  it("コード・コメント・ドキュメントに仕様集の番号が無い", () => {
    expect(
      specNumberOffenders(files),
      "外部の仕様集の番号は、読む人が開けない。番号を消し、守ることと理由をこのリポジトリの言葉で書く（理由が隣にあれば括弧ごと消す）",
    ).toEqual([]);
  });
});
