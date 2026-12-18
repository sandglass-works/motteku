/**
 * 画面の確認のブラウザの純粋な部分: MCP の設定・ブラウザの照合・閉じ忘れの判定・
 * 設定と指示書の形。プロセスを起こして確かめるものは browser.shell.test.ts。
 */
import { describe, expect, it } from "vitest";
import { browserLeftOpen, lastPlaywrightUse } from "../../.claude/hooks/stop/browser-left-open.ts";
import {
  elapsedMinutes,
  isDescendant,
  isMcpBrowser,
  isMcpServer,
  ownerClaude,
  parsePs,
  type Proc,
  profileOf,
  workspaceHash,
} from "../../scripts/lib/mcp-browser.ts";
import config from "../../scripts/lib/playwright-mcp.json" with { type: "json" };
import { read, settings } from "./helpers.ts";

/** 実際に付くプロファイル（headless shell）と、チャンネルが違う古い名前。 */
const PROFILE = "/opt/cache/ms-playwright-mcp/mcp-chromium-headless-shell-deadbee";
const OLD_PROFILE = "/opt/cache/ms-playwright-mcp/mcp-chrome-deadbee";
const browserArgs = (profile: string) =>
  `/opt/cache/ms-playwright/chromium_headless_shell-1247/chrome-mac/headless_shell --headless --user-data-dir=${profile} --remote-debugging-pipe about:blank`;

describe("MCP の設定（リポジトリに置く）", () => {
  const launch = (args: readonly string[]) => args.join(" ");
  const mcpJson = JSON.parse(read(".mcp.json")) as {
    mcpServers: Record<string, { command: string; args: string[] }>;
  };

  it("headless・headless shell・言語と時刻帯を1つの設定ファイルに持つ", () => {
    expect(config).toEqual({
      browser: {
        browserName: "chromium",
        launchOptions: { channel: "chromium-headless-shell", headless: true, args: ["--lang=ja-JP"] },
        contextOptions: { locale: "ja-JP", timezoneId: "Asia/Tokyo" },
      },
    });
  });

  it("Claude Code は .mcp.json の playwright 1つを承認済みで使い、プラグイン版は切る", () => {
    expect(Object.keys(mcpJson.mcpServers)).toEqual(["playwright"]);
    expect(settings().enabledMcpjsonServers).toEqual(["playwright"]);
    expect(settings().enabledPlugins?.["playwright@claude-plugins-official"]).toBe(false);
  });

  it("両クライアントとも、作業ツリーの根の固定版の MCP で同じ設定ファイルを読み、画像を会話に入れない", () => {
    const codex = /\[mcp_servers\.playwright\][\s\S]*?args = \["-c", '([^']+)'\]/.exec(read(".codex/config.toml"))?.[1];
    const claude = mcpJson.mcpServers["playwright"];
    expect(claude?.command).toBe("/bin/sh");
    for (const line of [launch(claude?.args ?? []), codex ?? ""]) {
      expect(line).toContain('root=$(git rev-parse --show-toplevel) && cd "$root"');
      expect(line).toContain("exec ./node_modules/.bin/playwright-mcp --config scripts/lib/playwright-mcp.json");
      expect(line).toContain("--image-responses omit");
      expect(line).not.toMatch(/npx|@latest|\$HOME/);
    }
  });
});

describe("ブラウザの照合（見張りと掃除口が共有）", () => {
  it("実際に付く名前と、チャンネルが違う名前の両方に当たる", () => {
    expect(isMcpBrowser(browserArgs(PROFILE))).toBe(true);
    expect(isMcpBrowser(browserArgs(OLD_PROFILE))).toBe(true);
    expect(isMcpBrowser(browserArgs(PROFILE), "deadbee")).toBe(true);
    expect(isMcpBrowser(browserArgs(OLD_PROFILE), "deadbee")).toBe(true);
    expect(profileOf(browserArgs(PROFILE))).toBe("mcp-chromium-headless-shell-deadbee");
  });

  it("別の作業場所・レンダラ・MCP 以外のブラウザには当たらない", () => {
    expect(isMcpBrowser(browserArgs(PROFILE), "abc1234")).toBe(false);
    expect(isMcpBrowser(`${browserArgs(PROFILE)} --type=renderer`)).toBe(false);
    expect(isMcpBrowser("/Applications/Google Chrome --user-data-dir=/opt/Library/Application Support/Chrome")).toBe(
      false,
    );
    expect(isMcpBrowser(browserArgs(`${PROFILE}0`), "deadbee")).toBe(false);
  });

  it("MCP サーバーを見分ける", () => {
    expect(isMcpServer("npm exec @playwright/mcp@0.0.83 --config /h/.claude/playwright-mcp.json")).toBe(true);
    expect(isMcpServer("node /h/.npm/_npx/x/node_modules/.bin/playwright-mcp --config /h/c.json")).toBe(true);
    expect(isMcpServer(browserArgs(PROFILE))).toBe(false);
  });

  it("作業場所の hash は sha256 の先頭7桁", () => {
    // printf '%s' /opt/repo | shasum -a 256 | cut -c1-7
    expect(workspaceHash("/opt/repo")).toMatch(/^[0-9a-f]{7}$/);
    expect(workspaceHash("/a")).not.toBe(workspaceHash("/b"));
  });

  it("ps の etime と行を読む（comm も args も空白を含む）", () => {
    expect(elapsedMinutes("05:09")).toBe(5);
    expect(elapsedMinutes("02:05:09")).toBe(125);
    expect(elapsedMinutes("01-00:29:41")).toBe(1469);
    expect(elapsedMinutes("?")).toBe(0);
    const table = parsePs(
      "  10     1 01-00:00:00 /Applications/Code Helper (Plugin)\n  20    10    30:00 /x/native-binary/claude\n",
      "  10     1 01-00:00:00 /Applications/Code Helper (Plugin) --type=utility\n  20    10    30:00 /x/native-binary/claude --foo\n",
    );
    expect(table).toEqual([
      {
        pid: 10,
        ppid: 1,
        minutes: 1440,
        comm: "/Applications/Code Helper (Plugin)",
        args: "/Applications/Code Helper (Plugin) --type=utility",
      },
      { pid: 20, ppid: 10, minutes: 30, comm: "/x/native-binary/claude", args: "/x/native-binary/claude --foo" },
    ]);
  });
});

/** エディタ拡張の形: 拡張ホスト（10）の下に claude が2つ（20 と 30）。 */
const proc = (pid: number, ppid: number, comm: string, args = comm, minutes = 60): Proc => ({
  pid,
  ppid,
  minutes,
  comm,
  args,
});
const TABLE: Proc[] = [
  proc(10, 1, "/Applications/Code Helper (Plugin)"),
  proc(20, 10, "/x/native-binary/claude"),
  proc(21, 20, "npm", "npm exec @playwright/mcp@0.0.83"),
  proc(22, 21, "node", "node /n/playwright-mcp"),
  proc(23, 22, "headless_shell", browserArgs(PROFILE)),
  proc(24, 23, "headless_shell", `${browserArgs(PROFILE)} --type=renderer`),
  proc(25, 20, "/bin/sh"),
  proc(26, 25, "node", "node .claude/hooks/stop.ts"),
  proc(30, 10, "/x/native-binary/claude"),
  proc(31, 30, "node", "node /n/playwright-mcp"),
  proc(32, 31, "headless_shell", browserArgs(OLD_PROFILE.replace("deadbee", "abc1234"))),
];

describe("自分の claude と子孫", () => {
  it("いちばん近い claude を境界にする（拡張ホストは共有）", () => {
    expect(ownerClaude(TABLE, 26)).toBe(20);
    expect(ownerClaude(TABLE, 32)).toBe(30);
    expect(ownerClaude(TABLE, 10)).toBeUndefined();
    expect(isDescendant(TABLE, 23, 20)).toBe(true);
    expect(isDescendant(TABLE, 32, 20)).toBe(false);
  });
});

describe("閉じ忘れの判定", () => {
  const NOW = Date.parse("2026-12-04T10:00:00Z");
  const base = { table: TABLE, owner: 20, now: NOW, idleMinutes: 15 };

  it("自分のブラウザが開いていて、最後に使ってからしきい値を過ぎていれば止める（レンダラは数えない）", () => {
    expect(browserLeftOpen({ ...base, lastUse: NOW - 20 * 60_000 })).toMatch(/1 個開いたまま[\s\S]*browser_close/);
    expect(browserLeftOpen({ ...base, lastUse: undefined })).toMatch(/browser_close/);
  });

  it("直近に使っていれば黙る", () => {
    expect(browserLeftOpen({ ...base, lastUse: NOW - 5 * 60_000 })).toBeUndefined();
  });

  it("他のセッションのブラウザだけなら黙る", () => {
    expect(browserLeftOpen({ ...base, owner: 30 + 1000, lastUse: undefined })).toBeUndefined();
    expect(browserLeftOpen({ ...base, table: TABLE.filter((p) => p.pid !== 23), lastUse: undefined })).toBeUndefined();
  });

  it("最後に使った時刻は tool_use の道具名で見る（本文に書いただけ・壊れた行は数えない）", () => {
    const use = (ts: string, name: string) =>
      JSON.stringify({
        type: "assistant",
        timestamp: ts,
        message: { content: [{ type: "tool_use", name, input: {} }] },
      });
    const text = (ts: string) =>
      JSON.stringify({
        type: "assistant",
        timestamp: ts,
        message: { content: [{ type: "text", text: "mcp__playwright__browser_close" }] },
      });
    expect(
      lastPlaywrightUse([
        use("2026-12-04T09:00:00Z", "mcp__playwright__browser_navigate"),
        use("2026-12-04T09:10:00Z", "Bash"),
        text("2026-12-04T09:20:00Z"),
        '{"type":"assist',
        "",
      ]),
    ).toBe(Date.parse("2026-12-04T09:00:00Z"));
    expect(lastPlaywrightUse([text("2026-12-04T09:20:00Z")])).toBeUndefined();
  });
});

describe("設定と指示書", () => {
  const s = settings();

  it("画面確認で使う移動・入力・クリック・終了は確認なしで通し、スナップショットと画像の Read は塞ぐ", () => {
    for (const tool of ["resize", "navigate", "find", "evaluate", "fill_form", "type", "click", "close"]) {
      expect(s.permissions.allow).toContain(`mcp__playwright__browser_${tool}`);
    }
    expect(s.permissions.deny).toEqual(
      expect.arrayContaining(["Read(/screenshots/**)", "Read(/**/.playwright-mcp/**)"]),
    );
  });

  it("プラグイン版の Playwright を切る", () => {
    expect(s.enabledPlugins?.["playwright@claude-plugins-official"]).toBe(false);
  });

  it("PreToolUse は Playwright の道具でも流れ、Stop は stop.ts を流す", () => {
    const pre = s.hooks["PreToolUse"]?.find((h) => h.hooks.some((x) => x.command.includes("pre-tool-use.ts")));
    expect(pre && new RegExp(`^(${pre.matcher})$`).test("mcp__playwright__browser_navigate")).toBe(true);
    expect(s.hooks["Stop"]?.flatMap((h) => h.hooks.map((x) => x.command)).some((c) => c.includes("stop.ts"))).toBe(
      true,
    );
  });

  it("画像と MCP の出力の置き場は gitignore", () => {
    expect(read(".gitignore")).toMatch(/^\/screenshots\/$/m);
    expect(read(".gitignore")).toMatch(/^\.playwright-mcp\/$/m);
  });

  it("毎ターン読まれる指示書に、手順書・閉じ方・掃除口・画像をコミットしないが書いてある", () => {
    const claudeMd = read("CLAUDE.md");
    for (const word of ["skill `verify-ui`", "`browser_close`", "`pnpm mcp:reap --browsers`", "絶対にコミットしない"])
      expect(claudeMd, word).toContain(word);
  });

  it("手順書の description に依頼の言い回しがあり、スマホの幅は PR テンプレートと揃う", () => {
    const skill = read(".claude/skills/verify-ui/SKILL.md");
    for (const word of ["画面で確認して", "デバッグして", "スクショを見せて", "localhost の URL をください"])
      expect(skill, word).toContain(word);
    const sizes = (t: string) => [...t.matchAll(/(\d{3})×(\d{3})/g)].map((m) => m[0]).sort();
    expect([...new Set(sizes(skill))]).toEqual([...new Set(sizes(read(".github/pull_request_template.md")))]);
  });

  it("package.json に掃除口の入口がある", () => {
    const pkg = read("package.json");
    expect(pkg).toContain('"mcp:reap": "node scripts/mcp-reap.ts"');
  });
});
