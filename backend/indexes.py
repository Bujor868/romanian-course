"""Derive the relational and text indexes shared by the course views."""

import re
from unicodedata import category, normalize

from .readings import reading_search_records

SEPARATORS = re.compile(r"""[’‘'"“”。，、.,!?！？·:：/()（）–—-]""")
APPENDICES = {
    1: {"vocabulary": [321, 338], "songs": [[319, "La mulți ani!"], [319, "Bună dimineața la Moș Ajun"], [320, "O, brad frumos!"]]},
    2: {"vocabulary": [422, 448], "songs": [[418, "Așa beau oamenii buni"], [419, "La oglindă"], [420, "Radu mamii, Radule"]]},
}
DEFAULT_COLOR = "#e6cc94"


def plain(value):
    bare = "".join(letter for letter in normalize("NFD", value.lower())
                   if not category(letter).startswith("M"))
    return " ".join(SEPARATORS.sub(" ", bare).split())


def course_indexes(data):
    topics = data["topics"]
    lessons = data["lessons"]
    neighbors = {key: [] for key in topics}
    for relation in data["relations"]:
        left, right, label = (relation[key] for key in ("left", "right", "label"))
        neighbors[left].append({"key": right, "label": label})
        neighbors[right].append({"key": left, "label": label})
    for values in neighbors.values():
        values.sort(key=lambda item: item["label"] == "相关复习")
    examples = {key: [] for key in lessons}
    glossaries = {volume: [] for volume in data["volumeNames"]}
    for topic in topics.values():
        for reference in topic["lessons"]:
            if reference.get("example"):
                examples[reference["lesson"]].append({
                    "id": topic["id"], "page": reference["page"], "label": reference["label"],
                })
    for lesson in lessons.values():
        glossaries[lesson["volume"]].extend(
            {**entry, "lessonId": lesson["id"], "number": lesson["number"]}
            for entry in lesson.get("vocabulary", {}).values()
        )
    return {"neighbors": neighbors, "examples": examples, "glossaries": glossaries, "appendices": APPENDICES}


def search_records(data):
    records = []

    def add(kind, title, subtitle, url, label="", structure="", body="", color=DEFAULT_COLOR, **page):
        records.append({
            "kind": kind, "title": title, "subtitle": subtitle, "url": url, "color": color, **page,
            "key": plain(title), "label": plain(label or title),
            "structure": plain(structure), "body": plain(body),
        })

    for domain in data["domains"]:
        add("语法分支", domain["name"], domain["romanian"], f'#domain/{domain["id"]}',
            f'{domain["name"]} {domain["romanian"]}', color=domain["color"])
    colors = {group["id"]: group["color"] for group in data["groups"]}
    for topic in data["topics"].values():
        lesson_labels = " ".join(item["label"] for item in topic["lessons"])
        contents = " ".join([topic["note"], topic["example"], topic["meaning"], topic.get("tip", ""),
                             topic.get("exampleBank", {}).get("search", "")])
        add("知识点", topic["zh"], topic["ro"], f'#topic/{topic["id"]}',
            f'{topic["zh"]} {topic["ro"]} {topic["en"]} {lesson_labels}',
            topic["pattern"], contents, colors[topic["group"]])
    names = data["volumeNames"]
    for lesson in data["lessons"].values():
        book, number, title, lesson_id = names[lesson["volume"]], lesson["number"], lesson["title"], lesson["id"]
        label = f"第{number}课"
        texts = " ".join(lesson["texts"])
        add("课次", f"{book} · {label} {title}", " · ".join(lesson["texts"]), f"#lesson/{lesson_id}",
            f"{book} {label} {book}{label} {title} {texts} {lesson_id} lecția {number}",
            body=" ".join(item["label"] for item in lesson["topics"]))
        for tab, material in lesson["tabs"].items():
            kind = data["tabNames"][tab]
            add(kind, f"{book} · {label} · {kind}", lesson["texts"][0], f"#lesson/{lesson_id}?tab={tab}",
                f"{book} {label} {book}{label} {title} {texts} {kind}", body=material["search"])
    for volume, pages in data["bookPages"].items():
        for page, entry in pages.items():
            content = entry.get("text")
            if content:
                short_text = content if len(content) <= 77 else content[:77] + "…"
                add("补录文字", f"{names[volume]} · 教材第 {page} 页", short_text, f"#lessons/{volume}",
                    f"{names[volume]} 第 {page} 页", body=content, volume=volume, page=page)
    for document in reading_search_records():
        add(document["kind"], document["title"], document["subtitle"], document["url"],
            document["label"], body=document["body"], color=document.get("color", DEFAULT_COLOR))
    return records


def search(records, term):
    query = plain(term)
    terms = query.split()
    if not terms:
        return {"total": 0, "hits": []}
    hits = []
    for record in records:
        label, structure, body = (record[key] for key in ("label", "structure", "body"))
        if all(word in label or word in structure or word in body for word in terms):
            rank = (30 * (record["key"] == query) + 15 * (query in label) +
                    7 * (query in structure) + 2 * (query in body))
            hits.append((rank, record))
    hits.sort(key=lambda hit: hit[0], reverse=True)
    visible_fields = ("kind", "title", "subtitle", "url", "color", "page", "volume")
    return {"total": len(hits),
            "hits": [{key: record[key] for key in visible_fields if key in record} for _, record in hits[:40]]}
