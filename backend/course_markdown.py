import base64
import re
from html import escape
from pathlib import Path
from urllib.parse import unquote, urlsplit

ID = r"[a-z0-9]+(?:-[a-z0-9]+)*"
TOKEN = re.compile(
    r"!?\[[^\]\n]+\]\([^)\n]+\)|\[\[[^\]\n]+\]\]"
    r"|`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*"
)
MEDIA = {".png": "png", ".jpg": "jpeg", ".jpeg": "jpeg", ".webp": "webp", ".gif": "gif"}
ANSWER = re.compile(r"^:::(?:answer|model)[ \t]*$\n.*?^:::[ \t]*$", re.M | re.S)
HEADING = re.compile(rf"^(#{{1,6}}) (.+?)(?: \{{#({ID})\}})?$")
HAN = re.compile(r"[\u3400-\u9fff]")
BOOK_PAGE_LIMITS = {1: 338, 2: 448}
PAGE_REFERENCE = re.compile(r"\[\[p:(?:([1-9][0-9]*)-)?([1-9][0-9]*)(?:\|[^\]\n]+)?\]\]")


def table_cells(line):
    return [cell.strip().replace(r"\|", "|") for cell in re.split(r"(?<!\\)\|", line.strip()[1:-1])]


def table_lines(lines):
    for start, line in enumerate(lines[:-1]):
        if not line.startswith("|") or not lines[start + 1].startswith("|"):
            continue
        alignment = table_cells(lines[start + 1])
        if not alignment or not all(re.fullmatch(r":?-{3,}:?", col) for col in alignment):
            continue
        end = start + 2
        while end < len(lines) and lines[end].startswith("|"):
            end += 1
        yield start, end, table_cells(line), [table_cells(item) for item in lines[start + 2:end]]


def clean_search_text(text):
    return ANSWER.sub("", text)


def heading_ids(text):
    return [match[3] for line in text.splitlines() if (match := HEADING.fullmatch(line)) and match[3]]


class Markdown:
    def __init__(self, path, content, topics, lessons, vocab=None, lesson="", tab="", sentence_ids=(), references=None):
        self.path = path
        self.content = content
        self.topics = topics
        self.lessons = lessons
        self.vocab = vocab or {}
        self.lesson = lesson
        self.tab = tab
        self.sentence_ids = sentence_ids
        self.practice_count = 0
        self.references = references

    def fail(self, message):
        raise ValueError(f"{self.path.relative_to(self.content)} · {message}")

    def topic_link(self, key, caption):
        if key not in self.topics:
            self.fail(f"未知语法知识点 {key}")
        link = f"#topic/{key}"
        if self.lesson:
            link = f"#lesson/{self.lesson}?topic={key}&tab={self.tab}"
        return f'<a class="course-topic" href="{escape(link)}">{escape(caption or self.topics[key]["zh"])}</a>'

    def special_link(self, token):
        ref, _, label = token[2:-2].partition("|")
        ref, label = ref.strip(), label.strip()
        kind, _, key = ref.partition(":")
        if kind == "v":
            if key not in self.vocab:
                self.fail(f"词汇 ID {key} 不在本课词汇表")
            return (
                f'<button class="reading-term" type="button" data-term="{key}" '
                f'aria-expanded="false" lang="ro">{escape(label or self.vocab[key]["word"])}</button>'
            )
        if kind == "l":
            if key not in self.lessons:
                self.fail(f"未知课次 {key}")
            return f'<a href="#lesson/{key}">{escape(label or self.lessons[key]["title"])}</a>'
        if kind == "s":
            if key not in self.sentence_ids:
                self.fail(f"重点句 ID {key} 不在本课语法文件")
            return (f'<a class="sentence-link" href="#lesson/{self.lesson}?tab=grammar&amp;section={key}">'
                    f'{escape(label or key)}</a>')
        if kind == "p":
            page = re.fullmatch(r"(?:([1-9][0-9]*)-)?([1-9][0-9]*)", key)
            if not page:
                self.fail(f"印刷页码无效 · {key}")
            default_volume = self.lesson.split("-")[0] if self.lesson else "2"
            volume = int(page[1] or default_volume)
            printed = int(page[2])
            caption = label or f"教材第 {page[2]} 页"
            if printed > BOOK_PAGE_LIMITS.get(volume, 0) and not any(
                lesson["volume"] == volume and lesson["start"] <= printed <= lesson.get("end", 0)
                for lesson in self.lessons.values()
            ):
                self.fail(f"第 {volume} 册没有对应的印刷页 · {printed}")
            return (f'<a class="textbook-link" data-book-volume="{volume}" data-book-page="{page[2]}" '
                    f'href="#lessons/{volume}" aria-haspopup="dialog">{escape(caption)}</a>')
        if ":" in ref:
            self.fail(f"未知内链 {ref}")
        return self.topic_link(ref, label)

    def local_image(self, destination, label):
        location = self.path.parent / unquote(destination)
        if destination.startswith("/") or urlsplit(destination).scheme:
            self.fail(f"图片使用课程项目内的相对路径 · {destination}")
        location = location.resolve()
        extension = location.suffix.lower()
        if not location.is_relative_to(self.content) or not location.is_file() or extension not in MEDIA:
            self.fail(f"图片缺失或格式无效 · {destination}")
        source = f"data:image/{MEDIA[extension]};base64,{base64.b64encode(location.read_bytes()).decode('ascii')}"
        return f'<img class="course-image" src="{source}" alt="{escape(label)}" loading="lazy">'

    def link(self, token):
        if token.startswith("[["):
            return self.special_link(token)
        label, destination = token.lstrip("!")[1:-1].split("](", 1)
        if token.startswith("!"):
            return self.local_image(destination, label)
        url = urlsplit(destination)
        if url.scheme not in {"https", "http"} or not url.netloc or any(char.isspace() for char in destination):
            self.fail(f"链接使用完整网页地址，课程内链使用 [[ID|显示文字]] · {destination}")
        return f'<a href="{escape(destination)}" target="_blank" rel="noopener noreferrer">{escape(label)}</a>'

    def inline(self, text):
        offset = 0
        parts = []
        for match in TOKEN.finditer(text):
            token = match[0]
            parts.append(escape(text[offset:match.start()]))
            if token.startswith(("[", "!")):
                parts.append(self.link(token))
            elif token.startswith("`"):
                parts.append(f"<code>{escape(token[1:-1])}</code>")
            elif token.startswith("**"):
                parts.append(f"<strong>{escape(token[2:-2])}</strong>")
            else:
                parts.append(f"<em>{escape(token[1:-1])}</em>")
            offset = match.end()
        parts.append(escape(text[offset:]))
        return "".join(parts)

    def table(self, headers, rows):
        if any(len(row) != len(headers) for row in rows):
            self.fail(f"Markdown 表格列数不一致 · {headers}")
        word_table = self.tab == "vocabulary" and headers[0] == "ID"
        if word_table:
            headers = headers[1:]
            rows = [row[1:] for row in rows]
        head = "".join(f'<th scope="col">{self.inline(col)}</th>' for col in headers)
        body = "".join("<tr>" + "".join(f"<td>{self.inline(cell)}</td>" for cell in row) + "</tr>" for row in rows)
        css = ' class="course-vocabulary-table"' if word_table else ""
        return f'<div class="table-wrap"><table{css}><thead><tr>{head}</tr></thead><tbody>{body}</tbody></table></div>'

    def answer(self, body, model=False):
        reference = "参考范文" if model else "参考答案"
        if self.tab != "exercises":
            return f'<details class="course-answer"><summary>查看{reference}</summary>{body}</details>'
        self.practice_count += 1
        rows = 6 if model else 3
        key = f"{self.lesson}/{self.practice_count}"
        self.references[key] = {"title": reference, "html": body}
        return (f'<form class="course-practice" data-practice="{key}">'
                f'<label>我的作答<textarea name="attempt" rows="{rows}" maxlength="10000" required></textarea></label>'
                f'<button type="submit">提交并查看{reference}</button>'
                '<p class="practice-status" role="status" hidden></p>'
                '<div class="practice-reference" hidden tabindex="-1"></div></form>')

    def render(self, text):
        lines = [line.rstrip() for line in text.splitlines() if not line.strip().startswith("<!--")]
        tables = {start: (end, headers, rows) for start, end, headers, rows in table_lines(lines)}
        parts = []
        index = 0
        while index < len(lines):
            line = lines[index]
            if not line.strip():
                index += 1
                continue
            if index in tables:
                index, headers, rows = tables[index]
                parts.append(self.table(headers, rows))
                continue
            if line in {":::answer", ":::model", ":::translation", ":::transcript"} or line.startswith(":::fold "):
                try:
                    end = lines.index(":::", index + 1)
                except ValueError:
                    self.fail(f"{line} 缺少结尾 :::")
                items = lines[index + 1:end]
                if line == ":::transcript":
                    rows = []
                    for item in items:
                        row = self.inline(item)
                        if HAN.search(item) and not re.search(r"[a-zăâîșț]{3}", item, re.I):
                            row = f'<span lang="zh-CN">{row}</span>'
                        rows.append(row)
                    text = "\n".join(rows)
                    parts.append(f'<div class="exercise-transcript" lang="ro">{text}</div>')
                    index = end + 1
                    continue
                body = self.render("\n".join(items))
                if line in {":::answer", ":::model"}:
                    parts.append(self.answer(body, model=line == ":::model"))
                elif line == ":::translation":
                    parts.append(f'<details class="course-translation" lang="zh-CN"><summary>中文参考</summary>{body}</details>')
                else:
                    title = self.inline(line.removeprefix(":::fold ").strip())
                    parts.append(f'<details class="course-example"><summary>{title}</summary><div class="course-example-body">{body}</div></details>')
                index = end + 1
                continue
            if line.startswith(":::"):
                self.fail(f"未知 Markdown 区块 {line}")
            heading = HEADING.fullmatch(line)
            if heading:
                level = min(6, 3 + len(heading[1]))
                anchor = f' id="course-{heading[3]}"' if heading[3] else ""
                parts.append(f"<h{level}{anchor}>{self.inline(heading[2])}</h{level}>")
                index += 1
                continue
            bullet = re.match(r"(?:[-*] |\d+\. )(.+)", line)
            if bullet:
                marker = r"\d+\. (.+)" if line[0].isdigit() else r"[-*] (.+)"
                tag = "ol" if line[0].isdigit() else "ul"
                items = []
                while index < len(lines) and (bullet := re.fullmatch(marker, lines[index])):
                    items.append(f"<li>{self.inline(bullet[1])}</li>")
                    index += 1
                parts.append(f"<{tag}>{''.join(items)}</{tag}>")
                continue
            quote = line.startswith("> ")
            paragraph = []
            while index < len(lines) and lines[index].strip():
                next_line = lines[index]
                if paragraph and (
                    index in tables or re.match(r"(?:#{1,6}|[-*]|\d+\.) ", next_line)
                    or next_line.startswith(":::") or next_line.startswith("> ") != quote
                ):
                    break
                paragraph.append(self.inline(next_line[2:] if quote else next_line))
                index += 1
            if quote:
                parts.append("<blockquote><p>" + "<br>".join(paragraph) + "</p></blockquote>")
            else:
                parts.append("<p>" + " ".join(paragraph) + "</p>")
        return "".join(parts)

