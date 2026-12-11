#!/usr/bin/env bash
set -euo pipefail
archive="${1:?Supply only the locally built candidate archive}"
printf '%s  %s\n' '1f4ee47931f5d38d184550f400db7575ac5bc1b4a0e318ff1b1a1aca5b0b6d3e' "$archive" | sha256sum -c -
python3 - "$archive" <<'PY'
import sys, tarfile, hashlib, json
expected = {
 "package/package.json": "fc5dbc7bbb06c49519b4795d56b698639f08c2909a31885dd53f4e9414080b4d",
 "package/diagnostic.cjs": "50804200361b4f536698a46d304ff736975e1bd9c08a7d92a59cd113ff72c6b6",
 "package/README.md": "2f03accb6c88bef521847d6cd2be19f96faa087328916d9ec1695a8b2091a381",
 "package/LICENSE": "9c8666544b1a3f176a0fad684da274e730aa0aa63aecd4adb3e2e415dd1d26e3"
}
with tarfile.open(sys.argv[1], mode="r:gz") as archive:
 seen = {}
 for m in archive:
  assert m.isfile() and m.name in expected and m.name not in seen and m.size < 65536
  seen[m.name] = archive.extractfile(m).read()
  assert hashlib.sha256(seen[m.name]).hexdigest() == expected[m.name]
 assert set(seen) == set(expected)
 p = json.loads(seen["package/package.json"])
 assert p["name"] == "aeverix-mcp-diagnostic" and p["version"] == "0.0.1-r144.2"
 assert p["mcpName"] == "io.github.mmxb88/aeverix-mcp-diagnostic"
 assert p["bin"] == {"aeverix-mcp-diagnostic": "diagnostic.cjs"}
 for key in ("scripts","dependencies","optionalDependencies","peerDependencies","bundledDependencies","devDependencies"):
  assert key not in p
 print("Verified 4 exact source members; no extraction, execution, upload, OIDC or publishing.")
PY
