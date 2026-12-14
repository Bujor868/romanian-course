const client = globalThis.courseClient;
if (!client?.data) {
  document.getElementById("startup-status").textContent =
    "课程材料未加载。请下载并解压整个课程文件夹，再双击里面的 index.html。";
  throw new Error("Course data is missing");
}
const { domains, groups, topics, lessons, sources, relations, materials, tabNames, volumeNames, shortcuts,
  indexes, readings = {} } = client.data;
const readingLessons = readings.lessons ?? [];
const readingTests = readings.tests ?? [];
const readingDocs = readings.docs ?? [];
const readingLessonByNumber = new Map(readingLessons.map(item => [item.number, item]));
const readingTestByNumber = new Map(readingTests.map(item => [item.number, item]));
let bookPages = client.data.bookPages ?? {};
const domainById = Object.fromEntries(domains.map(domain => [domain.id, domain]));
const byId = Object.fromEntries(groups.map(group => [group.id, group]));
const sections = Object.fromEntries(groups.flatMap(group => group.sections.map(section => [section.id, { ...section, group: group.id }])));
const topicSection = new Map(Object.values(sections).flatMap(section => section.ids.map(id => [id, section.id])));
const courses = Object.values(lessons);
const h = id => document.getElementById(id);
const side = h("sidebar-content"), graphHeading = h("graph-heading"), inspector = h("inspector-content");
const searchInput = h("search-input"), results = h("search-results");
const workspace = h("study-room");
const narrow = window.matchMedia("(max-width: 840px)");
const sidebar = h("sidebar"), directoryButton = h("nav-toggle");
const detailPane = h("detail-panel"), closeDetailButton = h("close-detail");
const graphPanel = h("main-view");
const pageReader = h("page-reader");
let volumeGlossaries = indexes.glossaries ?? {};
const romanianOrder = new Intl.Collator("ro");
function sortGlossaries() {
  for (const entries of Object.values(volumeGlossaries)) {
    entries.sort((a, b) => romanianOrder.compare(a.word, b.word) || a.number - b.number);
  }
}
sortGlossaries();

let glossariesLoading = null;
function ensureGlossaries() {
  if (Object.keys(volumeGlossaries).length) return Promise.resolve();
  glossariesLoading ??= loadScript("./backend/glossaries.js").then(() => {
    volumeGlossaries = client.data.indexes.glossaries ?? {};
    sortGlossaries();
  }).catch(() => {});
  return glossariesLoading;
}

let readingPages = client.data.readingPages ?? {};
let readingsLoading = null;
let readingsError = false;
function ensureReadings() {
  if (Object.keys(readingPages).length || (!readingLessons.length && !readingTests.length && !readingDocs.length)) {
    return Promise.resolve();
  }
  readingsError = false;
  readingsLoading ??= loadScript("./backend/readings.js").then(() => {
    readingPages = client.data.readingPages ?? {};
    if (!Object.keys(readingPages).length) readingsError = true;
  }).catch(() => { readingsError = true; }).finally(() => { readingsLoading = null; });
  return readingsLoading;
}
const bookAppendices = indexes.appendices;
const glossaryPageSize = 60;
const defaultColor = "#e6cc94";
const near = new Map(Object.entries(indexes.neighbors));
const examplesByLesson = new Map(Object.entries(indexes.examples));
const normalize = client.normalize;

let route, scene, selectedVolume = 1, previousHash = "";
let lastInspected = "";
let detailOpen = false;
let readingKey = "";
let glossaryPage = 0;
const readingPositions = new Map();
const practiceDrafts = new Map();
const orbit = new OrbitGraph(h("graph-stage"), activateNode);
const recordingPlayer = document.createElement("audio");
recordingPlayer.controls = true;
recordingPlayer.preload = "metadata";
recordingPlayer.setAttribute("aria-label", "播放或暂停录音");
const recordingGroups = { text: "课文", vocabulary: "词汇", expressions: "词组与表达",
  exercises: "朗读与听写", supplements: "补充阅读" };
let playingTrack = null;

function safe(value) {
  const replacements = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(value).replace(/[&<>"']/g, character => replacements[character]);
}

function lessonLabel(lesson) {
  return `第${lesson.number}课`;
}

function readRoute() {
  const [path, params = ""] = location.hash.slice(1).split("?");
  const [kind, id, rest] = path.split("/");
  const lookup = { domain: domainById, group: byId, section: sections, topic: topics, lesson: lessons, lessons: volumeNames };
  const query = new URLSearchParams(params);
  const selection = query.get("topic");
  if (kind === "readings" && !id) return { kind: "readings", id: "", tab: "", anchor: "" };
  if (kind === "reading-lesson" && !rest && readingLessonByNumber.has(Number(id))) {
    const item = readingLessonByNumber.get(Number(id));
    const requestedTab = query.get("tab");
    const tab = item.tabs.includes(requestedTab) ? requestedTab : item.tabs[0];
    const defaultMode = item.hasBilingual ? "bilingual" : "ro";
    const requestedMode = query.get("mode");
    const mode = tab === "text"
      ? ((requestedMode === "ro" && item.hasOriginal) || (requestedMode === "bilingual" && item.hasBilingual)
        ? requestedMode : defaultMode)
      : "";
    return { kind: "reading-lesson", id: item.id, number: item.number, tab, mode, anchor: "" };
  }
  if (kind === "reading-test" && !rest && readingTestByNumber.has(Number(id))) {
    const item = readingTestByNumber.get(Number(id));
    const requestedTab = query.get("tab");
    const tab = item.tabs.includes(requestedTab) ? requestedTab : item.tabs[0];
    return { kind: "reading-test", id: item.id, number: item.number, tab, mode: "", anchor: "" };
  }
  if (kind === "reading-doc" && !rest && readingDocs.some(item => item.id === id)) {
    return { kind: "reading-doc", id, tab: "", mode: "", anchor: "" };
  }
  if (kind === "reading-doc") return { kind: "readings", id: "", tab: "", anchor: "" };
  if (kind === "reading" && !rest) {
    if (["reading-00", "reading-07", "reading-08", "reading-10", "reading-11", "reading-12"].includes(id)) {
      return { kind: "readings", id: "", tab: "", anchor: "" };
    }
    if (/^reading-\d{2}$/.test(id)) {
      const number = Number(id.slice(-2));
      if (readingLessonByNumber.has(number)) {
        const item = readingLessonByNumber.get(number);
        return { kind: "reading-lesson", id: item.id, number, tab: item.tabs[0],
          mode: item.hasBilingual ? "bilingual" : "ro", anchor: "" };
      }
    }
    return { kind: "readings", id: "", tab: "", anchor: "" };
  }
  if (!rest && Object.hasOwn(lookup, kind) && id && Object.hasOwn(lookup[kind], id)) {
    const tab = query.get("tab");
    const material = kind === "lesson" && Object.hasOwn(lessons[id]?.tabs ?? {}, tab) ? lessons[id].tabs[tab] : null;
    const volumeTab = kind === "lessons" && (tab === "glossary" || (tab === "appendix" && Object.hasOwn(bookAppendices, id)));
    const anchor = query.get("section");
    return { kind, id, selection: kind !== "lessons" && Object.hasOwn(topics, selection) ? selection : "",
      tab: material || volumeTab ? tab : "", anchor: material?.anchors.includes(anchor) ? anchor : "" };
  }
  return { kind: "map", id: "", selection: Object.hasOwn(topics, selection) ? selection : "" };
}

function routeUrl(kind, id = "", selection = "") {
  return `#${kind}${id ? "/" + id : ""}${selection ? "?topic=" + selection : ""}`;
}

function topicHref(id) {
  return routeUrl("topic", id);
}

function lessonHref(id, tab = "", topic = "", anchor = "") {
  const params = new URLSearchParams();
  if (topic) params.set("topic", topic);
  if (tab) params.set("tab", tab);
  if (anchor) params.set("section", anchor);
  const query = params.toString();
  return `#lesson/${id}${query ? "?" + query : ""}`;
}

function readingLessonHref(number, tab = "", mode = "") {
  const params = new URLSearchParams();
  if (tab) params.set("tab", tab);
  if (mode) params.set("mode", mode);
  const query = params.toString();
  return `#reading-lesson/${number}${query ? "?" + query : ""}`;
}

function readingTestHref(number, tab = "") {
  const query = tab ? `?tab=${encodeURIComponent(tab)}` : "";
  return `#reading-test/${number}${query}`;
}

function readingDocHref(id) {
  return `#reading-doc/${id}`;
}

function readingLessonTitle(item) {
  if (!item) return "补充阅读";
  return item.zhTitle ? `第${item.number}课 · ${item.zhTitle}` : `第${item.number}课`;
}

function topicCount(group) {
  return group.sections.reduce((total, section) => total + section.ids.length, 0);
}

function excerpt(text, limit = 77) {
  return text.length > limit ? text.slice(0, limit) + "…" : text;
}

function selectTopic(id) {
  return route.kind === "lesson" ? lessonHref(route.id, route.tab, id) : topicHref(id);
}

function chapterTopics(lesson) {
  return [...lesson.topics, ...examplesByLesson.get(lesson.id)];
}

function coreNode(key, label, color, coreTitle, coreSub, preview) {
  return { key, x: 0, y: 0, color, label, coreTitle, coreSub, preview, kind: "core" };
}

function domainNode(domain, x, y) {
  return {
    key: "d:" + domain.id, label: domain.name, term: domain.romanian, preview: domain.hint,
    x, y, color: domain.color, glyph: domain.name, kind: "domain", parent: "root"
  };
}

function groupNode(group, x, y) {
  return {
    key: "g:" + group.id, label: group.name, short: group.short, term: group.romanian, preview: group.hint,
    x, y, color: group.color, glyph: group.glyph, kind: "branch", parent: "d:" + group.domain
  };
}

function sectionNode(section, x, y) {
  return {
    key: "s:" + section.id, label: section.name, preview: section.ids.slice(0, 4).map(id => topics[id].zh).join(" · "),
    x, y, color: byId[section.group].color, glyph: String(section.ids.length), kind: "section", parent: "g:" + section.group
  };
}

function topicNode(id, x, y, options = {}) {
  const topic = topics[id], group = byId[topic.group];
  return {
    key: "t:" + id, label: topic.zh, term: topic.ro, preview: excerpt(topic.note),
    x, y, color: group.color, kind: "topic", parent: "s:" + topicSection.get(id), ...options
  };
}

function courseNode(lesson, x, y) {
  return {
    key: "l:" + lesson.id, label: lessonLabel(lesson) + " " + lesson.title, term: lesson.texts.join(" · "),
    preview: lesson.topics.slice(0, 4).map(item => item.label).join(" · "),
    x, y, color: lesson.volume === 1 ? "#9fb3f0" : "#7ccfe4",
    glyph: String(lesson.number).padStart(2, "0"), kind: "course", parent: "v:" + lesson.volume
  };
}

function polar(index, count, rx, ry, start = -Math.PI / 2) {
  const angle = start + index * Math.PI * 2 / count;
  return [Math.cos(angle) * rx, Math.sin(angle) * ry, angle];
}

function newScene(key, mode, core, orbits) {
  return { key, mode, core: core.key, nodes: [core], edges: [], orbits };
}

function attach(graph, node, parent = graph.core) {
  graph.nodes.push({ ...node, parent });
  graph.edges.push({ from: parent, to: node.key, kind: "branch" });
}

function connectTopics(graph) {
  const nodeByKey = new Map(graph.nodes.map(node => [node.key, node]));
  for (const { left, right, label } of relations) {
    const a = nodeByKey.get("t:" + left), b = nodeByKey.get("t:" + right);
    if (!a || !b || (a.edge && b.edge)) continue;
    if (label === "相关复习" && graph.mode === "focus" && a.key !== graph.core && b.key !== graph.core) continue;
    graph.edges.push({ from: a.key, to: b.key, label, kind: "relation" });
  }
}

function overviewScene() {
  const root = coreNode("root", "罗马尼亚语语法总图", defaultColor, "语法", "Gramatică", "从词法与句法两条主分支展开。");
  const graph = newScene("map", "map", root, [[290, 219, 0], [212, 105, -0.32], [213, 105, 0.32]]);
  graph.grammar = true;
  for (const [id, x] of [["morphology", -148], ["syntax", 148]]) {
    attach(graph, domainNode(domainById[id], x, 0));
  }
  for (const group of groups.filter(item => item.overview)) {
    const branch = groupNode(group, group.overview.x, group.overview.y);
    attach(graph, branch, branch.parent);
    for (const sample of group.overview.samples ?? []) {
      attach(graph, topicNode(sample.topic, sample.x, sample.y, { align: sample.align, short: sample.short }), branch.key);
    }
  }
  connectTopics(graph);
  return graph;
}

const homeScene = overviewScene();

function centerNode(node) {
  return { ...node, x: 0, y: -10, kind: "core", coreTitle: node.short ?? node.label.split(" · ")[0], coreSub: node.term?.length <= 17 ? node.term : "" };
}

function atRing(graph, records, rx, ry, start) {
  records.forEach((record, index) => {
    const [x, y] = polar(index, records.length, rx, ry, start);
    const align = record.kind !== "topic" && Math.abs(x) > rx * .82 && records.length <= 6
      ? (x < 0 ? "west" : "east") : "below";
    attach(graph, { ...record, x, y, align });
  });
}

function peripheralContext(graph, previous, extra = []) {
  const placed = new Set(graph.nodes.map(node => node.key));
  const addEdgeNode = (node, x, y, align = "below", marker = false) => {
    if (placed.has(node.key)) return;
    graph.nodes.push({ ...node, x, y, align, edge: true, marker });
    placed.add(node.key);
  };
  addEdgeNode(homeScene.nodes[0], 0, -255);
  for (const [id, direction] of [["morphology", -1], ["syntax", 1]]) {
    const domain = domainById[id], x = direction * 346;
    addEdgeNode(domainNode(domain, x, -212), x, -212, direction < 0 ? "east" : "west");
    for (const [index, groupId] of domain.groups.entries()) {
      const y = -146 + index * (domain.groups.length > 3 ? 65 : 115);
      addEdgeNode(groupNode(byId[groupId], x, y), x, y, direction < 0 ? "east" : "west");
    }
  }

  // Keep the last open cluster and the overview examples within reach.
  const kept = new Map();
  for (const node of [...homeScene.nodes, ...extra, ...(previous?.nodes ?? [])]) {
    if (!placed.has(node.key) && (node.key.startsWith("t:") || node.key.startsWith("s:")) && !node.edge) kept.set(node.key, node);
  }
  const remaining = [...kept.values()];
  const outerCount = Math.min(remaining.length, 16);
  remaining.forEach((node, index) => {
    const row = index < outerCount ? 0 : 1;
    const rowCount = row ? remaining.length - outerCount : outerCount;
    const offset = row ? index - outerCount : index;
    const x = rowCount === 1 ? 0 : -263 + 526 * offset / (rowCount - 1);
    addEdgeNode(node, x, row ? 209 : 252, "below", true);
  });

  const edgeNodes = new Map(graph.nodes.filter(node => node.edge).map(node => [node.key, node]));
  for (const node of graph.nodes) {
    if (!node.edge && node.key !== graph.core) continue;
    let parent = node.parent;
    if (parent?.startsWith("s:") && !placed.has(parent)) parent = "g:" + sections[parent.slice(2)].group;
    if (parent && placed.has(parent) && parent !== node.key) {
      graph.edges.push({ from: parent, to: node.key, kind: "branch", peripheral: edgeNodes.has(parent) || node.edge });
    }
  }
}

function grammarFocus(view, previous) {
  const { kind, id, selection } = view;
  let hub, children, extras = [];
  if (selection || kind === "topic") {
    const topic = topics[selection || id];
    hub = topicNode(topic.id, 0, 0);
    children = near.get(topic.id).map(({ key }) => topicNode(key, 0, 0));
    if (kind === "lesson") extras = chapterTopics(lessons[id]).map(item => topicNode(item.id, 0, 0));
  } else if (kind === "domain") {
    const domain = domainById[id];
    hub = domainNode(domain, 0, 0);
    children = domain.groups.map(key => groupNode(byId[key], 0, 0));
  } else if (kind === "group") {
    const group = byId[id];
    hub = groupNode(group, 0, 0);
    children = group.sections.length === 1
      ? group.sections[0].ids.map(key => topicNode(key, 0, 0))
      : group.sections.map(section => sectionNode(sections[section.id], 0, 0));
  } else {
    const section = sections[id];
    hub = sectionNode(section, 0, 0);
    children = section.ids.map(key => topicNode(key, 0, 0));
  }

  const graph = newScene(viewKey(view), "focus", centerNode(hub), [[226, 175, 0], [152, 87, -0.39], [152, 87, 0.39]]);
  graph.grammar = true;
  const angle = children.length === 2 ? Math.PI : -Math.PI / 2;
  if (children.length <= 10) {
    atRing(graph, children, 200, 157, angle);
  } else {
    const outer = children.filter((_, index) => index % 2 !== 0);
    const inner = children.filter((_, index) => index % 2 === 0);
    atRing(graph, inner, 162, 111, -Math.PI / 2);
    atRing(graph, outer, 246, 179, -Math.PI / 2 + Math.PI / outer.length);
  }

  if (hub.key.startsWith("t:")) {
    graph.edges = graph.edges.filter(edge => edge.kind !== "branch");
    const section = sections[topicSection.get(hub.key.slice(2))];
    extras.push(sectionNode(section, 0, 0));
  }
  peripheralContext(graph, previous, extras);
  connectTopics(graph);
  return graph;
}

function volumeScene(volume) {
  const root = coreNode("v:" + volume, volumeNames[volume], defaultColor, volumeNames[volume], "Lecții", "选一个课号查看该课的知识点。");
  const graph = newScene(root.key, "lessons", root, [[252, 207, 0], [156, 124, 0]]);
  const chapterList = courses.filter(lesson => lesson.volume === Number(volume));
  const firstRing = chapterList.slice(0, 9), secondRing = chapterList.slice(9);
  firstRing.forEach((lesson, index) => attach(graph, courseNode(lesson, ...polar(index, firstRing.length, 155, 122).slice(0, 2))));
  secondRing.forEach((lesson, index) => attach(graph, courseNode(lesson, ...polar(index, secondRing.length, 253, 205, -Math.PI / 2 + 0.065).slice(0, 2))));
  return graph;
}

function lessonScene(lesson) {
  const root = coreNode("l:" + lesson.id, lessonLabel(lesson) + " " + lesson.title, defaultColor, lessonLabel(lesson), lesson.title, lesson.texts.join(" · "));
  root.parent = "v:" + lesson.volume;
  const graph = newScene(root.key, "lesson", root, [[224, 169, 0], [115, 90, -0.4]]);
  const topicIds = [...new Set(chapterTopics(lesson).map(item => item.id))];
  topicIds.forEach((id, index) => attach(graph, topicNode(id, ...polar(index, topicIds.length, 222, 172).slice(0, 2))));
  connectTopics(graph);
  return graph;
}

function viewKey(view) {
  if (view.selection) return `focus:${view.kind}:${view.id}:${view.selection}`;
  if (view.kind === "map") return "map";
  if (view.kind === "readings") return "readings";
  if (view.kind === "reading-lesson") return `reading-lesson:${view.number}:${view.tab}:${view.mode}`;
  if (view.kind === "reading-test") return `reading-test:${view.number}:${view.tab}`;
  if (view.kind === "reading-doc") return "reading-doc:" + view.id;
  const prefix = { domain: "d:", group: "g:", section: "s:", topic: "t:", lesson: "l:", lessons: "v:" };
  return prefix[view.kind] + view.id;
}

function buildScene(view, previous) {
  if (!view.selection && view.kind === "map") return homeScene;
  if (!view.selection && view.kind === "lesson") return lessonScene(lessons[view.id]);
  if (view.kind === "lessons") return volumeScene(view.id);
  if (["readings", "reading-lesson", "reading-test", "reading-doc"].includes(view.kind)) return homeScene;
  return grammarFocus(view, previous);
}

function accent(color) {
  return `style="--accent: ${color}"`;
}

function breadcrumbs(parts) {
  return `<nav class="breadcrumb" aria-label="当前位置">
    ${parts.map(([label, url]) => url ? `<a href="${url}">${safe(label)}</a>`
      : `<span aria-current="location">${safe(label)}</span>`).join('<i aria-hidden="true"></i>')}
  </nav>`;
}

function renderHeading() {
  const { kind, id } = route;
  const key = nodeDetailId();
  let title = "语法图谱", caption = `词法 · 句法 · ${Object.keys(topics).length} 个知识点`;
  let parts = [];
  if (kind === "lesson") {
    const lesson = lessons[id];
    parts = [["课次目录", routeUrl("lessons", lesson.volume)], [volumeNames[lesson.volume], routeUrl("lessons", lesson.volume)]];
    if (key) parts.push([lessonLabel(lesson), routeUrl("lesson", id)]);
    title = key ? topics[key].zh : lessonLabel(lesson) + " · " + lesson.title;
    caption = key ? topics[key].ro : lesson.texts[0];
  } else if (kind === "lessons") {
    parts = [["语法图谱", "#map"], ["课次目录"]];
    title = volumeNames[id];
    const numbers = courses.filter(lesson => lesson.volume === Number(id)).map(lesson => lesson.number);
    caption = numbers.length === 1 ? `第 ${numbers[0]} 课` : `第 ${numbers[0]}–${numbers.at(-1)} 课`;
  } else if (kind === "readings" || kind.startsWith("reading-")) {
    parts = [["语法图谱", "#map"], ["补充阅读", "#readings"]];
    if (kind === "reading-lesson") {
      const item = readingLessonByNumber.get(route.number);
      title = readingLessonTitle(item);
      caption = item?.roTitle ?? "Lecția " + route.number;
      parts.push([title, readingLessonHref(route.number, route.tab, route.mode)]);
    } else if (kind === "reading-test") {
      title = `高级测试 ${route.number}`;
      caption = "Teste pentru avansați";
      parts.push([title, readingTestHref(route.number, route.tab)]);
    } else if (kind === "reading-doc") {
      const doc = readingDocs.find(item => item.id === id);
      title = doc?.title ?? "补充阅读资料";
      caption = doc?.group ?? "";
      parts.push([title, readingDocHref(id)]);
    } else {
      title = "补充阅读材料";
      caption = "Lecții, vocabular, gramatică și aplicații";
    }
  } else if (scene.mode === "focus") {
    const topic = key ? topics[key] : null;
    const unit = topic ?? ({ domain: domainById, group: byId, section: sections }[kind][id]);
    const group = kind === "group" && !topic ? unit : byId[topic?.group ?? unit.group];
    const domain = group ? domainById[group.domain] : domainById[id];
    parts = [["语法图谱", "#map"]];
    if (group) parts.push([domain.name, routeUrl("domain", domain.id)]);
    if (group && (topic || kind === "section")) parts.push([group.name, routeUrl("group", group.id)]);
    title = unit.name ?? unit.zh;
    caption = topic ? topic.ro : unit.romanian ?? "";
  }
  graphHeading.innerHTML = `${parts.length ? breadcrumbs(parts) : ""}
    <div class="graph-title"><h1>${safe(title)}</h1><p lang="${(scene.mode === "focus" || kind === "lesson") && caption ? "ro" : "zh-CN"}">${safe(caption)}</p></div>`;
}

function nodeDetailId() {
  return route.selection || (route.kind === "topic" ? route.id : "");
}

function activeGroup() {
  const key = nodeDetailId();
  if (key) return topics[key].group;
  if (route.kind === "section") return sections[route.id].group;
  if (route.kind === "group") return route.id;
  return "";
}

function renderSidebar() {
  const { kind, id } = route;
  const isLessons = kind === "lessons" || kind === "lesson";
  const isReadings = kind === "readings" || kind.startsWith("reading-");
  const isMap = !isLessons && !isReadings;
  const sideScroll = side.scrollTop;
  h("map-nav").toggleAttribute("data-current", isMap);
  h("lesson-nav-link").toggleAttribute("data-current", isLessons);
  h("reading-nav-link").toggleAttribute("data-current", isReadings);
  h("map-nav").setAttribute("aria-current", isMap ? "true" : "false");
  h("lesson-nav-link").setAttribute("aria-current", isLessons ? "true" : "false");
  h("reading-nav-link").setAttribute("aria-current", isReadings ? "true" : "false");
  h("lesson-nav-link").href = routeUrl("lessons", selectedVolume);
  if (isReadings) {
    side.innerHTML = `
      <section class="sidebar-domain">
        <a class="domain-link" href="#readings">
          <strong>补充阅读总览</strong><span lang="ro">Lectură suplimentară</span>
        </a>
      </section>
      <section class="sidebar-domain">
        <strong class="reading-group-title">补充教材课次 · ${readingLessons.length}</strong>
        <ul class="nav-list lessons-list">${readingLessons.map(item => `
          <li><a href="${readingLessonHref(item.number, item.tabs[0], item.hasBilingual ? "bilingual" : "ro")}"
            ${kind === "reading-lesson" && route.number === item.number ? 'aria-current="page"' : ""}>
            <span class="lesson-index">${String(item.number).padStart(2, "0")}</span>
            <span>${safe(item.zhTitle || item.roTitle || `第${item.number}课`)}</span>
          </a>`).join("")}</ul>
      </section>
      <section class="sidebar-domain">
        <strong class="reading-group-title">高级测试 · ${readingTests.length}</strong>
        <ul class="nav-list">${readingTests.map(item => `
          <li><a href="${readingTestHref(item.number, item.tabs[0])}"
            ${kind === "reading-test" && route.number === item.number ? 'aria-current="page"' : ""}>
            <span>TEST ${item.number}</span>
          </a>`).join("")}</ul>
      </section>
      ${readingDocs.length ? `<section class="sidebar-domain">
        <strong class="reading-group-title">说明与附录</strong>
        <ul class="nav-list">${readingDocs.map(item => `
          <li><a href="${readingDocHref(item.id)}"
            ${kind === "reading-doc" && id === item.id ? 'aria-current="page"' : ""}>
            <span>${safe(item.title)}</span>
          </a>`).join("")}</ul>
      </section>` : ""}`;
  } else if (isLessons) {
    const scoped = courses.filter(lesson => lesson.volume === selectedVolume);
    side.innerHTML = `<div class="volume-switch" aria-label="册次">${Object.entries(volumeNames).map(([volume, label]) => `<a href="#lessons/${volume}" aria-current="${Number(volume) === selectedVolume}">${safe(label)}</a>`).join("")}</div>
      <ul class="nav-list lessons-list">${scoped.map(lesson => `<li><a href="#lesson/${lesson.id}" ${kind === "lesson" && id === lesson.id ? 'aria-current="page"' : ""}>
        <span class="lesson-index">${String(lesson.number).padStart(2, "0")}</span><span>${safe(lesson.title)}</span>
      </a></li>`).join("")}</ul>`;
  } else {
    const groupId = activeGroup();
    const activeDomain = kind === "domain" ? id : byId[groupId]?.domain;
    side.innerHTML = domains.map(domain => `<section class="sidebar-domain" ${accent(domain.color)}>
      <a class="domain-link" href="#domain/${domain.id}" ${domain.id === activeDomain ? 'data-current aria-current="true"' : ""}>
        <strong>${domain.name}</strong><span lang="ro">${domain.romanian}</span>
      </a>
      <ul class="nav-list group-list">${domain.groups.map(groupIdInDomain => {
        const group = byId[groupIdInDomain];
        return `<li>
          <a href="#group/${group.id}" ${accent(group.color)} ${group.id === groupId ? 'data-current aria-current="true"' : ""}>
            <i aria-hidden="true"></i><span>${safe(group.name)}</span><small>${topicCount(group)}</small>
          </a>
          ${group.id === groupId && group.sections.length > 1 ? `<ul class="section-nav">${group.sections.map(section =>
            `<li><a href="#section/${section.id}" ${id === section.id ? 'aria-current="page"' : ""}>${safe(section.name)}</a></li>`).join("")}</ul>` : ""}
        </li>`;
      }).join("")}</ul>
    </section>`).join("");
  }
  side.scrollTop = sideScroll;
  const current = side.querySelector(".lessons-list [aria-current='page'], .nav-list [aria-current='page']");
  if (current) {
    const outer = side.getBoundingClientRect(), inner = current.getBoundingClientRect();
    if (inner.bottom > outer.bottom) side.scrollTop += inner.bottom - outer.bottom + 12;
    if (inner.top < outer.top) side.scrollTop -= outer.top - inner.top + 12;
  }
}

function detailsTitle(title, term = "", smaller = "") {
  return `<header class="details-title"><h3>${safe(title)}</h3>
    ${term ? `<p class="romanian" lang="ro">${safe(term)}</p>` : ""}
    ${smaller ? `<p class="term-note" lang="en">${safe(smaller)}</p>` : ""}
  </header>`;
}

function relatedRows(items, className = "") {
  return `<ul class="detail-links ${className}">${items.map(item =>
    `<li><a href="${safe(item.url)}" ${item.color ? accent(item.color) : ""}>
      ${item.color ? '<i class="relation-dot" aria-hidden="true"></i>' : ""}
      <span><strong>${safe(item.title)}</strong>${item.meta ? `<small>${safe(item.meta)}</small>` : ""}</span>
    </a></li>`).join("")}</ul>`;
}

function detailSection(title, content) {
  return `<section class="detail-section"><h4>${safe(title)}</h4>${content}</section>`;
}

function sourceAnchor(source) {
  return `<a href="${safe(source[1])}" target="_blank" rel="noopener noreferrer">${safe(source[0])}</a>`;
}

function allowedImage(url) {
  return typeof url === "string" && (/^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(url)
    || /^https?:\/\/[^ \t\r\n]+$/.test(url) || /^\.\/[^\u0000-\u0020:]+$/.test(url));
}

function renderMaterial(block) {
  if (block.type === "note") return `<div class="material note"><strong>${safe(block.title)}</strong><p>${safe(block.text)}</p></div>`;
  if (block.type === "table") return `<details class="material"><summary>${safe(block.title)}</summary>
    <div class="table-wrap"><table aria-label="${safe(block.title)}"><thead><tr>${block.columns.map(column => `<th scope="col">${safe(column)}</th>`).join("")}</tr></thead>
    <tbody>${block.rows.map(row => `<tr>${row.map(cell => `<td>${safe(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
  </details>`;
  if (block.type === "exercise") return `<div class="material exercise"><strong>${safe(block.title)}</strong><p>${safe(block.prompt)}</p>
    <details><summary>查看答案</summary><p>${safe(block.answer)}</p></details></div>`;
  if (block.type === "image" && allowedImage(block.src)) {
    return `<figure class="material"><img src="${safe(block.src)}" alt="${safe(block.alt ?? "")}" loading="lazy">
      ${block.title ? `<figcaption>${safe(block.title)}</figcaption>` : ""}</figure>`;
  }
  return "";
}

function renderTopic(topic) {
  const group = byId[topic.group];
  const resources = (materials[topic.id] ?? []).map(renderMaterial).filter(Boolean);
  const locations = topic.lessons.map(item => {
    const lesson = lessons[item.lesson];
    return {
      title: volumeNames[lesson.volume] + " · " + lessonLabel(lesson) + " · p. " + item.page,
      meta: item.label,
      url: routeUrl("lesson", lesson.id, topic.id)
    };
  });
  const connected = near.get(topic.id).map(edge => {
    const other = topics[edge.key];
    const otherGroup = byId[other.group];
    const crossDomain = otherGroup.domain !== group.domain ? domainById[otherGroup.domain].name + " · " : "";
    return { title: other.zh, meta: crossDomain + edge.label, color: otherGroup.color, url: topicHref(other.id) };
  });
  return `<article ${accent(group.color)}>
    <a class="detail-category" href="#group/${group.id}"><i class="relation-dot" aria-hidden="true"></i>${safe(group.name)}</a>
    ${detailsTitle(topic.zh, topic.ro, topic.en)}
    ${route.kind === "lesson" ? `<div class="lesson-actions"><a class="focus-action" href="${lessonHref(route.id)}">本课知识点</a>
      ${route.tab ? `<a class="focus-action" href="${lessonHref(route.id, route.tab)}">返回${safe(tabNames[route.tab])}</a>` : ""}</div>` : ""}
    <section class="pattern-block"><h4>常见结构</h4><p>${safe(topic.pattern)}</p></section>
    ${detailSection("用法", `<p>${safe(topic.note)}</p>`)}
    ${detailSection("例句", `<blockquote class="example"><p lang="ro">${safe(topic.example)}</p><small>${safe(topic.meaning)}</small></blockquote>`)}
    ${topic.tip ? detailSection("复习提示", `<p>${safe(topic.tip)}</p>`) : ""}
    ${topic.exampleBank ? detailSection("教材与课堂例句", `<div class="course-markdown topic-examples">${topic.exampleBank.html}</div>`) : ""}
    ${resources.length || topic.extra ? detailSection("拓展与练习", resources.join("") + (topic.extra ? `<div class="course-markdown">${topic.extra}</div>` : "")) : ""}
    ${connected.length ? detailSection("关联知识点", relatedRows(connected)) : ""}
    ${locations.length ? detailSection("教材位置", relatedRows(locations)) : ""}
    ${topic.refs.length ? detailSection("参考资料", `<ul class="source-list">${topic.refs.map(key => `<li>${sourceAnchor(sources[key])}</li>`).join("")}</ul>`) : ""}
  </article>`;
}

function renderDomain(domain) {
  return `<article ${accent(domain.color)}>
    ${detailsTitle(domain.name, domain.romanian)}
    <p class="pane-note">${safe(domain.hint)}</p>
    ${detailSection("专题", relatedRows(domain.groups.map(id => ({
      title: byId[id].name, meta: byId[id].hint, color: byId[id].color, url: routeUrl("group", id)
    }))))}
  </article>`;
}

function renderGroup(group) {
  return `<article ${accent(group.color)}>
    ${detailsTitle(group.name, group.romanian)}
    <p class="pane-note">${safe(group.hint)}</p>
    ${group.sections.length === 1
      ? detailSection("知识点", relatedRows(group.sections[0].ids.map(id => ({ title: topics[id].zh, meta: topics[id].ro, color: group.color, url: topicHref(id) }))))
      : detailSection("展开分支", relatedRows(group.sections.map(section => ({
        title: section.name, meta: `${section.ids.length} 个知识点`, color: group.color, url: routeUrl("section", section.id)
      }))))}
  </article>`;
}

function renderSection(section) {
  const group = byId[section.group];
  return `<article ${accent(group.color)}>
    <a class="detail-category" href="#group/${group.id}"><i class="relation-dot" aria-hidden="true"></i>${safe(group.name)}</a>
    ${detailsTitle(section.name)}
    ${relatedRows(section.ids.map(id => ({ title: topics[id].zh, meta: topics[id].ro, url: selectTopic(id), color: group.color })))}
  </article>`;
}

function lessonRecordingMarkup(lesson) {
  if (!lesson.audio?.length) return "";
  const choices = Object.entries(recordingGroups).map(([tab, label]) => {
    const tracks = lesson.audio.filter(track => track.tab === tab);
    return tracks.length ? `<optgroup label="${label}">${tracks.map(track =>
      `<option value="${safe(track.id)}">${safe(track.title)}</option>`).join("")}</optgroup>` : "";
  }).join("");
  return `<section class="lesson-recording" aria-labelledby="recording-label">
    <div class="recording-track">
      <label id="recording-label" for="recording-select">本课录音</label>
      <select id="recording-select">${choices}</select>
    </div>
    <div class="recording-controls"><button type="button" data-replay-recording>从头重放</button></div>
    <p class="recording-feedback" role="status" hidden></p>
  </section>`;
}

function showRecordingError() {
  const status = inspector.querySelector(".recording-feedback");
  if (!status) return;
  status.textContent = "录音加载失败。请检查下载的课程文件夹内是否包含本课录音。";
  status.hidden = false;
}

function mountLessonRecording(lesson, tab) {
  const panel = inspector.querySelector(".lesson-recording");
  if (!panel) {
    if (playingTrack) {
      recordingPlayer.pause();
      recordingPlayer.removeAttribute("src");
      recordingPlayer.load();
      playingTrack = null;
    }
    return;
  }
  const select = panel.querySelector("select");
  const retain = playingTrack?.lesson === lesson.id && (playingTrack.tab === tab || !recordingPlayer.paused);
  const preferred = lesson.audio.find(track => track.tab === (tab || "text")) ?? lesson.audio[0];
  select.value = retain ? playingTrack.id : preferred.id;
  const load = () => {
    const track = lesson.audio.find(track => track.id === select.value);
    const needsSource = playingTrack?.lesson !== lesson.id || playingTrack.id !== track.id;
    playingTrack = { lesson: lesson.id, id: track.id, tab };
    if (needsSource) {
      recordingPlayer.pause();
      panel.querySelector(".recording-feedback").hidden = true;
      recordingPlayer.src = track.src;
    }
  };
  panel.querySelector(".recording-controls").prepend(recordingPlayer);
  load();
  if (recordingPlayer.error) showRecordingError();
  select.addEventListener("change", load);
  panel.querySelector("[data-replay-recording]").addEventListener("click", () => {
    recordingPlayer.currentTime = 0;
    recordingPlayer.play().catch(error => {
      if (error.name !== "AbortError") showRecordingError();
    });
  });
}

recordingPlayer.addEventListener("error", showRecordingError);

function renderLesson(lesson) {
  const active = route.tab ?? "";
  const tabs = Object.keys(lesson.tabs);
  const links = [["", "本课概览"], ...tabs.map(tab => [tab, tabNames[tab]])];
  const materialMenu = tabs.length ? `<nav class="lesson-tabs" aria-label="本课材料">
      ${links.map(([tab, label]) => `<a href="${lessonHref(lesson.id, tab)}" ${tab === active ? 'aria-current="page"' : ""}>${safe(label)}</a>`).join("")}
    </nav>` : "";
  const studyTopics = lesson.topics.filter(({ id }) => {
    const topic = topics[id];
    return topic.exampleBank && (active === "expressions"
      ? ["expressions", "phrases"].includes(topic.group) || id === "indef-unknown"
      : active === "grammar" && ["syntax", "adverbials", "expressions", "phrases"].includes(topic.group));
  });
  const studyLinks = studyTopics.length ? detailSection("本课范例与句型", relatedRows(studyTopics.map(({ id, page }) => ({
    title: topics[id].zh, meta: `${topics[id].ro} · p. ${page}`, url: selectTopic(id), color: byId[topics[id].group].color
  })))) : "";
  const proverbsLink = active === "expressions" && lesson.tabs.supplements?.anchors.includes("proverbs")
    ? `<p class="reading-help"><a href="${lessonHref(lesson.id, "supplements", "", "proverbs")}">查看本课教材谚语</a></p>` : "";
  const exerciseIds = active === "exercises" && lesson.tabs.exercises.anchors.includes("textbook-exercises")
    ? lesson.tabs.exercises.anchors.filter(id => /^exercise-\d+$/.test(id)) : [];
  const exerciseMenu = exerciseIds.length ? `<details class="course-example exercise-menu" open>
      <summary>按题号跳转</summary>
      <nav aria-label="教材练习题号">
        ${exerciseIds.map(id => `<a href="${lessonHref(lesson.id, active, "", id)}" aria-label="第 ${id.slice(9)} 题">${id.slice(9)}</a>`).join("")}
        ${lesson.tabs[active].anchors.includes("web-exercises") ? `<a href="${lessonHref(lesson.id, active, "", "web-exercises")}">网页练习</a>` : ""}
      </nav>
    </details>` : "";
  const cultureLink = active === "supplements" && lesson.tabs.supplements.anchors.includes("romania-notes")
    ? `<p class="reading-help"><a href="${lessonHref(lesson.id, active, "", "romania-notes")}">跳到罗马尼亚资料</a></p>` : "";
  const body = active ? `<div class="course-markdown" ${active === "text" ? 'lang="ro"' : ""}>
        ${active === "text" && lesson.vocabulary ? '<p class="reading-help" lang="zh-CN">点带下划线的词查看词形和释义，点句号旁的编号跳到重点句讲解。</p>' : ""}
        ${active === "vocabulary" && lesson.vocabulary ? `<div class="vocab-filter">
          <label for="vocab-filter">查找本课词汇</label>
          <input type="search" id="vocab-filter" placeholder="输入罗语或中文">
          <output id="vocab-count" aria-live="polite">${Object.keys(lesson.vocabulary).length} 条词汇</output>
        </div>` : ""}
        ${studyLinks}
        ${proverbsLink}
        ${exerciseMenu}
        ${cultureLink}
        ${lesson.tabs[active].html}
      </div>` : `${lesson.texts.length === 1 ? "" : `<ul class="text-titles">${lesson.texts.map(title => `<li lang="ro">${safe(title)}</li>`).join("")}</ul>`}
      ${lesson.tabs.text ? "" : '<p class="pane-note">本课课文待录入。</p>'}
      ${detailSection("本课知识点", relatedRows(chapterTopics(lesson).map(item => ({
        title: item.label, meta: `p. ${item.page} · ${topics[item.id].ro}`,
        url: selectTopic(item.id), color: byId[topics[item.id].group].color
      }))))}`;
  return `<article class="lesson-panel">
    <div class="lesson-heading-links">
      <a class="detail-category" href="#lessons/${lesson.volume}">${volumeNames[lesson.volume]} · ${lessonLabel(lesson)} · p. ${lesson.start}</a>
      ${originalPage(lesson.volume, lesson.start, "查看页码文字")}
    </div>
    ${detailsTitle(lesson.title, lesson.texts.length === 1 ? lesson.texts[0] : "")}
    ${lessonRecordingMarkup(lesson)}
    ${materialMenu}${body}
  </article>`;
}

function originalPage(volume, page, label) {
  if (!bookPages[volume]?.[page]) return "";
  return `<a class="textbook-link" href="#lessons/${volume}" aria-haspopup="dialog"
    data-book-volume="${volume}" data-book-page="${page}">${safe(label)}</a>`;
}

function renderVolume(id) {
  const volume = Number(id);
  const appendix = bookAppendices[volume];
  const [glossaryStart, glossaryEnd] = appendix?.vocabulary ?? [];
  const glossaryLabel = appendix ? "全册词汇" : "词汇索引";
  const tabs = [["", "课次"], ["glossary", glossaryLabel]];
  if (appendix) tabs.push(["appendix", "教材附录"]);
  const nav = `<nav class="lesson-tabs" aria-label="${volumeNames[id]}索引">
      ${tabs.map(([tab, label]) =>
        `<a href="#lessons/${id}${tab ? "?tab=" + tab : ""}" ${route.tab === tab ? 'aria-current="page"' : ""}>${label}</a>`).join("")}
    </nav>`;
  let content = '<p class="pane-note">选择圆环中的课号或左侧课名，打开本课材料和语法节点。</p>';
  if (route.tab === "glossary") {
    content = `<div class="course-markdown">
      <h4>${glossaryLabel} · Vocabular</h4>
      <div class="vocab-filter"><label for="volume-word-search">检索${volumeNames[id]}词汇</label>
        <input type="search" id="volume-word-search" placeholder="输入罗语或中文">
        <output id="volume-word-count" aria-live="polite"></output>
      </div>
      <div class="table-wrap"><table><thead><tr><th>罗语</th><th>中文</th><th>课次</th></tr></thead>
      <tbody id="volume-word-rows"></tbody></table></div>
      <div class="glossary-pages" id="volume-word-pages"></div>
      ${appendix ? originalPage(volume, glossaryStart, "按教材页码查看总词表") : ""}
    </div>`;
  } else if (route.tab === "appendix") {
    content = `<div class="course-markdown"><h4>罗马尼亚歌曲 · Cântece românești</h4>
      <p>按印刷页码查看可抄录的歌词。谱例保存在教材存档中。</p>
      <ul>${appendix.songs.map(([page, title]) =>
        `<li>${originalPage(volume, page, title + " · p. " + page) || safe(title)}</li>`).join("")}</ul>
      <p>${originalPage(volume, glossaryStart, `全册总词表 · p. ${glossaryStart}–${glossaryEnd}`)}</p>
      <p><a href="#lessons/${id}?tab=glossary">搜索${volumeNames[id]}词汇</a></p>
    </div>`;
  }
  return `<article>${detailsTitle(volumeNames[id])}${nav}${content}</article>`;
}

function renderGlossaryPage() {
  const input = h("volume-word-search");
  if (!input) return;
  const terms = normalize(input.value).split(" ").filter(Boolean);
  const matched = (volumeGlossaries[route.id] ?? []).filter(entry => {
    const text = normalize(entry.word + " " + entry.meaning);
    return terms.every(term => text.includes(term));
  });
  const pages = Math.max(1, Math.ceil(matched.length / glossaryPageSize));
  glossaryPage = Math.min(glossaryPage, pages - 1);
  const rows = matched.slice(glossaryPage * glossaryPageSize, (glossaryPage + 1) * glossaryPageSize);
  h("volume-word-count").textContent = matched.length + " 条";
  h("volume-word-rows").innerHTML = rows.length ? rows.map(item => `<tr>
    <td lang="ro">${safe(item.word)}</td><td>${safe(item.meaning)}</td>
    <td><a href="${lessonHref(item.lessonId, "vocabulary")}">第${item.number}课</a></td></tr>`).join("") :
    '<tr><td colspan="3">未找到词条</td></tr>';
  h("volume-word-pages").innerHTML = pages > 1 ? `<button type="button" data-glossary-page="-1" ${glossaryPage === 0 ? 'disabled' : ''}>上一页</button>
    <span>${glossaryPage + 1} / ${pages}</span><button type="button" data-glossary-page="1" ${glossaryPage + 1 === pages ? 'disabled' : ''}>下一页</button>` : "";
}

function pageTargets(volume, page, entry) {
  if (entry.targets?.length) return entry.targets;
  const appendix = bookAppendices[volume];
  if (appendix && page >= appendix.vocabulary[0]) return [{ tab: "glossary" }];
  if (appendix && page >= appendix.songs[0][0]) return [];
  const lesson = courses.findLast(item => item.volume === volume && item.start <= page);
  if (!lesson || (lesson.end && page > lesson.end)) return [];
  return Object.keys(lesson.tabs).map(tab => ({ lesson: lesson.id, tab }));
}

async function openBookPage(volume, page) {
  if (!client.data.bookPages) {
    try {
      await loadScript("./backend/book-pages.js");
    } catch {
      return;
    }
    bookPages = client.data.bookPages;
  }
  const entry = bookPages[volume]?.[page];
  if (!entry) return;
  const targets = pageTargets(volume, page, entry);
  h("page-reader-title").textContent = `${volumeNames[volume]} · 教材第 ${page} 页`;
  h("page-reader-content").innerHTML = `
    ${targets.length ? `<section><h3>${entry.targets?.length ? "相关课程文字" : "本课栏目"}</h3>
      <ul class="page-reader-links">${targets.map(target => {
        const href = target.lesson ? lessonHref(target.lesson, target.tab, "", target.anchor) : `#lessons/${volume}?tab=glossary`;
        const label = target.lesson ? `${lessonLabel(lessons[target.lesson])} · ${tabNames[target.tab]}` : "全册词汇索引";
        return `<li><a href="${safe(href)}">${safe(label)}${target.heading ? ` · ${safe(target.heading)}` : ""}</a></li>`;
      }).join("")}</ul></section>` : ""}
    ${entry.text ? `<section><h3>补录文字</h3>
      ${entry.review ? '<p class="pane-note">这页的扫描文字有待校对。</p>' : ""}
      <div class="page-transcript" dir="auto">${safe(entry.text)}</div></section>` : ""}
    ${!entry.text && !targets.length ? '<p class="pane-note">这一页的相关栏目见分册目录。</p>' : ""}`;
  h("page-reader-navigation").innerHTML = [
    [page - 1, "上一页"], [page + 1, "下一页"]
  ].map(([number, label]) => originalPage(volume, number, label)).join("");
  if (!pageReader.open) pageReader.showModal();
  h("page-reader-title").focus({ preventScroll: true });
  pageReader.scrollTop = 0;
}

function renderOverview() {
  return `<article class="start-panel">
    ${detailsTitle("从一个知识点开始", "Gramatica limbii române")}
    ${relatedRows(domains.map(domain => ({
      title: domain.name, meta: domain.romanian + (domain.id === "morphology" ? " · 词类与词形" : " · 词组与句子"),
      url: routeUrl("domain", domain.id), color: domain.color
    })))}
    ${detailSection("常查知识点", relatedRows(shortcuts.map(([id, meta]) => ({
      title: topics[id].zh, meta, url: selectTopic(id), color: byId[topics[id].group].color
    }))))}
  </article>`;
}

const READING_TAB_LABELS = {
  text: "课文", vocab: "词汇", grammar: "语法", practice: "练习",
  communication: "交际用语", phonetics: "语音", exercises: "试题", reading: "阅读对照",
};

function readingDefaultHref(item, kind = "lesson") {
  if (kind === "test") return readingTestHref(item.number, item.tabs[0]);
  return readingLessonHref(item.number, item.tabs[0], item.hasBilingual ? "bilingual" : "ro");
}

function readingPagerLink(href, label, arrow) {
  return href
    ? `<a href="${href}">${arrow} ${label}</a>`
    : "<span></span>";
}

function readingLessonPager(number) {
  const index = readingLessons.findIndex(item => item.number === number);
  const previous = readingLessons[index - 1];
  const next = readingLessons[index + 1];
  let previousHtml = readingPagerLink("", "", "←");
  let nextHtml = readingPagerLink("", "", "→");

  if (previous) {
    previousHtml = readingPagerLink(readingDefaultHref(previous), `第${previous.number}课`, "←");
  }
  if (next) {
    nextHtml = readingPagerLink(readingDefaultHref(next), `第${next.number}课`, "→");
  } else if (number === 34 && readingTests.length) {
    const firstTest = readingTests.find(item => item.number === 1) || readingTests[0];
    nextHtml = readingPagerLink(readingDefaultHref(firstTest, "test"), `TEST ${firstTest.number}`, "→");
  }
  return `<nav class="reading-pager" aria-label="课次翻页">${previousHtml}${nextHtml}</nav>`;
}

function readingTestPager(number) {
  const index = readingTests.findIndex(item => item.number === number);
  const previous = readingTests[index - 1];
  const next = readingTests[index + 1];
  let previousHtml = readingPagerLink("", "", "←");
  let nextHtml = readingPagerLink("", "", "→");

  if (previous) {
    previousHtml = readingPagerLink(readingDefaultHref(previous, "test"), `TEST ${previous.number}`, "←");
  } else if (number === 1 && readingLessons.length) {
    const lastLesson = readingLessons.find(item => item.number === 34) || readingLessons.at(-1);
    previousHtml = readingPagerLink(readingDefaultHref(lastLesson), `第${lastLesson.number}课`, "←");
  }
  if (next) {
    nextHtml = readingPagerLink(readingDefaultHref(next, "test"), `TEST ${next.number}`, "→");
  }
  return `<nav class="reading-pager" aria-label="测试翻页">${previousHtml}${nextHtml}</nav>`;
}

function readingTabs(tabs, hrefFor, activeTab) {
  return `<nav class="lesson-tabs reading-tabs" aria-label="课次栏目">
    ${tabs.map(tab => `<a href="${hrefFor(tab)}" ${tab === activeTab ? 'aria-current="page"' : ""}>
      ${READING_TAB_LABELS[tab] ?? tab}
    </a>`).join("")}
  </nav>`;
}

function readingLoading(title, subtitle = "") {
  return `<article class="reading-panel">
    <a class="detail-category" href="#readings">← 返回补充阅读总览</a>
    ${detailsTitle(title, subtitle)}
    <p class="pane-note">${readingsError ? "阅读内容包加载失败，请重新运行构建后刷新页面。" : "正在加载阅读内容……"}</p>
  </article>`;
}

function renderReadingsHome() {
  return `<article class="reading-panel">
    ${detailsTitle("补充阅读材料", "Lectură suplimentară")}
    <p class="pane-note">源自 Mona Moldoveanu Pologea《Limba română pentru străini》（2010）。已按原书第 1–34 课和 TEST 1–16 归类；每课的词汇、语法、课文、练习和交际表达在对应课次标签中查看。原始 PDF 与 OCR 工作文件保留在本地文件夹，不打入网页资源包。</p>

    ${detailSection(`补充教材课次（${readingLessons.length}）`, `<ul class="reading-lesson-grid">
      ${readingLessons.map(item => `<li><a href="${readingDefaultHref(item)}">
        <span class="reading-lesson-no">${String(item.number).padStart(2, "0")}</span>
        <span class="reading-lesson-name">
          <strong>${safe(item.zhTitle || `第${item.number}课`)}</strong>
          <small lang="ro">${safe(item.roTitle || `Lecția ${item.number}`)}</small>
        </span>
        <span class="reading-badges">${item.tabs.map(tab =>
          `<i>${READING_TAB_LABELS[tab] ?? tab}</i>`).join("")}</span>
      </a></li>`).join("")}
    </ul>`)}

    ${detailSection(`高级测试（${readingTests.length}）`, `<ul class="reading-test-grid">
      ${readingTests.map(item => `<li><a href="${readingDefaultHref(item, "test")}">
        <strong>TEST ${item.number}</strong>
        <span>${item.tabs.map(tab => READING_TAB_LABELS[tab] ?? tab).join(" · ")}</span>
      </a></li>`).join("")}
    </ul>`)}

    ${readingDocs.length ? detailSection("说明与附录", relatedRows(readingDocs.map(item => ({
      title: item.title,
      meta: item.group,
      url: readingDocHref(item.id),
    })))) : ""}
  </article>`;
}

function renderReadingLesson(number, tab, mode) {
  const item = readingLessonByNumber.get(number);
  if (!item) return renderReadingsHome();
  const contentKey = tab === "text"
    ? `lesson-${String(number).padStart(2, "0")}-text${mode === "bilingual" ? "-zh" : ""}`
    : `lesson-${String(number).padStart(2, "0")}-${tab}`;
  const page = readingPages[contentKey];
  if (!page) return readingLoading(readingLessonTitle(item), item.roTitle);

  const modeTabs = tab === "text" && item.hasOriginal && item.hasBilingual
    ? `<nav class="reading-mode-tabs" aria-label="课文语言模式">
        <a href="${readingLessonHref(number, "text", "bilingual")}" ${mode === "bilingual" ? 'aria-current="page"' : ""}>罗中对照</a>
        <a href="${readingLessonHref(number, "text", "ro")}" ${mode === "ro" ? 'aria-current="page"' : ""}>罗马尼亚语原文</a>
      </nav>`
    : "";

  return `<article class="reading-panel">
    <a class="detail-category" href="#readings">补充阅读总览</a>
    ${detailsTitle(readingLessonTitle(item), item.roTitle)}
    ${readingLessonPager(number)}
    ${readingTabs(item.tabs, currentTab => readingLessonHref(number, currentTab,
      currentTab === "text" ? (currentTab === tab ? mode : (item.hasBilingual ? "bilingual" : "ro")) : ""), tab)}
    ${modeTabs}
    <div class="course-markdown reading-content" lang="${mode === "ro" ? "ro" : "zh-CN"}">${page.html}</div>
    ${readingLessonPager(number)}
  </article>`;
}

function renderReadingTest(number, tab) {
  const item = readingTestByNumber.get(number);
  if (!item) return renderReadingsHome();
  const page = readingPages[`test-${String(number).padStart(2, "0")}-${tab}`];
  if (!page) return readingLoading(`TEST ${number}`, "Teste pentru avansați");
  return `<article class="reading-panel">
    <a class="detail-category" href="#readings">补充阅读总览</a>
    ${detailsTitle(`TEST ${number}`, "Teste pentru avansați")}
    ${readingTestPager(number)}
    ${readingTabs(item.tabs, currentTab => readingTestHref(number, currentTab), tab)}
    <div class="course-markdown reading-content" lang="zh-CN">${page.html}</div>
    ${readingTestPager(number)}
  </article>`;
}

function renderReadingDoc(id) {
  const item = readingDocs.find(doc => doc.id === id);
  const page = readingPages[id];
  if (!item) return renderReadingsHome();
  if (!page) return readingLoading(item.title, item.group);
  return `<article class="reading-panel">
    <a class="detail-category" href="#readings">补充阅读总览</a>
    ${detailsTitle(item.title, item.group)}
    <div class="course-markdown reading-content" lang="zh-CN">${page.html}</div>
  </article>`;
}

function showPracticeReference(form, reference, focus = false) {
  const panel = form.querySelector(".practice-reference");
  panel.innerHTML = `<strong>${safe(reference.title)}</strong>${reference.html}`;
  panel.hidden = false;
  if (focus) panel.focus();
}

function showInspector() {
  const key = nodeDetailId();
  const inspection = `${route.kind}/${route.id}/${key}/${route.tab ?? ""}/${route.mode ?? ""}/${route.anchor ?? ""}`;
  if (inspection === lastInspected) return;
  lastInspected = inspection;
  const { kind, id } = route;
  const scroller = h("inspector-scroll");
  if (readingKey) readingPositions.set(readingKey, scroller.scrollTop);
  readingKey = kind === "lesson" && !key && route.tab
    ? `${id}/${route.tab}`
    : (kind.startsWith("reading-") ? `${kind}/${id}/${route.tab ?? ""}/${route.mode ?? ""}` : "");
  if (key) inspector.innerHTML = renderTopic(topics[key]);
  else if (kind === "domain") inspector.innerHTML = renderDomain(domainById[id]);
  else if (kind === "group") inspector.innerHTML = renderGroup(byId[id]);
  else if (kind === "section") inspector.innerHTML = renderSection(sections[id]);
  else if (kind === "lesson") inspector.innerHTML = renderLesson(lessons[id]);
  else if (kind === "lessons") inspector.innerHTML = renderVolume(id);
  else if (kind === "readings") inspector.innerHTML = renderReadingsHome();
  else if (kind === "reading-lesson") inspector.innerHTML = renderReadingLesson(route.number, route.tab, route.mode);
  else if (kind === "reading-test") inspector.innerHTML = renderReadingTest(route.number, route.tab);
  else if (kind === "reading-doc") inspector.innerHTML = renderReadingDoc(id);
  else inspector.innerHTML = renderOverview();

  mountLessonRecording(lessons[id], route.tab);
  scroller.scrollTop = readingPositions.get(readingKey) ?? 0;
  if (kind === "lessons" && route.tab === "glossary") {
    glossaryPage = 0;
    renderGlossaryPage();
  }
  if (!key && route.anchor) {
    h("course-" + route.anchor)?.scrollIntoView({ block: "start" });
  }
  for (const form of inspector.querySelectorAll(".course-practice")) {
    const draft = practiceDrafts.get(form.dataset.practice);
    if (!draft) continue;
    form.elements.attempt.value = draft.value;
    if (draft.reference) showPracticeReference(form, draft.reference);
  }
  h("announcement").textContent = inspector.querySelector("h3")?.textContent ?? "";
}

function loadScript(path) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = path;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(path));
    document.head.append(script);
  });
}

const pendingLessons = new Map();

function ensureLesson(id) {
  const lesson = lessons[id];
  if (!lesson || lesson.tabs) return Promise.resolve();
  if (!pendingLessons.has(id)) {
    pendingLessons.set(id, loadScript(`./backend/lessons/${id}.js`).then(() => {
      if (!lesson.tabs) lesson.tabs = {};
      if (!lesson.vocabulary) lesson.vocabulary = {};
    }).catch(() => {
      lesson.tabs = {};
      lesson.vocabulary = {};
    }));
  }
  return pendingLessons.get(id);
}

let routeRequest = 0;

async function showRoute() {
  const request = ++routeRequest;
  route = readRoute();
  if (route.kind === "lesson") {
    await ensureLesson(route.id);
    if (request !== routeRequest) return;
    route = readRoute();
  }
  if (route.kind === "lessons" && (route.tab === "glossary" || route.tab === "appendix")) {
    await ensureGlossaries();
    if (request !== routeRequest) return;
  }
  if (route.kind === "readings" || route.kind.startsWith("reading-")) {
    await ensureReadings();
    if (request !== routeRequest) return;
    route = readRoute();
  }
  const selected = nodeDetailId();
  const isReadingRoute = route.kind === "readings" || route.kind.startsWith("reading-");
  const courseMaterial = !selected && (route.kind === "lesson" || route.kind === "lessons");
  const detailLabel = isReadingRoute ? "补充阅读" : (courseMaterial ? "课程材料" : "知识详情");
  h("inspector-label").textContent = detailLabel;
  h("detail-kicker").textContent = isReadingRoute
    ? "补充阅读 · Lectură suplimentară"
    : (courseMaterial ? "课程材料 · Materiale de curs" : "语法图谱 · Gramatică");
  workspace.dataset.reading = String(isReadingRoute);
  const nextKey = viewKey(route);
  if (scene?.key !== nextKey) {
    scene = buildScene(route, scene);
    orbit.setScene(scene);
    renderHeading();
  }
  if (route.kind === "lessons") selectedVolume = Number(route.id);
  if (route.kind === "lesson") selectedVolume = lessons[route.id].volume;
  const currentHash = location.hash || "#map";
  if (currentHash !== previousHash) {
    renderSidebar();
    setNavigation(false);
    setDetail(!!selected || route.kind === "lesson" || !!route.tab || isReadingRoute);
  }
  h("graph-return").hidden = scene.mode !== "focus";
  showInspector();
  previousHash = currentHash;
}

function activateNode(key) {
  const node = scene.nodes.find(candidate => candidate.key === key);
  if (!node) return;
  if (node.edge) {
    location.hash = "#map";
    return;
  }
  if (key === scene.core) {
    setDetail(true);
    return;
  }
  const [rawKind, id] = key.split(":");
  const kind = { d: "domain", g: "group", s: "section", v: "lessons", l: "lesson" }[rawKind];
  if (rawKind === "t") navigate(selectTopic(id));
  else if (kind) navigate(routeUrl(kind, id));
}

function navigate(hash) {
  if (hash === location.hash) setDetail(true);
  else location.hash = hash;
}

let searchRequest = 0;

function hideSearch() {
  searchRequest++;
  results.hidden = true;
}

async function showSearch() {
  const text = searchInput.value;
  const query = normalize(text);
  h("clear-search").hidden = !text;
  h("search-shortcut").hidden = !!text;
  if (!query) {
    hideSearch();
    return;
  }
  const request = ++searchRequest;
  if (!Array.isArray(client.data.searchRecords)) {
    results.innerHTML = '<p class="search-summary" role="status">正在载入检索索引，首次搜索需要一点时间…</p>';
    results.hidden = false;
  }
  try {
    const { hits, total } = await client.search(text);
    if (request !== searchRequest) return;
    results.innerHTML = total
      ? `<p class="search-summary" role="status">${total} 条结果${total > hits.length ? " · 前 " + hits.length + " 条" : ""}</p>
        <ul>${hits.map(record => `<li><a href="${record.url}" ${accent(record.color)}
          ${record.page ? `data-book-volume="${record.volume}" data-book-page="${record.page}" aria-haspopup="dialog"` : ""}>
          <i class="relation-dot" aria-hidden="true"></i><span><strong>${safe(record.title)}</strong><small lang="ro">${safe(record.subtitle)}</small></span>
          <span class="result-kind">${safe(record.kind)}</span>
        </a></li>`).join("")}</ul>`
      : '<p class="search-summary" role="status">没有匹配项。试试「音变」、in loc sa 或「第二册第18课」。</p>';
  } catch {
    if (request !== searchRequest) return;
    results.innerHTML = '<p class="search-summary" role="status">搜索暂时不可用。请刷新本地课程。</p>';
  }
  results.hidden = false;
}

function clearSearch() {
  searchInput.value = "";
  showSearch();
}

function setNavigation(open) {
  if (!open && narrow.matches && sidebar.contains(document.activeElement)) directoryButton.focus({ preventScroll: true });
  workspace.toggleAttribute("data-nav", open);
  sidebar.inert = narrow.matches && !open;
  directoryButton.setAttribute("aria-expanded", open);
}

function setDetail(open) {
  if (open) setNavigation(false);
  if (open === detailOpen) return;
  if (!open && detailPane.contains(document.activeElement)) h("graph-stage").focus({ preventScroll: true });
  detailOpen = open;
  workspace.dataset.detail = open ? "open" : "closed";
  detailPane.inert = !open;
}

const graphSize = new ResizeObserver(() => {
  graphPanel.classList.toggle("is-compact", h("graph-stage").clientWidth < 620);
});
graphSize.observe(h("graph-stage"));
narrow.addEventListener("change", () => setNavigation(false));

h("map-nav").addEventListener("click", () => {
  setNavigation(false);
  setDetail(false);
});
h("lesson-nav-link").addEventListener("click", () => setNavigation(false));
closeDetailButton.addEventListener("click", () => {
  setDetail(false);
  h("graph-stage").focus({ preventScroll: true });
});
directoryButton.addEventListener("click", event => {
  const open = !workspace.hasAttribute("data-nav");
  setNavigation(open);
  if (open && !event.detail) {
    const current = sidebar.querySelector("[aria-current='page'], a[data-current]") ?? sidebar.querySelector("a");
    current?.focus({ preventScroll: true });
  }
});
h("close-sidebar").addEventListener("click", () => {
  setNavigation(false);
  directoryButton.focus({ preventScroll: true });
});
document.addEventListener("click", event => {
  if (!workspace.hasAttribute("data-nav")) return;
  if (sidebar.contains(event.target) || directoryButton.contains(event.target)) return;
  setNavigation(false);
});
inspector.addEventListener("input", event => {
  if (event.target.id === "volume-word-search") {
    glossaryPage = 0;
    renderGlossaryPage();
  }
  const field = event.target;
  if (field.id === "vocab-filter") {
    const terms = normalize(field.value).split(" ").filter(Boolean);
    let matches = 0;
    for (const row of inspector.querySelectorAll(".course-vocabulary-table tbody tr")) {
      row.hidden = !terms.every(term => normalize(row.textContent).includes(term));
      if (!row.hidden) matches++;
    }
    h("vocab-count").textContent = matches + " 条词汇";
    return;
  }
  const form = field.closest(".course-practice");
  if (!form) return;
  field.setCustomValidity("");
  const key = form.dataset.practice;
  practiceDrafts.set(key, { ...practiceDrafts.get(key), value: field.value });
});

inspector.addEventListener("submit", async event => {
  const form = event.target.closest(".course-practice");
  if (!form) return;
  event.preventDefault();
  const field = form.elements.attempt;
  const attempt = field.value;
  if (!attempt.trim()) {
    field.setCustomValidity("请先输入作答内容。");
    field.reportValidity();
    return;
  }
  const key = form.dataset.practice;
  const button = form.querySelector('button[type="submit"]');
  const status = form.querySelector(".practice-status");
  if (button.disabled) return;
  button.disabled = true;
  status.hidden = true;
  try {
    const reference = await client.submit(key, attempt);
    practiceDrafts.set(key, { value: practiceDrafts.get(key)?.value ?? attempt, reference });
    if (form.isConnected) showPracticeReference(form, reference, true);
  } catch (error) {
    status.textContent = error.message || "读取参考内容失败，请重试。";
    status.hidden = false;
  } finally {
    button.disabled = false;
  }
});

inspector.addEventListener("click", event => {
  const pageButton = event.target.closest("[data-glossary-page]");
  if (pageButton) {
    glossaryPage += Number(pageButton.dataset.glossaryPage);
    renderGlossaryPage();
    return;
  }
  const button = event.target.closest(".reading-term");
  if (!button || route.kind !== "lesson") return;
  const current = button.getAttribute("aria-expanded") === "true";
  inspector.querySelector(".reading-term[aria-expanded='true']")?.setAttribute("aria-expanded", "false");
  inspector.querySelector(".reader-gloss")?.remove();
  if (current) return;
  const entry = lessons[route.id].vocabulary?.[button.dataset.term];
  if (!entry) return;
  const gloss = document.createElement("div");
  gloss.className = "reader-gloss";
  gloss.setAttribute("role", "status");
  gloss.id = "reader-gloss";
  gloss.innerHTML = `<p><strong lang="ro">${safe(entry.word)}</strong> <span lang="zh-CN">${safe(entry.meaning)}</span></p>
    ${entry.notes ? `<small>${safe(entry.notes)}</small>` : ""}`;
  const block = button.closest("blockquote, p, ul, ol, .table-wrap, h4, h5, h6");
  (block ?? button).after(gloss);
  button.setAttribute("aria-expanded", "true");
  gloss.scrollIntoView({ block: "nearest" });
});
workspace.addEventListener("click", event => {
  const link = event.target.closest(".sidebar a, .graph-heading a");
  if (link?.hash !== location.hash) return;
  setNavigation(false);
  if (nodeDetailId() || route.kind === "lesson" || route.tab || route.kind === "readings" || route.kind.startsWith("reading-")) setDetail(true);
});

searchInput.addEventListener("input", event => {
  if (!event.isComposing) showSearch();
});
searchInput.addEventListener("compositionend", showSearch);
searchInput.addEventListener("focus", showSearch);
searchInput.addEventListener("keydown", event => {
  if (event.key === "ArrowDown" && !results.hidden) {
    const first = results.querySelector("a");
    if (first) {
      event.preventDefault();
      first.focus();
    }
  }
});
h("search-form").addEventListener("submit", event => {
  event.preventDefault();
  results.querySelector("a")?.click();
});
results.addEventListener("click", event => {
  const item = event.target.closest("a");
  if (!item) return;
  clearSearch();
  if (item.dataset.bookPage) return;
  if (item.hash === location.hash) setDetail(true);
  h("graph-stage").focus({ preventScroll: true });
});
searchInput.addEventListener("focus", () => client.preloadSearch?.(), { once: true });
h("clear-search").addEventListener("click", () => {
  clearSearch();
  searchInput.focus();
});
h("search-wrap").addEventListener("focusout", event => {
  if (!h("search-wrap").contains(event.relatedTarget)) hideSearch();
});
document.addEventListener("click", event => {
  if (!h("search-wrap").contains(event.target)) hideSearch();
  const link = event.target.closest("[data-book-page]");
  if (!link) return;
  event.preventDefault();
  openBookPage(Number(link.dataset.bookVolume), Number(link.dataset.bookPage));
});
pageReader.addEventListener("click", event => {
  if (event.target.closest(".page-reader-links a")) pageReader.close();
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    if (h("references").open || pageReader.open) return;
    if (!results.hidden) hideSearch();
    else if (workspace.hasAttribute("data-nav")) setNavigation(false);
    else if (detailOpen) setDetail(false);
    else if (scene.mode === "focus") location.hash = "#map";
  } else if (event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey
    && !event.target.closest("input, textarea, [contenteditable], dialog[open]")) {
    event.preventDefault();
    searchInput.focus();
  }
});

h("references-content").innerHTML = `<p>教材位置采用印刷页码。图谱汇集已录入的课次与补充的语法例句。</p>
  <ul class="sources-list">${Object.values(sources).map(source => `<li>${sourceAnchor(source)}<p>${safe(source[2])}</p></li>`).join("")}</ul>`;
h("reference-button").addEventListener("click", () => h("references").showModal());
window.addEventListener("hashchange", showRoute);
showRoute().finally(() => {
  h("startup-status").hidden = true;
});
