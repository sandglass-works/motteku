/**
 * エージェントの手元のメモリ（`~/.claude/projects/<名前>/memory/`）へ書く操作を見つけ、書く前に置き場を確かめさせる。
 *
 * なぜ要るか: 「決まりはリポジトリに書き、メモリはこのマシン限定と public に書けないことだけ」（CLAUDE.md「進め方」・
 * skill `claude-config`）は、文面だけでは守られない。Claude Code のメモリ機能には「覚えたことはメモリへ」という組み込みの
 * 指示があり、「覚えておいて」「今後は〜して」と言われたエージェントは、skill を呼ばずにメモリへ書いて報告する。
 * メモリはクローン・人・PC・Codex の間で共有されないので、規約がそこに入ると別の場所では効かない。書く瞬間を捕まえられるのはフックだけ。
 *
 * 警告の段（`checks/index.ts` の WARNINGS）に置き、止めない。このマシンだけのパスや public に書けないことは、
 * メモリが正しい置き場で、止めると正しい書き込みまで回り道になる。
 *
 * 対象:
 *   - Write / Edit / MultiEdit / NotebookEdit で、書く先がメモリの中
 *   - Bash で、リダイレクトの先か、書く動詞（`tee`・`touch`・`-i` 付きの `sed`/`perl`）の引数か、写す動詞（`cp`・`mv`・`ln`・`install`）の
 *     最後の引数がメモリの中
 * 対象にしないもの: 読むだけ（`cat`・`ls`・`grep`）と消す（`rm`。リポジトリへ移した後の片づけ）。引用符の中の語。
 */
import { verbOf } from "../lib/shell.ts";
import type { SimpleCommand } from "../lib/shell.ts";
import { type Check, stringField } from "../lib/types.ts";

const WRITE_TOOLS = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);
/** 引数のどれもが書く先になる動詞。 */
const WRITE_VERBS = new Set(["tee", "touch"]);
/** 最後の引数が書く先になる動詞（写す元がメモリでも、読むだけなので当てない）。 */
const COPY_VERBS = new Set(["cp", "mv", "ln", "install"]);
const IN_PLACE_VERBS = new Set(["sed", "perl"]);

/** 1つのパスがメモリの中か。`~` のままでも、絶対パスでも当たる。 */
export function isMemoryPath(path: string): boolean {
  return /(^|\/)\.claude\/projects\/[^/]+\/memory(\/|$)/.test(path);
}

function writesMemory(command: SimpleCommand): boolean {
  if (command.redirectTargets.some(isMemoryPath)) return true;
  const verb = verbOf(command);
  if (verb === undefined) return false;
  const args = command.argv.slice(1).filter((_, i) => command.quoted[i + 1] !== true);
  if (COPY_VERBS.has(verb)) return isMemoryPath(args.at(-1) ?? "");
  if (!args.some(isMemoryPath)) return false;
  if (WRITE_VERBS.has(verb)) return true;
  return IN_PLACE_VERBS.has(verb) && args.some((a) => /^-[a-zA-Z]*i/.test(a));
}

export const memoryPlacementCheck: Check = ({ tool, toolInput, commands }) => {
  const hit =
    tool === "Bash"
      ? (commands ?? []).some(writesMemory)
      : WRITE_TOOLS.has(tool) &&
        isMemoryPath(stringField(toolInput, "file_path") ?? stringField(toolInput, "notebook_path") ?? "");
  if (!hit) return undefined;
  return [
    "エージェントのメモリへ書こうとしている。書く前に置き場を skill `claude-config` で確かめる。",
    "- メモリに置くのは、このマシンにしか意味が無いこと（手元のパス・インストールの癖）と、public なリポジトリに書けないことだけ。",
    "- このリポジトリで作業する誰にでも効くこと（「今後は〜する」という決まり・手順・事実）は、メモリではなくリポジトリへ書く。食い違ったらリポジトリが正。",
    "- その対応でしか使わないこと（今回の経緯・日付つきの出来事・作業中の決めごと）と、リポジトリに既にあることも書かない。メモリの索引は毎回読み込まれ、二度と使わない内容は文脈だけ食う。",
    "- 既にメモリへ書いた決まりは、リポジトリへ移してメモリ側を消す。",
    "- 報告では「メモリに保存した」で済ませず、どこへ書いたか（メモリに残したならその理由）を1行で言う。",
  ].join("\n");
};
