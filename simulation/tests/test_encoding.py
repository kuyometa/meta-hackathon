"""Issue #70: every text read/write names its encoding.

Windows defaults to cp1252, so ``Path.read_text()`` without ``encoding`` turns the em
dash in module texts into mojibake there (seen on Computer 1). macOS always reports
UTF-8, so the bug cannot be reproduced on Computer 3; this test catches it statically.
"""

import ast
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TEXT_CALLS = {"read_text", "write_text", "open"}


def test_text_io_names_its_encoding():
    offenders = []
    for path in sorted([*ROOT.glob("safetwin_sim/**/*.py"), *ROOT.glob("tests/*.py")]):
        tree = ast.parse(path.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if not isinstance(node, ast.Call):
                continue
            func = node.func
            name = func.attr if isinstance(func, ast.Attribute) else getattr(func, "id", None)
            if name not in TEXT_CALLS:
                continue
            mode = next((a.value for a in node.args[1:2] if isinstance(a, ast.Constant)), "r")
            if name == "open" and "b" in str(mode):
                continue
            if not any(k.arg == "encoding" for k in node.keywords):
                offenders.append(f"{path.relative_to(ROOT)}:{node.lineno} {name}()")
    assert offenders == []
