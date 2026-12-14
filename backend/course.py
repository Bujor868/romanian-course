"""Read and validate the Markdown course library."""

import json
import re
from pathlib import Path

from .indexes import course_indexes, search_records
from .readings import reading_index
from .course_markdown import (
    BOOK_PAGE_LIMITS, HEADING as MARKDOWN_HEADING, ID, PAGE_REFERENCE, Markdown,
    clean_search_text, heading_ids, table_lines,
)

ROOT = Path(__file__).resolve().parents[1]
CONTENT = ROOT / "content"
GRAMMAR = CONTENT / "grammar"
LESSONS = CONTENT / "lessons"
EXAMPLES = CONTENT / "examples"
VOLUMES = {1: "第一册", 2: "第二册", 3: "第三册", 4: "第四册"}
TAB_NAMES = {
    "text": "课文", "vocabulary": "词汇", "expressions": "搭配与熟语",
    "grammar": "语法", "knowledge": "补充知识", "exercises": "练习", "supplements": "补充阅读",
}
FIELD_NAMES = {
    "罗语": "ro", "英文": "en", "结构": "pattern", "用法": "note", "例句": "example",
    "译文": "meaning", "提示": "tip", "来源": "refs", "关联": "related",
}
REQUIRED_FIELDS = ("ro", "en", "pattern", "note", "example", "meaning")
HEADING = re.compile(rf"^(#{{2,3}}) (.+) \{{#({ID})\}}$")


def require(ok, context, problem):
    if not ok:
        raise ValueError(f"{context} · {problem}")


def read(path):
    return path.read_text(encoding="utf-8-sig")


def json_data(name):
    return json.loads(read(GRAMMAR / name))


def example_sections(paths, valid_ids):
    sections = {}
    for path in paths:
        key = None
        for line in read(path).splitlines():
            heading = HEADING.fullmatch(line)
            if heading and heading[1] == "##":
                key = heading[3]
                require(key in valid_ids and key not in sections, path, f"无效或重复的范例标题 ID {key}")
                sections[key] = (path, [])
            elif key:
                sections[key][1].append(line)
    return sections


def read_grammar(taxonomy, sources):
    topics, extras, sections = {}, {}, set()
    for group in taxonomy["groups"]:
        context = f'content/grammar/{group["id"]}.md'
        path = ROOT / context
        group["sections"] = []
        section = topic = None
        for line in read(path).splitlines():
            heading = HEADING.fullmatch(line)
            if heading:
                level, title, key = heading.groups()
                if level == "##":
                    require(key not in sections, context, f"重复分支 ID {key}")
                    sections.add(key)
                    section = {"id": key, "name": title, "ids": []}
                    group["sections"].append(section)
                    topic = None
                else:
                    require(section is not None, context, f"知识点 {key} 需要放到二级标题下")
                    require(key not in topics, context, f"重复知识点 ID {key}")
                    topic = {"id": key, "group": group["id"], "zh": title}
                    topics[key] = topic
                    section["ids"].append(key)
                continue
            if topic is None:
                require(not line.startswith("## "), context, "分支标题需以 {#分支-id} 结尾")
                continue
            if line == "#### 拓展":
                require(topic["id"] not in extras, context, f'{topic["id"]} 出现多个拓展区块')
                extras[topic["id"]] = (path, [])
                continue
            if topic["id"] in extras:
                extras[topic["id"]][1].append(line)
                continue
            if not line.strip() or line.startswith("<!--"):
                continue
            field = re.fullmatch(r"- ([^：]+)：(.*)", line)
            require(field and field[1] in FIELD_NAMES, context, f'无法识别 {topic["id"]} 中的字段 · {line}')
            name = FIELD_NAMES[field[1]]
            require(name not in topic, context, f'{topic["id"]} 的 {field[1]} 重复')
            topic[name] = field[2].strip()
        require(group["sections"] and all(item["ids"] for item in group["sections"]), context, "每个分支应有至少一个知识点")

    for key, topic in topics.items():
        missing = [label for label, field in FIELD_NAMES.items() if field in REQUIRED_FIELDS and not topic.get(field)]
        require(not missing, key, f'缺少必填字段 {", ".join(missing)}')
        topic.setdefault("tip", "")
        for field in ("refs", "related"):
            topic[field] = topic.get(field, "").split()
        for source in topic["refs"]:
            require(source in sources, key, f"未知来源 ID {source}")
        for related in topic["related"]:
            require(related in topics and related != key, key, f"无效关联知识点 {related}")
    return topics, extras


def read_lessons(topics):
    lessons = {}
    for volume in VOLUMES:
        root = LESSONS / f"vol-{volume:02d}"
        path = root / "index.md"
        lines = read(path).splitlines()
        headings = [(i, match) for i, line in enumerate(lines) if (match := HEADING.fullmatch(line)) and match[1] == "##"]
        require(headings, path, "找不到有效的课次标题")
        for index, (i, heading) in enumerate(headings):
            end = headings[index + 1][0] if index + 1 < len(headings) else len(lines)
            _, title, key = heading.groups()
            context = f"{path.relative_to(ROOT)} · {key}"
            number = re.fullmatch(rf"{volume}-(0|[1-9]\d*)", key)
            require(number and key not in lessons, context, "课次编号不合法或重复")
            body = lines[i+1:end]
            start = next((line.split("：", 1)[-1] for line in body if line.startswith("- 起始页：")), "")
            require(start.isdecimal() and int(start) > 0, context, "请填写正确的起始页")
            require("### 课文题目" in body and "### 教材知识点" in body, context, "缺少课文题目或教材知识点标题")
            first, last = body.index("### 课文题目"), body.index("### 教材知识点")
            texts = [line[2:].strip() for line in body[first+1:last] if line.startswith("- ") and line[2:].strip()]
            require(texts, context, "请填写课文题目")
            tables = list(table_lines(body[last+1:]))
            require(len(tables) == 1 and tables[0][2] == ["知识点 ID", "印刷页码", "教材标题"], context, "教材知识点需要规范的三列表格")
            references = []
            for row in tables[0][3]:
                require(len(row) == 3, context, "教材知识点每行需要三列")
                topic, page, label = row
                require(topic in topics and page.isdecimal() and label, context, f"无效教材关联 {row}")
                require(int(page) >= int(start), context, f"印刷页码 {page} 早于起始页 {start}")
                references.append({"id": topic, "page": int(page), "label": label})
            lessons[key] = {"id": key, "volume": volume, "number": int(number[1]), "start": int(start),
                            "title": title, "texts": texts, "topics": references}
            last_page = next((line.split("：", 1)[-1] for line in body if line.startswith("- 末页：")), "")
            if last_page:
                require(last_page.isdecimal() and int(last_page) >= int(start), context, "请填写有效的末页")
                require(all(item["page"] <= int(last_page) for item in references), context, "知识点页码超出末页")
                require(not any(previous["volume"] == volume and previous["id"] != key
                                and "end" in previous and int(start) <= previous["end"]
                                and int(last_page) >= previous["start"] for previous in lessons.values()),
                        context, "课次印刷页范围重叠")
                lessons[key]["end"] = int(last_page)
        valid_folders = {f'lesson-{lesson["number"]:02d}' for lesson in lessons.values() if lesson["volume"] == volume}
        for folder in root.glob("lesson-*"):
            require(folder.name in valid_folders, folder, "先在本册目录 index.md 登记该课")
    return dict(sorted(lessons.items(), key=lambda pair: (pair[1]["volume"], pair[1]["number"])))


def read_relations(topics):
    path = GRAMMAR / "relations.md"
    tables = list(table_lines(read(path).splitlines()))
    require(len(tables) == 1, path, "关系需要一张三列表格")
    edges = {}
    for row in tables[0][3]:
        require(len(row) == 3, path, f"关系每行需要三列 · {row}")
        left, right, label = row
        edge = tuple(sorted((left, right)))
        require(left in topics and right in topics and left != right and label and edge not in edges, path, f"无效或重复连线 {row}")
        edges[edge] = label
    for topic in topics.values():
        for related in topic["related"]:
            edge = tuple(sorted((topic["id"], related)))
            edges.setdefault(edge, "相关复习")
    return [{"left": a, "right": b, "label": label} for (a, b), label in edges.items()]


def attach_lesson_references(lessons, topics):
    references = {key: [] for key in topics}
    for lesson in lessons.values():
        for item in lesson["topics"]:
            references[item["id"]].append({"lesson": lesson["id"], "page": item["page"], "label": item["label"]})
    examples = json_data("textbook-examples.json")
    for key, entries in examples.items():
        require(key in topics and all(entry["lesson"] in lessons for entry in entries), key, "教材例句含未知课次或知识点")
    for key, topic in topics.items():
        topic["lessons"] = references[key] + examples.get(key, [])
        topic["supplementary"] = not references[key]


def vocabulary_entries(path):
    entries = {}
    if not path.is_file():
        return entries
    for _, _, headers, rows in table_lines(read(path).splitlines()):
        if not headers or headers[0] != "ID":
            continue
        require(headers == ["ID", "罗语", "中文", "词形与搭配"], path, "可点读的词汇表需要 ID、罗语、中文、词形与搭配四列")
        for row in rows:
            require(len(row) == 4, path, "词汇表每行需要四列")
            key, word, meaning, notes = row
            require(re.fullmatch(ID, key) and key not in entries and word and meaning, path, f"无效或重复的词汇 ID {key}")
            entries[key] = {"word": word, "meaning": meaning, "notes": notes}
    return entries


def page_index(lessons):
    books = {volume: {page: {} for page in range(1, limit + 1)}
             for volume, limit in BOOK_PAGE_LIMITS.items()}
    for lesson in lessons.values():
        if "end" in lesson:
            pages = books.setdefault(lesson["volume"], {})
            for page in range(lesson["start"], lesson["end"] + 1):
                pages.setdefault(page, {})
    for volume, pages in books.items():
        path = LESSONS / f"vol-{volume:02d}" / "page-notes.md"
        if not path.is_file():
            continue
        markdown = read(path)
        parts = re.split(r"(?m)^## 第 ([1-9][0-9]*) 页[ \t]*$", markdown)
        require(len(parts) > 1, path, "补录文字须按「## 第 N 页」分节")
        for label, body in zip(parts[1::2], parts[2::2]):
            page = int(label)
            require(page in pages and "text" not in pages[page] and body.strip(),
                    path, f"印刷页 {page} 超出范围、重复或空白")
            review = "<!-- 低置信 -->" in body
            text = body.replace("<!-- 低置信 -->", "").strip()
            require(text, path, f"印刷页 {page} 缺少正文")
            pages[page].update(text=text, review=review)
    return books


def index_lesson_pages(books, lesson, tab, markdown):
    anchor = ""
    heading = ""
    for line in markdown.splitlines():
        if match := MARKDOWN_HEADING.fullmatch(line):
            anchor = match[3] or ""
            heading = match[2] if anchor else ""
        for book, number in PAGE_REFERENCE.findall(line):
            volume = int(book) if book else lesson["volume"]
            entry = books[volume][int(number)]
            targets = entry.setdefault("targets", [])
            target = {"lesson": lesson["id"], "tab": tab, "anchor": anchor}
            if heading:
                target["heading"] = heading
            if target not in targets:
                targets.append(target)


def attach_lesson_content(lessons, topics, books, references):
    example_paths = [LESSONS / f"vol-{volume:02d}" / "expression-examples.md" for volume in VOLUMES]
    expression_examples = example_sections([path for path in example_paths if path.is_file()], lessons)
    for key, lesson in lessons.items():
        folder = LESSONS / f'vol-{lesson["volume"]:02d}' / f'lesson-{lesson["number"]:02d}'
        vocab = vocabulary_entries(folder / "vocabulary.md")
        grammar_path = folder / "grammar.md"
        sentence_ids = heading_ids(read(grammar_path)) if grammar_path.is_file() else []
        tabs = {}
        for tab in TAB_NAMES:
            path = folder / (tab + ".md")
            examples = expression_examples.get(key) if tab == "expressions" else None
            if not path.is_file() and not examples:
                continue
            markdown = read(path) if path.is_file() else ""
            anchors = heading_ids(markdown)
            renderer = Markdown(path, CONTENT, topics, lessons, vocab, key, tab, sentence_ids, references)
            html = renderer.render(markdown)
            if examples:
                example_path, lines = examples
                supplement = "\n".join(lines)
                extra = Markdown(example_path, CONTENT, topics, lessons, vocab, key, tab, sentence_ids)
                html += extra.render(supplement)
                markdown += "\n" + supplement
                anchors += heading_ids(supplement)
            require(len(anchors) == len(set(anchors)), path, "同一标签页的标题 ID 不能重复")
            if html:
                searchable = clean_search_text(markdown)
                tabs[tab] = {"html": html, "search": searchable, "anchors": anchors}
                index_lesson_pages(books, lesson, tab, searchable)
        lesson["tabs"] = tabs
        if vocab:
            lesson["vocabulary"] = vocab


def attach_lesson_audio(lessons):
    root = ROOT / "audio"
    index = root / "index.json"
    if not index.is_file():
        return
    data = json.loads(read(index))
    require(isinstance(data, dict) and data.get("version") == 1
            and isinstance(data.get("lessons"), dict), index, "录音索引格式无效")
    registered = set()
    for key, recordings in data["lessons"].items():
        require(key in lessons and isinstance(recordings, list) and recordings, index, f"录音课次无效 · {key}")
        lesson = lessons[key]
        folder = f'vol-{lesson["volume"]:02d}/lesson-{lesson["number"]:02d}/'
        tracks = []
        ids = set()
        for item in recordings:
            require(isinstance(item, dict), index, f"录音记录格式无效 · {key}")
            track, title, tab, file = (item.get(field) for field in ("id", "title", "tab", "file"))
            require(all(isinstance(value, str) and value.strip() for value in (track, title, tab, file)),
                    index, f"缺少录音标题、分类或路径 · {key}")
            path = (root / file).resolve()
            require(re.fullmatch(ID, track) and track not in ids and tab in lesson["tabs"]
                    and tab in {"text", "vocabulary", "expressions", "exercises", "supplements"},
                    index, f"录音编号重复或分类无效 · {key} / {track}")
            require(file.startswith(folder) and re.fullmatch(r"[a-z0-9/-]+\.mp3", file)
                    and Path(file).as_posix() == file and path.is_relative_to(root.resolve())
                    and path not in registered and path.is_file() and path.stat().st_size > 0,
                    index, f"录音路径无效、文件重复或缺失 · {file}")
            tracks.append({"id": track, "title": title, "tab": tab, "src": f"audio/{file}"})
            ids.add(track)
            registered.add(path)
        lesson["audio"] = tracks


def course_data():
    taxonomy = json_data("taxonomy.json")
    sources = json_data("sources.json")
    groups = {group["id"]: group for group in taxonomy["groups"]}
    domain_members = [(domain["id"], key) for domain in taxonomy["domains"] for key in domain["groups"]]
    require([domain["id"] for domain in taxonomy["domains"]] == ["morphology", "syntax"],
            "taxonomy.json", "语法主分支为 morphology 与 syntax")
    require(len(groups) == len(taxonomy["groups"]) == len(domain_members)
            and all(key in groups and groups[key]["domain"] == domain for domain, key in domain_members)
            and len({key for _, key in domain_members}) == len(groups),
            "taxonomy.json", "专题重复或未归到正确的主分支")
    topics, extras = read_grammar(taxonomy, sources)
    lessons = read_lessons(topics)
    books = page_index(lessons)
    attach_lesson_references(lessons, topics)
    references = {}
    attach_lesson_content(lessons, topics, books, references)
    attach_lesson_audio(lessons)
    for key, (path, lines) in extras.items():
        topics[key]["extra"] = Markdown(path, CONTENT, topics, lessons).render("\n".join(lines))
    for key, (path, lines) in example_sections(sorted(EXAMPLES.glob("*.md")), topics).items():
        markdown = "\n".join(lines)
        renderer = Markdown(path, CONTENT, topics, lessons)
        topics[key]["exampleBank"] = {"html": renderer.render(markdown), "search": clean_search_text(markdown)}
    for group in groups.values():
        for sample in group.get("overview", {}).get("samples", []):
            require(sample["topic"] in topics and topics[sample["topic"]]["group"] == group["id"],
                    "taxonomy.json", f'总图示例 {sample["topic"]} 不在所属专题')
    for key, _ in taxonomy["shortcuts"]:
        require(key in topics, "taxonomy.json", f"首页快捷知识点 {key} 不存在")
    materials = json_data("materials.json")
    for key, blocks in materials.items():
        require(key in topics and all(block["type"] in {"note", "table", "exercise", "image"} for block in blocks),
                "materials.json", f"未知拓展块或知识点 {key}")
    data = {**taxonomy, "topics": topics, "lessons": lessons, "sources": sources, "materials": materials,
            "tabNames": TAB_NAMES, "volumeNames": VOLUMES, "bookPages": books,
            "readings": reading_index(), "relations": read_relations(topics)}
    data["indexes"] = course_indexes(data)
    data["searchRecords"] = search_records(data)
    data["practiceReferences"] = references
    return data

