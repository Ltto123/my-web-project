"""小游戏发布回归：所有 SSH 均为本地替身，不连接服务器。"""
from contextlib import contextmanager
from html.parser import HTMLParser
import importlib.util
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
from types import ModuleType
import unittest
from unittest.mock import Mock, patch


ROOT = Path(__file__).resolve().parents[1]
BEGIN = "# BEGIN ARCADE_QA_EXCLUDES"
END = "# END ARCADE_QA_EXCLUDES"
SLUGS = ("minesweeper", "pelican", "2048", "snake", "breakout", "stack", "tree", "garden", "sand", "sound")
QA_NAMES = (
    "tests/core.test.cjs", "tests/desktop.png", "qa/report.json", "node_modules/fake/index.js",
    "core.test.cjs", "browser.test.js", "test-browser.mjs", "run-browser-tests.cjs",
    "desktop.png", "mobile.png", "tower.png", "preview-desktop.png", "preview-mobile.png",
    "browser-results.json", "resource-results.json", "validation.json", "DELIVERY.md", "HANDOFF.md",
)
KEEP_NAMES = ("textures/grass.png", "levels/level.json", "vendor/LICENSE-example.txt")
SEASON_DYNAMIC_ASSETS = ("fire-soft.webp", "icecream-v3.webp", "meadow-v6.webp")


def load_deployment():
    spec = importlib.util.spec_from_file_location("arcade_deployment_test", ROOT / "deploy_to_aliyun.py")
    module = importlib.util.module_from_spec(spec)
    # 导入只为归档函数；即使机器没装 paramiko，也不需要下载或使用真实连接。
    with patch.dict(sys.modules, {"paramiko": ModuleType("paramiko")}):
        spec.loader.exec_module(module)
    return module


DEPLOY = load_deployment()


class AssetReferences(HTMLParser):
    def __init__(self):
        super().__init__()
        self.urls = []

    def handle_starttag(self, tag, attributes):
        attributes = dict(attributes)
        if tag == "script" and attributes.get("src"):
            self.urls.append(attributes["src"])
        if tag == "img" and attributes.get("src"):
            self.urls.append(attributes["src"])
        if tag == "link" and attributes.get("rel") in ("stylesheet", "icon", "preload", "modulepreload"):
            if attributes.get("href"):
                self.urls.append(attributes["href"])


def runtime_closure(frontend):
    found = set()
    pending = [frontend / "LAB.html", frontend / "BLOG.html"]
    # 互动菜单按需加载的功能与明信片背景。
    pending += [frontend / "playground" / (name + suffix)
                for name in ("physics", "weather", "card", "companions", "extras", "trail")
                for suffix in (".css", ".js")]
    pending += [frontend / "assets" / "seasons" / name
                for name in ("spring-v5.webp", "sea.webp", "autumn-v2.webp", "winter-v2.webp")]
    pending += [frontend / "assets" / "utopia" / "botanical.webp"]
    pending += [frontend / "games" / slug / "index.html" for slug in SLUGS]
    # 场景大图、预览图和挂件图集由脚本载入。校验现有五景，并涵盖后续新增的 WebP。
    tree = frontend / "games" / "tree"
    tree_images = {"charms.webp"} | {
        scene + suffix for scene in ("forest", "berry", "frost", "hearth", "stars")
        for suffix in (".webp", "-mini.webp")
    }
    tree_images.update(f"{scene}-mobile.webp" for scene in ("berry", "frost", "hearth", "stars"))
    pending.extend(tree / name for name in tree_images)
    pending.extend(tree.glob("*.webp"))
    # 这些资源通过季节脚本在运行时拼接 URL，静态 HTML/CSS 引用无法覆盖。
    pending += [frontend / "assets" / "seasons" / name for name in SEASON_DYNAMIC_ASSETS]
    # 声音录音按用户选择才加载，仍是运行依赖；署名必须一起发布。
    pending += [frontend / "games" / "sound" / name for name in ("audio-manifest.json", "CREDITS.md")]
    while pending:
        path = pending.pop().resolve()
        if path in found:
            continue
        if not path.is_relative_to(frontend.resolve()) or not path.is_file():
            raise AssertionError(f"运行依赖缺失或越界：{path}")
        found.add(path)
        if path.suffix not in (".html", ".js", ".mjs", ".css"):
            continue
        source = path.read_text(encoding="utf-8")
        references = []
        if path.suffix == ".html":
            parser = AssetReferences()
            parser.feed(source)
            references += parser.urls
        if path.suffix in (".html", ".js", ".mjs"):
            references += re.findall(r'''(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)['"]([^'"]+)['"]''', source)
        if path.name == "sound-catalog.js":
            references += re.findall(r'''(?:\bsrc|['"]src['"])\s*:\s*['"](audio/[^'"]+)['"]''', source)
        if path.suffix == ".css":
            references += re.findall(r'''url\(\s*['"]?([^)'"\s]+)''', source)
        for reference in references:
            if reference.startswith(("http:", "https:", "//")):
                raise AssertionError(f"游戏意外依赖远程资源：{reference}")
            if reference.startswith(("data:", "#")):
                continue
            reference = reference.split("?")[0].split("#")[0]
            pending.append(frontend / reference[1:] if reference.startswith("/") else path.parent / reference)
    return {"frontend/" + path.relative_to(frontend.resolve()).as_posix() for path in found}


def shell_path(path):
    value = path.resolve().as_posix()
    return "/" + value[0].lower() + value[2:] if os.name == "nt" else value


class ArcadePackagingTests(unittest.TestCase):
    @contextmanager
    def fixture(self):
        temporary_root = ROOT / ".tmp"
        if not temporary_root.resolve().is_relative_to(ROOT):
            raise AssertionError("测试临时目录越出工作区")
        temporary_root.mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(prefix="arcade-packaging-", dir=temporary_root) as directory:
            root = Path(directory)
            shutil.copytree(ROOT / "frontend" / "games", root / "frontend" / "games")
            # 从真实入口递归复制共享依赖；新增主题脚本和图片不再依赖手工夹具清单。
            for name in runtime_closure(ROOT / "frontend"):
                destination = root / name
                destination.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, destination)
            shutil.copyfile(ROOT / ".dockerignore", root / ".dockerignore")
            shutil.copyfile(ROOT / "deploy.sh", root / "deploy.sh")
            (root / "backend").mkdir()
            (root / "backend" / "main.py").write_text("pass\n", encoding="utf-8")
            (root / "requirements.txt").write_text("", encoding="utf-8")
            for slug in SLUGS:
                for name in (*QA_NAMES, *KEEP_NAMES):
                    file = root / "frontend" / "games" / slug / name
                    file.parent.mkdir(parents=True, exist_ok=True)
                    if not file.exists():
                        file.write_bytes(b"packaging fixture\n")
            # 相同名称位于游戏目录之外时，不受游戏 QA 规则影响。
            (root / "frontend" / "desktop.png").write_bytes(b"real frontend asset\n")
            yield root

    def assert_archive(self, root, archive_path):
        with tarfile.open(archive_path) as archive:
            names = {member.name.rstrip("/") for member in archive.getmembers()}
        required = runtime_closure(root / "frontend")
        required.add("frontend/games/pelican/vendor/LICENSE-three.txt")
        required.add("frontend/desktop.png")
        for slug in SLUGS:
            required.update(f"frontend/games/{slug}/{name}" for name in KEEP_NAMES)
            for name in QA_NAMES:
                unwanted = f"frontend/games/{slug}/{name}"
                self.assertFalse(unwanted in names, f"QA 文件进入发布包：{unwanted}")
        self.assertFalse(required - names, f"运行文件被排除：{sorted(required - names)}")
        return names

    def shell_archive(self, root, *arguments):
        git_bash = Path(r"C:\Program Files\Git\bin\bash.exe")
        bash = str(git_bash) if git_bash.exists() else shutil.which("bash")
        if not bash:
            self.skipTest("Bash unavailable")
        bindir = root / "mock-bin"
        bindir.mkdir(exist_ok=True)
        ssh = bindir / "ssh"
        ssh.write_text('''#!/usr/bin/env bash
printf '%s\\n' "${!#}" >> "$ARCADE_SSH_LOG"
case "${!#}" in
  '/opt/blog/.venv/bin/python -') cat > /dev/null ;;
  'mkdir -p /opt/blog/frontend /opt/blog/backend') exit 0 ;;
  'tar -xf - -C /opt/blog') cat > "$ARCADE_ARCHIVE_CAPTURE" ;;
  'systemctl restart blog.service && systemctl is-active --quiet blog.service && curl '*) exit 0 ;;
  *) printf 'Unexpected mocked SSH command\\n' >&2; exit 97 ;;
esac
''', encoding="utf-8", newline="\n")
        ssh.chmod(0o700)
        archive = root / "shell-runtime.tar"
        environment = dict(os.environ, ARCADE_SSH_LOG=shell_path(root / "ssh.log"), ARCADE_ARCHIVE_CAPTURE=shell_path(archive))
        result = subprocess.run(
            [bash, "--noprofile", "--norc", "-c", 'export PATH="$1:/usr/bin:$PATH"; shift; exec bash "$@"',
             "arcade-mock", shell_path(bindir), shell_path(root / "deploy.sh"), *arguments],
            env=environment, capture_output=True, timeout=30,
        )
        return result, archive

    def test_python_archive_excludes_qa_and_keeps_real_runtime_closure(self):
        with self.fixture() as root:
            archive = root / "python-runtime.tar.gz"
            DEPLOY.build_archive(root, archive)
            self.assert_archive(root, archive)

    def test_shell_tar_excludes_qa_and_keeps_real_runtime_closure(self):
        with self.fixture() as root:
            result, archive = self.shell_archive(root)
            self.assertEqual(result.returncode, 0, result.stderr.decode(errors="replace"))
            self.assert_archive(root, archive)

    def test_full_shell_release_keeps_frontend_runtime_and_backend(self):
        with self.fixture() as root:
            result, archive = self.shell_archive(root, "-a")
            self.assertEqual(result.returncode, 0, result.stderr.decode(errors="replace"))
            names = self.assert_archive(root, archive)
            self.assertIn("backend/main.py", names)
            calls = (root / "ssh.log").read_text(encoding="utf-8").splitlines()
            self.assertEqual(calls[0], "/opt/blog/.venv/bin/python -")
            self.assertEqual(calls[2], "tar -xf - -C /opt/blog")
            self.assertTrue(calls[-1].startswith("systemctl restart blog.service &&"))

    def test_docker_rules_are_scoped_and_shared_by_both_archive_paths(self):
        with self.fixture() as root:
            ignore = root / ".dockerignore"
            source = ignore.read_text(encoding="utf-8")
            self.assertEqual(source.count(BEGIN), 1)
            self.assertEqual(source.count(END), 1)
            block = source.split(BEGIN, 1)[1].split(END, 1)[0]
            rules = [line.strip() for line in block.splitlines() if line.strip() and not line.lstrip().startswith("#")]
            self.assertTrue(rules)
            self.assertTrue(all(rule.startswith("frontend/games/") and not rule.startswith("!") for rule in rules))
            extra = root / "frontend" / "games" / "stack" / "extra.qa.txt"
            extra.write_text("test artifact", encoding="utf-8")
            ignore.write_text(source.replace(END, "frontend/games/**/extra.qa.txt\n" + END), encoding="utf-8", newline="\n")
            archive = root / "python-runtime.tar.gz"
            DEPLOY.build_archive(root, archive)
            self.assertNotIn("frontend/games/stack/extra.qa.txt", self.assert_archive(root, archive))
            result, archive = self.shell_archive(root)
            self.assertEqual(result.returncode, 0, result.stderr.decode(errors="replace"))
            self.assertNotIn("frontend/games/stack/extra.qa.txt", self.assert_archive(root, archive))

    def test_invalid_rules_fail_before_any_ssh(self):
        for bad in ("# no block\n", BEGIN + "\n!frontend/games/**/core.js\n" + END + "\n", BEGIN + "\nbackend/*.py\n" + END + "\n"):
            with self.subTest(rules=bad), self.fixture() as root:
                (root / ".dockerignore").write_text(bad, encoding="utf-8", newline="\n")
                result, archive = self.shell_archive(root)
                self.assertNotEqual(result.returncode, 0)
                self.assertFalse((root / "ssh.log").exists(), "错误规则必须在首次 SSH 前终止")
                self.assertFalse(archive.exists())
                connect = Mock(side_effect=AssertionError("must not connect"))
                with patch.object(DEPLOY, "__file__", str(root / "deploy_to_aliyun.py")), patch.object(DEPLOY, "ssh_connect", connect):
                    with self.assertRaises(ValueError):
                        DEPLOY.main()
                connect.assert_not_called()


if __name__ == "__main__":
    unittest.main()
