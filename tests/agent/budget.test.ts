/**
 * 毎ターン（または触るたび）載る指示の字数の上限。上限は「棚卸しせよ」の合図（overBudgetMessage）。
 */
import { describe, expect, it } from "vitest";
import { frontmatter, overBudgetMessage, read, ruleFiles, skillNames } from "./helpers.ts";

const LIMITS = {
  /**
   * 毎ターン載る。「画面の作り方」は要約すると項目が落ち（目的・続けて当てること・絵文字）、次の改修で元の書き方に
   * 戻ったので、項目を減らさずに書く分だけ 2500 から上げた。
   */
  claudeMd: 3000,
  /** 触ったパスに当たると載る。 */
  rule: 1200,
  /** skill 1本の description。全 skill ぶんが毎ターン載る。 */
  description: 120,
  /** 全 skill の description の合計。 */
  descriptions: 600,
  /** skill の本文（使うときだけ載る）。 */
  skillBody: 3000,
};

const chars = (s: string) => [...s].length;

function within(what: string, text: string, limit: number) {
  const n = chars(text);
  expect(n <= limit, overBudgetMessage(what, n, limit)).toBe(true);
}

const skills = skillNames();
const rules = ruleFiles();

describe("字数の上限", () => {
  it("CLAUDE.md", () => within("CLAUDE.md", read("CLAUDE.md"), LIMITS.claudeMd));

  it.each(rules)(".claude/rules/%s", (f) => within(`.claude/rules/${f}`, read(`.claude/rules/${f}`), LIMITS.rule));

  it.each(skills)("skill %s", (name) => {
    const { fields, body } = frontmatter(read(`.claude/skills/${name}/SKILL.md`));
    within(`skill ${name} の description`, fields["description"] ?? "", LIMITS.description);
    within(`skill ${name} の本文`, body, LIMITS.skillBody);
  });

  it("全 skill の description の合計", () => {
    const all = skills
      .map((name) => frontmatter(read(`.claude/skills/${name}/SKILL.md`)).fields["description"] ?? "")
      .join("");
    within("全 skill の description の合計", all, LIMITS.descriptions);
  });
});
