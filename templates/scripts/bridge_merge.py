# Merge the four look sandboxes back into the main bridge folder, by owned files.
# Backs up main first (backup/bridge_<time>/), copies each sandbox's owned files, reports which owned files are
# missing or unchanged. Usage: python scripts/bridge_merge.py [cam,world,char,post]
import os, shutil, sys, time, filecmp

ROOT = os.path.abspath(os.environ.get("SHORT_ROOT") or os.getcwd())
MAIN = os.path.join(ROOT, os.environ.get("SHORT_MAIN", "src/videos/bridge"))
SANDBOX = os.environ.get("SHORT_SANDBOX_PREFIX", "src/videos/bridge_")
OWN = {  # round 2 ownership (round 1: world also owned paint/build, post owned grade)
    "cam": ["story.ts"],
    "world": ["world.ts", "lights.ts", "shade.ts", "grade.ts"],
    "mat": ["paint.ts", "build.ts"],
    "char": ["toon.ts", "cast.ts", "cardshade.ts"],
    "post": ["ink.ts", "Bridge.tsx", "lensblur.ts"],
}
which = sys.argv[1].split(",") if len(sys.argv) > 1 else list(OWN)
if not os.path.isdir(MAIN):
    sys.exit(f"bridge_merge: no main folder at {MAIN} (set SHORT_ROOT / SHORT_MAIN)")
bak = os.path.join(ROOT, "backup", time.strftime("bridge_%Y%m%d_%H%M%S"))
shutil.copytree(MAIN, bak)
print("backup ->", bak)
for box in which:
    src = os.path.join(ROOT, f"{SANDBOX}{box}")
    for f in OWN[box]:
        a, b = os.path.join(src, f), os.path.join(MAIN, f)
        if not os.path.exists(a):
            print(f"  {box}: {f} not in sandbox (skipped)")
            continue
        if os.path.exists(b) and filecmp.cmp(a, b, shallow=False):
            print(f"  {box}: {f} unchanged")
            continue
        shutil.copy2(a, b)
        print(f"  {box}: {f} -> main")
