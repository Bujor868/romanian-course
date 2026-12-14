#!/usr/bin/env python3
"""把课程项目打包成可直接静态托管的 dist/ 目录。

首屏只带图谱、课次目录和课次元数据；课文栏目、检索索引、教材页文字和
练习答案按需加载。生成后把 dist/ 里的内容发布到静态托管即可。
"""

import gzip
import json
import shutil
from pathlib import Path

from backend.readings import write_browser_bundle

ROOT = Path(__file__).resolve().parent
DIST = ROOT / "dist"
DATA = ROOT / "backend" / "course-data.js"

CORE_KEYS = ("domains", "groups", "topics", "relations", "sources", "materials",
             "tabNames", "volumeNames", "shortcuts", "indexes", "readings")
LESSON_KEYS = ("id", "volume", "number", "start", "title", "texts", "topics", "audio")


def load():
    text = DATA.read_text(encoding="utf-8")
    return json.loads(text[text.index("{"):text.rindex("}") + 1])


def js(name, value):
    return ("globalThis.romanianCourse." + name + " = "
            + json.dumps(value, ensure_ascii=False, separators=(",", ":")) + ";\n")


def write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def main():
    data = load()
    if DIST.exists():
        shutil.rmtree(DIST)
    DIST.mkdir()

    core = {key: data[key] for key in CORE_KEYS}
    core["indexes"] = {key: value for key, value in data["indexes"].items() if key != "glossaries"}
    core["lessons"] = {key: {field: lesson[field] for field in LESSON_KEYS if field in lesson}
                       for key, lesson in data["lessons"].items()}
    write(DIST / "backend" / "course-data.js",
          "globalThis.romanianCourse = " + json.dumps(core, ensure_ascii=False, separators=(",", ":")) + ";\n")

    for key, lesson in data["lessons"].items():
        payload = json.dumps({"tabs": lesson.get("tabs", {}), "vocabulary": lesson.get("vocabulary", {})},
                             ensure_ascii=False, separators=(",", ":"))
        write(DIST / "backend" / "lessons" / f"{key}.js",
              "(function () {\n  var lesson = globalThis.romanianCourse.lessons[" + json.dumps(key) + "];\n"
              "  if (!lesson) return;\n  var data = " + payload + ";\n"
              "  lesson.tabs = data.tabs;\n  lesson.vocabulary = data.vocabulary;\n})();\n")

    write(DIST / "backend" / "glossaries.js",
          "globalThis.romanianCourse.indexes.glossaries = "
          + json.dumps(data["indexes"]["glossaries"], ensure_ascii=False, separators=(",", ":")) + ";\n")
    write(DIST / "backend" / "search-index.js", js("searchRecords", data["searchRecords"]))
    write(DIST / "backend" / "book-pages.js", js("bookPages", data["bookPages"]))
    write(DIST / "backend" / "practice.js", js("practiceReferences", data["practiceReferences"]))
    write_browser_bundle(DIST / "backend" / "readings.js")

    for path in ("index.html", "README.md", "robots.txt", ".nojekyll", "backend/course-client.js"):
        source = ROOT / path
        if source.exists():
            (DIST / path).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source, DIST / path)
    shutil.copytree(ROOT / "frontend", DIST / "frontend")

    sizes = {}
    for path in DIST.rglob("*"):
        if path.is_file():
            sizes[path.relative_to(DIST).as_posix()] = path.stat().st_size
    print("dist 已生成：", DIST)
    print(f"首屏文件 {sizes['index.html'] / 1024:.0f} KB + "
          f"样式 {(sizes['frontend/style.css'] + sizes['frontend/app.js'] + sizes['frontend/graph.js']) / 1024:.0f} KB + "
          f"数据 {sizes['backend/course-data.js'] / 1024:.0f} KB")
    first = sizes["index.html"] + sizes["frontend/style.css"] + sizes["frontend/app.js"] + \
        sizes["frontend/graph.js"] + sizes["backend/course-data.js"] + sizes["backend/course-client.js"]
    print(f"首屏合计 {first / 1024:.0f} KB")
    print(f"按需：词表 {sizes['backend/glossaries.js'] / 1024:.0f} KB，"
          f"检索索引 {sizes['backend/search-index.js'] / 1024:.0f} KB，"
          f"教材页文字 {sizes['backend/book-pages.js'] / 1024:.0f} KB，"
          f"练习答案 {sizes['backend/practice.js'] / 1024:.0f} KB，"
          f"{len(data['lessons'])} 个课次文件平均 "
          f"{sum(sizes[p] for p in sizes if p.startswith('backend/lessons/')) / len(data['lessons']) / 1024:.0f} KB")


if __name__ == "__main__":
    main()
