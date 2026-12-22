"""Adds launcher aliases to a prebuilt manifest, past Android 17's 4,000 limit as 1.74.0 was (#2267).
aliases.py <AndroidManifest.xml> <total>"""
import sys

path, total = sys.argv[1], int(sys.argv[2])
text = open(path, encoding="utf-8").read()
have = text.count("<activity-alias")
extra = "".join(
    f'<activity-alias android:name=".SmokeExtra{n}" android:targetActivity=".MainActivity" '
    'android:enabled="false" android:exported="false"/>\n'
    for n in range(total - have)
)
head, tail = text.rsplit("</application>", 1)
open(path, "w", encoding="utf-8").write(f"{head}{extra}</application>{tail}")
print(f"{have} aliases became {total}")
