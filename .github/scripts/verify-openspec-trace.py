#!/usr/bin/env python3
"""Check source identity, unique scoped contracts and retained concrete scenarios.
A structural pass is not independent semantic or runtime acceptance.
"""
import json,re,subprocess
from pathlib import Path
plan=Path("PLAN.md")
change=Path("openspec/changes/hsk-ai-shop-discovery")
data=json.loads((change/"decision-traceability.json").read_text())
assert subprocess.check_output(["git","hash-object",str(plan)],text=True).strip()==data["source_plan_blob"],"PLAN changed: reconcile source contracts explicitly"
lines=plan.read_text().splitlines()
ids={m[1]:n for n,s in enumerate(lines,1) if (m:=re.match(r"^(S\d{2}\.\d{2}[a-z]*) — APPROVED",s))}
assert len(ids)==157 and set(ids)==set(data["decisions"])
specs=list((change/"specs").glob("*/spec.md"))
assert len(specs)==18
blocks={}
for p in specs:
    s=p.read_text()
    for m in re.finditer(r"^### Requirement: ([^\n]+)\n(.*?)(?=^### Requirement: |\Z)",s,re.M|re.S):
        title=m[1]
        assert title not in blocks,title
        assert not title.startswith("Decision "),title
        assert re.search(r"\b(?:MUST|SHALL)\b",m[2].split("#### Scenario:")[0]),title
        blocks[title]=(p.parent.name,m[2])
atomic=[]
boundary=[]
for id,e in data["decisions"].items():
    assert e["source_line"]==ids[id] and e["source"].endswith(f"#L{ids[id]}"),id
    assert data["source_commit"] in e["source"],id
    line=lines[ids[id]-1]
    assert e["source_focus"] in line,id
    assert e["source_acceptance"] is None or e["source_acceptance"] in line,id
    assert e["atomic_requirements"],id
    for title in e["atomic_requirements"]:
        assert title.startswith(id+" "),title
        cap,body=blocks[title]
        assert cap==e["capability"],title
        assert f"#### Scenario: {title} acceptance\n" in body,title
        atomic.append(title)
    if b:=e.get("retained_boundary"):
        assert b["requirement"] in e["atomic_requirements"],id
        assert f"#### Scenario: {b['title']}\n" in blocks[b["requirement"]][1],id
        boundary.append(b["title"])
assert len(atomic)==188 and len(set(atomic))==188
assert len(boundary)==25 and len(set(boundary))==25
assert len(blocks)==239
assert "implementation NOT authorized" in lines[2]
assert not re.search(r"^- \[[xX]\]",(change/"tasks.md").read_text(),re.M)
print(f"Verified {len(specs)} capabilities, {len(blocks)} requirements, {len(ids)} source decisions, {len(atomic)} explicit core contracts and {len(boundary)} retained critical boundary scenarios. Full semantic review remains OPEN.")
