#!/usr/bin/env python3
"""Validate the Shop execution map or print one scoped OpenSpec step. Python 3.10+."""
import argparse
import hashlib
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CHANGE = ROOT / "openspec/changes/hsk-ai-shop-discovery"
# Number of boards per family in HSK_AI_SHOP_ALL_SCREENS_v1.165.md.
BOARDS = {"C": [1, 3, 2, 2, 4, 3, 3, 4, 3, 4, 2, 1, 2, 6, 5],
          "A": [2, 4, 3, 3, 1, 5, 4], "B": [3], "H": [4], "Q": [2, 3]}
EXPECTED = {f"{prefix}{family:02}.{board}" for prefix, counts in BOARDS.items()
            for family, size in enumerate(counts, 1) for board in range(1, size + 1)}
SCREEN = re.compile(r"\b[ACBQH]\d{2}\.\d+\b")


def require(ok, detail):
    if not ok:
        raise SystemExit(f"Shop tasks: {detail}")


def read_specs():
    specs = {}
    for path in sorted((CHANGE / "specs").glob("*/spec.md")):
        raw = path.read_text(encoding="utf-8")
        for match in re.finditer(r"^### Requirement: (.+?)\n(.*?)(?=^### Requirement: |\Z)",
                                 raw, re.M | re.S):
            location = (path.relative_to(CHANGE).as_posix(), raw.count("\n", 0, match.start()) + 1)
            specs[location] = (match[1], match[2].strip())
    return specs


ROUTES = {"catalog", "custom", "laklak", "organic"}
COMMERCIAL = {"placements", "campaigns", "units", "milestones", "finance"}
FEATURES = {"agents", "qr", "feedback", "reports", "buyout", "p7"}


def ordered_path(steps, goal, selected):
    pending = [goal]
    needed = set()
    while pending:
        key = pending.pop()
        if key not in needed:
            needed.add(key)
            pending.extend(steps[key]["deps"])
            pending.extend(d for flag, d in steps[key]["options"].items() if flag in selected)
    return [k for k in steps if k in needed]


def read_steps(specs, trace, plan):
    lines = (CHANGE / "tasks.md").read_text(encoding="utf-8").splitlines()
    register = (CHANGE / "open-decisions-register.md").read_text(encoding="utf-8")
    gates = set(re.findall(r"^\| (G[0-9/-]+(?:G\d+)?) ", register, re.M))
    url = "https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/" + trace["source_commit"] + "/PLAN.md"
    steps, covered, boards = {}, set(), set()
    group = number = 0
    for i, line in enumerate(lines):
        if m := re.fullmatch(r"## (\d+)\. P\d+ — .+", line):
            group += 1
            require(group == int(m[1]) and i + 4 < len(lines), f"group at line {i+1}")
            heading, gate, recovery = line[3:], lines[i+2], lines[i+4]
            ids = gate.removeprefix("Applicable gates: ").split()
            require(ids and set(ids) <= gates, f"{heading} has unknown gates {set(ids)-gates}")
            require(re.fullmatch(r"Recovery: \S.*", recovery), f"missing recovery in {heading}")
            number = 0
        if not line.startswith("- ["):
            continue
        number += 1
        key = f"{group}.{number}"
        row = re.fullmatch(r"- \[([xX ])\] (\d+\.\d+) (\S.*) \*\*Check\*\* — (\S.*)", line)
        require(group and row and row[2] == key and i + 3 < len(lines), f"expected {key} at line {i+1}")
        after = re.fullmatch(r"  - After: (.+) · Target: \x60([^\x60]+)\x60", lines[i+1])
        require(after and after[2].strip(), f"{key} target")
        deps, options = [], {}
        for item in after[1].split() if after[1] != "-" else []:
            flag, sep, dep = item.partition("=")
            if sep:
                require(flag in ROUTES | COMMERCIAL | FEATURES and flag not in options and dep in steps,
                        f"{key} unknown or duplicate condition {item}")
                options[flag] = dep
            else:
                deps.append(item)
        require(len(set(deps)) == len(deps) and set(deps) <= steps.keys(), f"{key} invalid dependencies {deps}")
        require(bool(deps) == (key != "1.1"), f"{key} disconnected")
        parents = set(deps).union(*(steps[d]["parents"] for d in deps))
        if group > 1:
            require("1.8" in parents, f"{key} bypasses scope approval")
        refs = []
        for title, path, n in re.findall(r"\[([^\]]+)\]\((specs/[\w-]+/spec\.md)#L(\d+)\)", lines[i+2]):
            loc = (path, int(n))
            require(loc in specs and specs[loc][0] == title, f"{key} stale reference {title} at {loc}")
            refs.append(loc)
        require(refs and len(refs) == len(set(refs)) == lines[i+2].count("]("), f"{key} spec links")
        covered.update(refs)
        ranges = []
        for label, target, a, b in re.findall(r"\[L([\d-]+)\]\(([^#]+)#L(\d+)(?:-L(\d+))?\)", lines[i+3]):
            require(target == url and label == a + ("-" + b if b else "") and
                    1 <= int(a) <= int(b or a) <= len(plan), f"{key} stale PLAN link {label}")
            ranges.append((int(a), int(b or a)))
        require(ranges and len(ranges) == lines[i+3].count("]("), f"{key} PLAN links")
        boards.update(SCREEN.findall(line))
        steps[key] = dict(line=line, done=row[1] != " ", heading=heading, gate=gate,
                          recovery=recovery, target=after[2], deps=deps, options=options, parents=parents,
                          refs=refs, ranges=ranges, index=i+1)
    require(group == 19 and len(steps) == 116, "expected 19 groups and 116 steps")
    require(specs.keys() == covered, f"unassigned specs {specs.keys()-covered}")
    require(boards == EXPECTED, f"missing boards {EXPECTED-boards}, unknown boards {boards-EXPECTED}")
    require({f"7.{n}" for n in range(1, 17)} <= steps["7.17"]["parents"], "incomplete shared account path")
    marketplace = {int(k.split(".")[0]) for k in steps["17.3"]["parents"]}
    require(not marketplace & {7, 8, 9, 11, 12, 15}, f"LakLak depends on direct checkout or automation {marketplace}")
    require({"17.5", "7.17"} <= steps["18.1"]["parents"], "premature commercial bridge")
    require("17.5" in steps["19.1"]["parents"], "missing release evidence step")
    for route, gate in zip(("catalog", "custom", "laklak", "organic"), ("17.1", "17.2", "17.3", "17.4")):
        path = set(ordered_path(steps, "19.2", {route}))
        require(path & {"17.1", "17.2", "17.3", "17.4"} == {gate} and "18.1" not in path, f"{route} scope")
        if route in ("catalog", "custom"):
            expected = {"12.2"} if route == "catalog" else {"6.5", "9.2", "12.3"}
            require(path & {"12.2", "6.5", "9.2", "12.3"} == expected and "7.17" in path, f"{route} settlement")
    all_ids = set(ordered_path(steps, "19.2", ROUTES | FEATURES | COMMERCIAL))
    require(all_ids == steps.keys(), f"orphan steps {steps.keys()-all_ids}")
    return steps


def show(key, steps, specs, trace, plan, include_source, selected, path_only):
    require(key in steps, f"unknown step {key}")
    t = steps[key]
    require(selected <= ROUTES | FEATURES | COMMERCIAL, "unknown scope, see design.md#release-selection")
    require("buyout" not in selected or "custom" in selected, "buyout requires custom")
    require(not selected & COMMERCIAL or "p7" in selected, "commercial features require p7")
    if path_only:
        if key in {"17.5", "19.1", "19.2"} or key.startswith("18."):
            require(selected & ROUTES, "choose the actual route(s) with --scope")
        if key.startswith("18.") or "p7" in selected:
            require(selected & (ROUTES - {"organic"}), "select a standalone commerce scope for P7")
        for gate, route in zip(("17.1", "17.2", "17.3", "17.4"), ("catalog", "custom", "laklak", "organic")):
            if key == gate:
                selected.add(route)
        if key in {"9.5", "12.4"} or {"9.5", "12.4"} & t["parents"]:
            require(selected & {"catalog", "custom"}, "specify catalog or custom for the direct checkout")
        print("Planning only. Confirm scope, options and real evidence independently. Scope:", sorted(selected))
        print("See design.md#release-selection and open-decisions-register.md before starting.")
        for k in ordered_path(steps, key, selected):
            print(steps[k]["line"].split(" **Check**")[0])
        return
    print(t["heading"], f"· tasks.md L{t['index']}")
    print("Planning only. Check scope, design, signoff and applicable evidence in open-decisions-register.md.")
    print("HSK/ means the separate HSK-AI-Bot checkout. Confirm actual paths on both heads.")
    print(t["gate"], t["recovery"], sep="\n")
    print("After:", ", ".join(d + (" checked" if steps[d]["done"] else " open") for d in t["deps"]) or "none")
    for flag, dep in t["options"].items():
        print(f"If {flag}: {dep}", "checked" if steps[dep]["done"] else "open")
    if key.startswith("2."):
        print("Read design.md#first-local-test-cases for the proposed fixture, commands and expected result.")
    print(t["line"], "\nTarget:", t["target"])
    if int(key.split(".")[0]) >= 17:
        print("See design.md#release-selection. 17.5 needs selected 17.1–4 walkthroughs and enabled evidence.")
        print("18.1 needs verified commerce. 18.7 includes enabled 18.2–6. Include 18.7 in 19.1 for P7.")
    print("Evidence: record tests, scope, SHA, environment, result, review and recovery per design.md#evidence.")
    sources = {title: row["source_line"] for row in trace["decisions"].values() for title in row["atomic_requirements"]}
    ranges = set(t["ranges"])
    for loc in t["refs"]:
        title, body = specs[loc]
        print(f"\n{loc[0]}#L{loc[1]} · {title}\n{body}")
        if title in sources:
            n = sources[title]
            ranges.add((n, n))
    print("\nPLAN.md", trace["source_commit"], "·", ", ".join(f"L{a}-L{b}" if a != b else f"L{a}" for a,b in sorted(ranges)))
    if include_source:
        for n in sorted({i for a,b in ranges for i in range(a,b+1)}):
            print(f"{n} {plan[n-1]}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("step", nargs="?", help="stable ID, e.g. 2.1")
    parser.add_argument("--check", action="store_true", help="validate every task and link")
    parser.add_argument("--source", action="store_true", help="include referenced PLAN lines")
    parser.add_argument("--apply", type=Path, help="compare official OpenSpec instructions apply JSON")
    parser.add_argument("--path", action="store_true", help="list ordered prerequisites including the selected step")
    parser.add_argument("--scope", default="", help="comma-separated scope and feature keys from design.md")
    args = parser.parse_args()
    if args.scope and not args.path:
        parser.error("use --scope with --path")
    if args.path and not args.step:
        parser.error("--path needs a step ID")
    if not args.step and not args.check:
        parser.error("choose --check or a step ID")
    trace = json.loads((CHANGE / "decision-traceability.json").read_text(encoding="utf-8"))
    raw = (ROOT / "PLAN.md").read_bytes().replace(b"\r\n", b"\n")
    digest = hashlib.sha1(f"blob {len(raw)}\0".encode() + raw).hexdigest()
    require(digest == trace["source_plan_blob"], "PLAN.md differs from the reviewed source")
    plan = raw.decode("utf-8").splitlines()
    specs = read_specs()
    steps = read_steps(specs, trace, plan)
    if args.apply:
        data = json.loads(args.apply.read_text(encoding="utf-8"))
        require(data["changeName"] == CHANGE.name and
                [(item["description"].split()[0], item["done"]) for item in data["tasks"]] ==
                [(k, t["done"]) for k, t in steps.items()], "CLI task IDs, order or status differ")
    if args.check:
        scenarios = sum(len(re.findall(r"^#### Scenario:", body, re.M)) for _, body in specs.values())
        print(f"Verified {len(steps)} steps, {len(specs)} linked requirements, {scenarios} scenarios, {len(EXPECTED)} screen IDs.")
    if args.step:
        show(args.step, steps, specs, trace, plan, args.source, set(filter(None, args.scope.split(","))), args.path)


if __name__ == "__main__":
    main()
