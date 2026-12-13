#!/usr/bin/env python3
"""Verify the checked-in source-linked planning draft; no runtime authorization."""
import json,re,subprocess
from pathlib import Path
plan=Path("PLAN.md")
change=Path("openspec/changes/hsk-ai-shop-discovery")
data=json.loads((change/"decision-traceability.json").read_text())
assert subprocess.check_output(["git","hash-object",str(plan)],text=True).strip()==data["source_plan_blob"],"PLAN changed: explicitly reconcile the source-linked specs before passing"
lines=plan.read_text().splitlines()
ids={m[1]:n for n,s in enumerate(lines,1) if (m:=re.match(r"^(S\d{2}\.\d{2}[a-z]*) — APPROVED",s))}
assert len(ids)==157 and set(ids)==set(data["decisions"])
specs=list((change/"specs").glob("*/spec.md"))
assert len(specs)==18
for id,entry in data["decisions"].items():
    assert entry.get("atomic_requirements"), id
    assert entry["source_line"]==ids[id] and entry["source"].endswith(f"#L{ids[id]}")
    line=lines[ids[id]-1]
    assert entry["source_focus"] in line, id
    assert entry["source_acceptance"] is None or entry["source_acceptance"] in line, id
    spec=(change/"specs"/entry["capability"]/"spec.md").read_text()
    assert spec.count(f"### Requirement: {entry['requirement']}\n")==1,id
    assert entry["source"] in spec,id
    assert f"#### Scenario: {id} " in spec,id
all_text="\n".join(p.read_text() for p in specs)
assert set(re.findall(r"^### Requirement: Decision (S\d{2}\.\d{2}[a-z]*)$",all_text,re.M))==set(ids)
atomic = [title for entry in data["decisions"].values() for title in entry.get("atomic_requirements", [])]
assert len(atomic)==188 and len(set(atomic))==len(atomic)
for id,entry in data["decisions"].items():
    spec=(change/"specs"/entry["capability"]/"spec.md").read_text()
    for title in entry.get("atomic_requirements", []):
        assert title.startswith(id+" "),title
        assert spec.count(f"### Requirement: {title}\n")==1,title
        assert f"#### Scenario: {title} acceptance" in spec,title
assert len(re.findall(r"^### Requirement:",all_text,re.M))==208+len(atomic)
assert "implementation NOT authorized" in lines[2]
assert not re.search(r"^- \[[xX]\]",(change/"tasks.md").read_text(),re.M),"No implementation task can be marked complete in this draft"
print(f"Verified {len(specs)} checked-in capabilities, {208+len(atomic)} requirements, {len(ids)} unique source-linked decisions and {len(atomic)} explicit core contracts. Full semantic review remains OPEN.")
