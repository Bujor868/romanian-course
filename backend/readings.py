"""Build lesson-oriented bundles for the supplementary Romanian reader.

The finished Markdown files stay grouped by skill in the source folder, while
this module cuts them at ``## Lecția N`` / ``## TEST N`` boundaries at build
time.  The generated browser bundle is keyed by lesson and tab, so the website
can show vocabulary, grammar, texts and exercises inside the corresponding
lesson without physically splitting the user's Markdown files.
"""

import json
import re
from pathlib import Path

from .course_markdown import Markdown, clean_search_text

ROOT = Path(__file__).resolve().parents[1]
READING_DIR = ROOT / "补充阅读材料"

LESSON_TAB_ORDER = [
    ("text", "课文"),
    ("vocab", "词汇"),
    ("grammar", "语法"),
    ("practice", "练习"),
    ("communication", "交际用语"),
    ("phonetics", "语音"),
]
LESSON_TAB_NAMES = dict(LESSON_TAB_ORDER)
FILE_PREFIXES = {
    "phonetics": "01",
    "vocab": "02",
    "grammar": "03",
    "text": "04",
    "practice": "05",
    "communication": "06",
}
TEST_EXERCISES_PREFIX = "07"
APPENDIX_PREFIX = "08"
BILINGUAL_TEXT_PREFIX = "09"
BILINGUAL_TEST_PREFIX = "10"

DOC_SPECS: list[tuple[str, str, str, str]] = []


def source_file(prefix: str) -> Path | None:
    if not READING_DIR.is_dir():
        return None
    if re.fullmatch(r"\d{2}", prefix):
        matches = sorted(READING_DIR.glob(f"{prefix}_*.md"))
    else:
        matches = [READING_DIR / f"{prefix}.md"]
    return matches[0] if matches and matches[0].exists() else None


def read_source(path: Path | None) -> str:
    if not path:
        return ""
    return path.read_text(encoding="utf-8-sig")


def first_h1(text: str) -> str:
    for line in text.splitlines():
        match = re.match(r"^#\s+(.+?)\s*$", line.strip())
        if match:
            return match.group(1).strip()
    return ""


def strip_first_h1(text: str) -> str:
    return re.sub(r"\A\s*#\s+.*(?:\n|$)", "", text, count=1).strip() + "\n"


def web_doc_markdown(doc_id: str, text: str) -> str:
    """Remove internal QA-report references from the website guide only.

    The source Markdown files stay untouched; this filtering only affects the
    generated browser bundle and search index.
    """
    if doc_id not in ("guide", "doc-guide"):
        return text

    text = re.sub(r"。?详见《识别质量抽查报告》。?", "。", text)
    text = re.sub(
        r"^\|\s*`(?:识别质量抽查报告|校对与补全记录)\.md`.*\n?",
        "",
        text,
        flags=re.MULTILINE,
    )
    text = re.sub(r"处理依据见《校对与补全记录》。?", "", text)
    text = re.sub(r"^- 校对分两层：.*\n?", "", text, flags=re.MULTILINE)
    return text


def lesson_number(heading: str) -> int | None:
    match = re.search(r"Lecția\s+0*(\d+)\b", heading, re.IGNORECASE)
    return int(match.group(1)) if match else None


def test_number(heading: str) -> int | None:
    match = re.search(r"\bTEST\s+0*(\d+)\b", heading, re.IGNORECASE)
    return int(match.group(1)) if match else None


def clean_repeated_heading(body: str, number: int, kind: str) -> str:
    """Remove running page headings repeated inside a extracted section."""
    pattern = re.compile(
        rf"^#{{1,6}}\s+.*(?:Lecția|TEST)\s+0*{number}\b.*$",
        re.IGNORECASE,
    )
    lines = [line for line in body.splitlines() if not pattern.match(line.strip())]
    return "\n".join(lines).strip() + "\n"


def parse_h2_sections(text: str, kind: str) -> dict[int, dict[str, str]]:
    """Return ``{number: {heading, body}}`` for level-two lesson/test blocks."""
    sections: dict[int, dict[str, str]] = {}
    current: int | None = None
    heading = ""
    buffer: list[str] = []

    def flush() -> None:
        nonlocal current, heading, buffer
        if current is None:
            buffer = []
            return
        body = "\n".join(buffer).strip() + "\n"
        body = clean_repeated_heading(body, current, kind)
        # A repeated h2 for the same lesson can occur after a page break.
        # Merge it instead of overwriting the first block.
        if current in sections:
            sections[current]["body"] += "\n" + body
        else:
            sections[current] = {"heading": heading, "body": body}
        current = None
        heading = ""
        buffer = []

    for line in text.splitlines():
        match = re.match(r"^##\s+(.+?)\s*$", line)
        if match:
            candidate_heading = match.group(1).strip()
            number = (lesson_number(candidate_heading) if kind == "lesson"
                      else test_number(candidate_heading))
            if number is not None:
                flush()
                heading = candidate_heading
                current = number
                continue
            # Unrecognized h2 blocks (newspaper article titles, exercise
            # subsections, etc.) are content inside the current lesson/test.
            if current is not None:
                buffer.append(line)
            continue
        if current is not None:
            buffer.append(line)
    flush()
    return sections


def visible_content(markdown: str) -> bool:
    without_comments = re.sub(r"<!--.*?-->", "", markdown, flags=re.DOTALL)
    without_headings = re.sub(r"^#{1,6}\s+.*$", "", without_comments, flags=re.MULTILINE)
    compact = re.sub(r"[\s|#>*`~\-:：.。,，()（）\[\]]+", "", without_headings)
    return bool(compact)


def lesson_titles() -> dict[int, dict[str, str]]:
    titles: dict[int, dict[str, str]] = {}

    grammar = parse_h2_sections(read_source(source_file(FILE_PREFIXES["grammar"])), "lesson")
    bilingual = parse_h2_sections(read_source(source_file(BILINGUAL_TEXT_PREFIX)), "lesson")

    def put(number: int, ro: str = "", zh: str = "") -> None:
        item = titles.setdefault(number, {"roTitle": "", "zhTitle": ""})
        if ro and not item["roTitle"]:
            item["roTitle"] = ro
        if zh and not item["zhTitle"]:
            item["zhTitle"] = zh

    for number, section in grammar.items():
        put(number, ro_title_from_heading(section["heading"]))
    for number, section in bilingual.items():
        put(
            number,
            ro_title_from_heading(section["heading"]),
            zh_title_from_heading(section["heading"]),
        )
    return titles


def ro_title_from_heading(heading: str) -> str:
    left = re.split(r"[｜|]", heading, maxsplit=1)[0]
    title = re.sub(r"^\s*Lecția\s+\d+\s*[—–-]?\s*", "", left, flags=re.IGNORECASE)
    return title.strip(" —–-｜|")


def zh_title_from_heading(heading: str) -> str:
    right = heading.split("｜", 1)[1] if "｜" in heading else ""
    if not right and "|" in heading:
        right = heading.split("|", 1)[1]
    match = re.search(r"第\s*\d+\s*课\s*[—–-]?\s*(.+)$", right.strip())
    return (match.group(1) if match else right).strip(" —–-")


def lesson_numbers() -> list[int]:
    numbers = set(lesson_titles())
    for prefix in FILE_PREFIXES.values():
        numbers.update(parse_h2_sections(read_source(source_file(prefix)), "lesson"))
    return sorted(numbers)


def test_numbers() -> list[int]:
    numbers = set()
    for prefix in (TEST_EXERCISES_PREFIX, BILINGUAL_TEST_PREFIX):
        numbers.update(parse_h2_sections(read_source(source_file(prefix)), "test"))
    return sorted(numbers)


def render_markdown(path: Path, markdown: str) -> str:
    renderer = Markdown(path, ROOT, {}, {}, lesson="supplementary-reading", tab="reading")
    return renderer.render(markdown)


def lesson_bundle() -> tuple[list[dict], dict[str, dict]]:
    bundle: dict[str, dict] = {}
    lessons: list[dict] = []
    titles = lesson_titles()

    parsed: dict[str, dict[int, dict[str, str]]] = {}
    for tab, prefix in FILE_PREFIXES.items():
        path = source_file(prefix)
        parsed[tab] = parse_h2_sections(read_source(path), "lesson") if path else {}

    bilingual_path = source_file(BILINGUAL_TEXT_PREFIX)
    bilingual = parse_h2_sections(read_source(bilingual_path), "lesson") if bilingual_path else {}

    for number in lesson_numbers():
        number_key = f"{number:02d}"
        tabs: list[str] = []
        has_original = False
        has_bilingual = False

        original = parsed["text"].get(number)
        translated = bilingual.get(number)
        if original and visible_content(original["body"]):
            has_original = True
            bundle[f"lesson-{number_key}-text"] = {
                "title": f"第{number}课 · 课文原文",
                "html": render_markdown(source_file(FILE_PREFIXES["text"]), original["body"]),
            }
        if translated and visible_content(translated["body"]):
            has_bilingual = True
            bundle[f"lesson-{number_key}-text-zh"] = {
                "title": f"第{number}课 · 罗中对照",
                "html": render_markdown(bilingual_path, translated["body"]),
            }
        if has_original or has_bilingual:
            tabs.append("text")

        for tab in ("vocab", "grammar", "practice", "communication", "phonetics"):
            section = parsed[tab].get(number)
            if section and visible_content(section["body"]):
                tabs.append(tab)
                path = source_file(FILE_PREFIXES[tab])
                bundle[f"lesson-{number_key}-{tab}"] = {
                    "title": f"第{number}课 · {LESSON_TAB_NAMES[tab]}",
                    "html": render_markdown(path, section["body"]),
                }

        title = titles.get(number, {})
        lessons.append({
            "number": number,
            "id": f"lesson-{number_key}",
            "roTitle": title.get("roTitle", ""),
            "zhTitle": title.get("zhTitle", ""),
            "tabs": tabs,
            "hasOriginal": has_original,
            "hasBilingual": has_bilingual,
        })
    return lessons, bundle


def test_bundle() -> tuple[list[dict], dict[str, dict]]:
    bundle: dict[str, dict] = {}
    tests: list[dict] = []
    exercise_path = source_file(TEST_EXERCISES_PREFIX)
    reading_path = source_file(BILINGUAL_TEST_PREFIX)
    exercises = parse_h2_sections(read_source(exercise_path), "test") if exercise_path else {}
    readings = parse_h2_sections(read_source(reading_path), "test") if reading_path else {}

    for number in test_numbers():
        number_key = f"{number:02d}"
        tabs = []
        exercise = exercises.get(number)
        reading = readings.get(number)
        if exercise and visible_content(exercise["body"]):
            tabs.append("exercises")
            bundle[f"test-{number_key}-exercises"] = {
                "title": f"测试 {number} · 试题",
                "html": render_markdown(exercise_path, exercise["body"]),
            }
        if reading and visible_content(reading["body"]):
            tabs.append("reading")
            bundle[f"test-{number_key}-reading"] = {
                "title": f"测试 {number} · 阅读对照",
                "html": render_markdown(reading_path, reading["body"]),
            }
        if tabs:
            tests.append({"number": number, "id": f"test-{number_key}", "tabs": tabs})
    return tests, bundle


def doc_bundle() -> tuple[list[dict], dict[str, dict]]:
    bundle: dict[str, dict] = {}
    docs: list[dict] = []
    for doc_id, prefix, fallback_title, group in DOC_SPECS:
        path = source_file(prefix)
        if not path:
            continue
        text = path.read_text(encoding="utf-8-sig")
        title = first_h1(text) or fallback_title
        body = strip_first_h1(web_doc_markdown(doc_id, text))
        docs.append({"id": f"doc-{doc_id}", "title": title, "group": group, "file": path.name})
        bundle[f"doc-{doc_id}"] = {
            "title": title,
            "group": group,
            "html": render_markdown(path, body),
        }
    return docs, bundle


def reading_catalog() -> dict:
    lessons, lesson_pages = lesson_bundle()
    tests, test_pages = test_bundle()
    docs, doc_pages = doc_bundle()
    return {
        "lessons": lessons,
        "tests": tests,
        "docs": docs,
        "groups": ["补充教材课次", "高级测试"],
        "_pages": {**lesson_pages, **test_pages, **doc_pages},
    }


def reading_index() -> dict:
    catalog = reading_catalog()
    catalog.pop("_pages", None)
    return catalog


def reading_bundle() -> dict[str, dict]:
    return reading_catalog()["_pages"]


def reading_search_records() -> list[dict]:
    catalog = reading_catalog()
    records: list[dict] = []

    def add(title: str, subtitle: str, url: str, label: str, markdown: str) -> None:
        records.append({
            "kind": "补充阅读",
            "title": title,
            "subtitle": subtitle,
            "url": url,
            "label": label,
            "body": clean_search_text(markdown),
            "color": "#b3dfd3",
        })

    for lesson in catalog["lessons"]:
        n = lesson["number"]
        nkey = f"{n:02d}"
        title_zh = lesson["zhTitle"] or f"第{n}课"
        subtitle = lesson["roTitle"]
        label = f"补充阅读 第{n}课 {title_zh} {subtitle}"
        for tab in lesson["tabs"]:
            if tab == "text":
                if lesson["hasBilingual"]:
                    body = _section_raw(FILE_PREFIXES["text"], "lesson", n)
                    bilingual = _section_raw(BILINGUAL_TEXT_PREFIX, "lesson", n)
                    add(f"补充阅读 · 第{n}课 · 课文对照", title_zh,
                        f"#reading-lesson/{n}?tab=text&mode=bilingual", label, bilingual or body)
                if lesson["hasOriginal"]:
                    body = _section_raw(FILE_PREFIXES["text"], "lesson", n)
                    add(f"补充阅读 · 第{n}课 · 课文原文", subtitle or title_zh,
                        f"#reading-lesson/{n}?tab=text&mode=ro", label, body)
            else:
                body = _section_raw(FILE_PREFIXES[tab], "lesson", n)
                add(f"补充阅读 · 第{n}课 · {LESSON_TAB_NAMES[tab]}", title_zh,
                    f"#reading-lesson/{n}?tab={tab}", label, body)

    for test in catalog["tests"]:
        n = test["number"]
        for tab, prefix, label_name in (
            ("exercises", TEST_EXERCISES_PREFIX, "试题"),
            ("reading", BILINGUAL_TEST_PREFIX, "阅读对照"),
        ):
            if tab in test["tabs"]:
                body = _section_raw(prefix, "test", n)
                add(f"补充阅读 · 测试 {n} · {label_name}", "Teste pentru avansați",
                    f"#reading-test/{n}?tab={tab}", f"高级测试 TEST {n} {label_name}", body)

    for doc in catalog["docs"]:
        path = next((p for p in READING_DIR.glob("*.md") if p.name == doc["file"]), None)
        body = path.read_text(encoding="utf-8-sig") if path else ""
        body = web_doc_markdown(doc["id"], body)
        add(doc["title"], doc["group"], f'#reading-doc/{doc["id"]}', doc["title"], body)

    return records


def _section_raw(prefix: str, kind: str, number: int) -> str:
    path = source_file(prefix)
    if not path:
        return ""
    sections = parse_h2_sections(read_source(path), kind)
    return sections.get(number, {}).get("body", "")


def write_browser_bundle(destination: Path) -> None:
    destination.parent.mkdir(parents=True, exist_ok=True)
    payload = (
        "globalThis.romanianCourse.readingPages = "
        + json.dumps(reading_bundle(), ensure_ascii=False, separators=(",", ":"))
        + ";\n"
    )
    destination.write_text(payload, encoding="utf-8")
