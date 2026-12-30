// Puts dist-pages on the gh-pages branch, which GitHub Pages serves. The working copy is left alone.  npm run deploy
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const site = resolve("dist-pages"), repo = resolve(".git"), tmp = mkdtempSync(join(tmpdir(), "pages-"));
const git = (args, o = {}) => execFileSync("git", args, { encoding: "utf8", cwd: site, stdio: ["ignore", "pipe", o.quiet ? "ignore" : "inherit"], env: { ...process.env, GIT_DIR: repo, GIT_WORK_TREE: site, GIT_INDEX_FILE: join(tmp, "index") } }).trim();
const tryGit = (args) => { try { return git(args, { quiet: true }); } catch { return ""; } };
try {
  writeFileSync(join(site, ".nojekyll"), "");   // serve the files as they are
  tryGit(["fetch", "origin", "gh-pages"]);
  const last = tryGit(["rev-parse", "--verify", "refs/remotes/origin/gh-pages"]);
  git(["add", "--all", "--force", "."]);
  const tree = git(["write-tree"]), from = git(["rev-parse", "--short", "HEAD"]);
  if (last && tree === git(["rev-parse", `${last}^{tree}`])) console.log("The site is already up to date");
  else {
    const commit = git(["commit-tree", tree, ...(last ? ["-p", last] : []), "-m", `Publish ${from}`]);
    git(["push", "origin", `${commit}:refs/heads/gh-pages`]);
    console.log(`Published ${from} to gh-pages`);
  }
} finally { rmSync(tmp, { recursive: true, force: true }); }
