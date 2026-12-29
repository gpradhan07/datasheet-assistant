"""Build parts.json, the list of chips that can be added by name: uv run parts.py

The names, descriptions and datasheet links come from the KiCad symbol libraries
(CC BY-SA 4.0). Every link points to a maker or distributor, not to a copy of ours."""

import io
import json
import re
import tarfile
import urllib.request

from common import ROOT

VERSION = "10.0.9"
SOURCE = f"https://gitlab.com/kicad/libraries/kicad-symbols/-/archive/{VERSION}/kicad-symbols-{VERSION}.tar.gz"
PROPERTY = re.compile(r'^\t\t\(property "(\w+)" "((?:[^"\\]|\\.)*)"', re.M)
SKIP = re.compile(r"/(Connector|Mechanical|Graphic|Simulation|power|Jumper|Device|Transformer|Switch|Fuse|Valve)")


def main() -> None:
    with urllib.request.urlopen(SOURCE, timeout=120) as response:
        archive = tarfile.open(fileobj=io.BytesIO(response.read()))
    symbols: dict[tuple, dict] = {}
    parents: dict[tuple, str] = {}
    for member in archive:
        if not member.name.endswith(".kicad_sym") or SKIP.search(member.name):
            continue
        text = archive.extractfile(member).read().decode()
        folder, name = member.name.rsplit("/", 1)
        key = (folder, name.removesuffix(".kicad_sym"))
        symbols[key] = dict(PROPERTY.findall(text))
        if parent := re.search(r'\(extends "([^"]+)"', text):
            parents[key] = parent[1]

    urls: dict[str, int] = {}
    parts = []
    for key, own in symbols.items():
        base = symbols.get((key[0], parents.get(key, "")), {})
        get = lambda field: own.get(field) or base.get(field, "")
        name, url = get("Value"), get("Datasheet").strip()
        if not url.startswith("http") or not re.search(r"\d", name):
            continue
        package = get("Footprint").split(":")[-1].split("_")[0]
        parts.append([name, package, get("Description").replace('\\"', '"')[:140], urls.setdefault(url, len(urls))])
    extra = json.loads((ROOT / "prep" / "extra-parts.json").read_text())
    for part in parts:
        for pattern, url in extra["replace"].items():
            if re.match(pattern, part[0]):
                part[3] = urls.setdefault(url, len(urls))
    names = {name for name, *_ in extra["add"]}
    parts = [p for p in parts if p[0] not in names]
    parts += [[name, package, about, urls.setdefault(url, len(urls))] for name, package, about, url in extra["add"]]
    parts.sort(key=lambda p: p[0].lower())
    lines = ",\n".join(json.dumps(p, ensure_ascii=False, separators=(",", ":")) for p in parts)
    source = f"KiCad symbol libraries {VERSION}, CC BY-SA 4.0, https://gitlab.com/kicad/libraries/kicad-symbols"
    (ROOT / "parts.json").write_text(
        f'{{"source":{json.dumps(source)},\n"urls":{json.dumps(list(urls), indent=0)},\n"parts":[\n{lines}\n]}}\n')
    print(f"{len(parts)} parts, {len(urls)} datasheets")


if __name__ == "__main__":
    main()
