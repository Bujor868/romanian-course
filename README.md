# 新编大学罗马尼亚语 · 课程学习项目

将两册课次、课文、词汇、搭配、语法和练习连在同一个离线网页里。语法图谱沿用 **词法（Morfologie）** 和 **句法（Sintaxă）** 两条主线。图中实线表示层级，虚线表示知识点之间的联系。

## 在线访问

课程网页已发布在 GitHub Pages：**<https://bujor868.github.io/romanian-course/>**（仓库 `Bujor868/romanian-course`）。学生直接用浏览器打开即可，不需要下载任何文件。首屏约 1 MB，教材原页与录音在点击时才加载。

更新内容后重新上线：

```sh
python3 build.py
rsync -a index.html README.md robots.txt textbook audio/index.json dist/
rsync -a audio/vol-01 audio/vol-02 dist/audio/
cd dist && git add -A && git commit -m "更新课程内容" && git push
```

`dist/` 是发布目录，完全由 `build.py` 生成，可以随时删除重建。第一次在新机器上更新时，先在项目里执行 `git clone https://github.com/Bujor868/romanian-course.git dist`，再把上面命令里的文件同步进去。推送后 GitHub Pages 约一分钟内自动重建。

站点根目录的 `robots.txt` 禁止搜索引擎抓取，课程只通过分享链接进入。GitHub Pages 本身不提供密码或登录，凡是拿到链接的人都能打开；需要真正限制访问时，只能改用支持访问控制（如 Cloudflare Access 邮箱验证）的托管方式。

## 打开课程

1. 下载并解压项目文件夹。
2. 用浏览器打开解压目录里的 **index.html**。播放录音需要同层的 `audio/` 文件夹，点开教材原页需要同层的 `textbook/` 文件夹，三者可离线使用。
3. 从「课次目录」选择第一册语音导入和第 1–20 课，或第二册第 1–21 课。课文中带下划线的词可点读，编号连接重点句解析。展开「中文参考」可核对理解。点击语法链接会聚焦图谱，右栏可回到原阅读位置。
4. 顶部搜索支持罗语和中文，罗语搜索兼容不带变音符号的输入。在第一册「练习」里可按教材题号跳转。在两册写作题输入作答后，点「提交并查看参考范文」对照。
5. 点击「第一册」或「第二册」打开对应的分册索引。可按「全册词汇」跨课检索，或从「教材附录」打开歌曲和教材总词表。每课均可打开对应的教材原页。
6. 从「搭配与熟语」展开逐课案例，或点「查看本课教材谚语」。点语法节点后，在「教材与课堂例句」查看原句、引导方式和课堂对照。可直接检索 `ca și cum`、`în ruptul capului` 或「例外状语」。
7. 进入有录音的课次，在课名下使用「本课录音」选课文、词汇或其他音轨。点播放器的三角形播放，再点暂停。「从头重放」回到当前音轨开头。打开词汇、练习或补充阅读时，播放器可切到当前栏目对应的音轨。

两册共 168 段录音，覆盖语音导入及全部 41 课。其中有 61 段课文、41 段词汇、21 段词组与表达、14 段语音和朗读练习及听写、31 段补充阅读。第一册第 7 课《La telefon》的原录音从第二次接通的“Alo? Salut, Mihai!”起，前几句可参照网页课文。

**第一册**含语音导入及第 1–20 课。逐课录入主课文与中文参考、972 条按课收录的词汇、搭配、57 条重点句讲解和第 11–20 课补充阅读。234 组教材原题已转成可搜索和复制的文字，保留原题编号、印刷页码及扫描页链接，另有 84 道网页练习。原书的斜体、下划线和重音可对照扫描页。朗读、跟读和听写可使用原配录音或教师朗读。

**第二册**全 21 课已整合，含主课文、词汇、词组与熟语、语法和重点句、练习与参考、补充阅读。全册有 1496 条按课收录的词汇、126 条重点句讲解、299 组教材练习。21 课的罗语补充阅读与「罗马尼亚资料」均可在网页阅读和检索。部分长题的小题逐项参看教材原页，网页提供练习示例、答题框与参考。第 16 课保留构词实验室的词族、派生和自测。

两册共配 8 篇写作范文及句型提示，对应第一册第 15、16、18、20 课和第二册第 2、15、16 课。第一册第 18 课的二选一分别配有范文。

两册教材扫描件嵌入离线网页，第一册印刷第 1–338 页、第二册第 1–448 页均可打开。新闻媒体、人口、票务等课文资料按所收教材的时代背景阅读。校对词形时参考 [DOOM³](https://doom.lingv.ro/) 和 dexonline 汇录的 [absolvi](https://dexonline.ro/definitie/absolvi)、[reflecta](https://dexonline.ro/definitie/reflecta)、[seminar](https://dexonline.ro/definitie/seminar) 和 [nivel](https://dexonline.ro/definitie/nivel)。

范例库包括两册逐课的搭配例句、第一册教材课堂用语、70 则教材谚语和第二册固定词组及熟语专节。句法按第二册的句子成分顺序整理，常用引导形式旁有例句、中文分析和英语提示。专节例句标有教材印刷页码，课堂例句用来练习替换与辨析。

语法图谱有 140 个知识点和 311 条关联，两册各课都可通过课次目录或对应的语法知识点打开。


## 教师编辑文件

| 文件或文件夹 | 用途 |
| --- | --- |
| `index.html` | 由构建脚本生成的离线网页，与 `audio/`、`textbook/` 一起分发可播放录音、打开教材原页 |
| `textbook/vol-01.pdf`、`textbook/vol-02.pdf` | 构建时从 `content/lessons/*/textbook.pdf` 复制的教材扫描件，点「查看教材原页」时才下载对应页 |
| `audio/vol-01/`、`audio/vol-02/` | 按课次排列的录音。每篇课文和补充阅读分别放在 `text-XX/` 和 `supplement-XX/` 文件夹里 |
| `audio/index.json` | 课次、录音标题、对应栏目、文件路径和原合辑切分时间 |
| `content/lessons/vol-01/index.md`、`vol-02/index.md` | 分册目录、罗语课文题目和打印版教材页码 |
| `content/lessons/vol-02/lesson-01/` 至 `vol-02/lesson-21/` | 第二册课次，每种材料单独一个 Markdown 文件 |
| `content/lessons/vol-01/lesson-00/` 至 `vol-01/lesson-20/` | 第一册语音导入和各课的可编辑材料 |
| 两个分册文件夹的 `textbook.pdf` | 教材扫描原件，作为课文、习题、阅读和附录页码链接的底稿 |
| `content/grammar/*.md` | 按专题组织的知识点及 `relations.md` 跨专题关联表 |
| `content/examples/*.md` | 随图谱节点打开的句法词组、固定词组、熟语与各类句法范例 |
| `content/lessons/vol-01/expression-examples.md`、`vol-02/expression-examples.md` | 各册逐课的课堂搭配例句和教材例句补录 |
| `content/grammar/taxonomy.json` | 编辑主分支下的专题、显示顺序、颜色及总图预览节点 |
| `content/grammar/sources.json` | 参考资料列表，知识点可以引用资料 ID |
| `content/grammar/textbook-examples.json`、`materials.json` | 从原型迁入的教材例句页码和既有拓展 |
| `templates/` | 课次材料模板以及语法节点填写模板 |
| `web/` | 网页母版 `index.template.html`、样式 `style.css`、图谱 `graph.js` 和交互 `app.js` |
| `build.py`、`tools/course_markdown.py` | 校验数据并把课程内容、图谱和样式打包进 `index.html` |

## 给一课添加课文与练习

编辑 Markdown 时使用 UTF-8。添加新课次时，先在分册索引登记课次，再将下面示例中的编号换成新课次的编号，生成空白模板。

```sh
python3 build.py --new-lesson 1-21
```

Windows 可把 `python3` 换成 `py -3`。首次构建需要 Python 3.9 或更新的版本。编辑和构建均可离线完成，构建使用 Python 标准库。

| 文件 | 放入的内容 |
| --- | --- |
| `text.md` | 罗语课文标题和正文。建议按原文分段 |
| `vocabulary.md` | 词条 ID、罗语、中文、词形与搭配 |
| `expressions.md` | 搭配、熟语、词组和使用场景 |
| `grammar.md` | 本课重点句拆解、中文讲解和有助理解的英语提示 |
| `exercises.md` | 练习和提交后显示的参考答案 |
| `supplements.md` | 拓展阅读、对话、图片及补充材料 |

只含填写提示或空行的文件会隐去。新增目录以外的课次时，先在该册 `index.md` 里照邻课登记课名、起始页、课文题目和知识点。课程 ID 如 `2-18`，材料目录对应 `vol-02/lesson-18`。

## 建立交互内链

| 要实现的功能 | Markdown 示例 |
| --- | --- |
| 让课文里的词可点读 | `[[v:traversa\|traversează]]`，当课的词汇表有 `traversa` 这一行 |
| 点击语法形式聚焦图谱 | `[[circ-opposition\|în loc să]]` |
| 打开本册教材原页 | `[[p:14\|教材第 14 页]]`，使用印刷页码 |
| 打开指定册的原页 | `[[p:1-14\|第一册第 14 页]]`，在印刷页码前写明册号 |
| 跳到本课重点句讲解 | `[[s:s1\|句1]]`，语法文件中对应标题以 `{#s1}` 结尾 |
| 隐藏中文参考译文 | 将 `:::translation`、中文译文和 `:::` 分行书写 |
| 连接到另一课 | `[[l:2-18\|第 18 课]]` |
| 嵌入离线图片 | `![八达岭城墙](img/badaling.jpg)`，图片放在当课文件夹的 `img/` 中 |
| 设置练习参考答案 | 将 `:::answer`、答案和 `:::` 分行书写 |
| 设置作答后显示的写作范文 | 将 `:::model`、范文和 `:::` 分行书写，在范文区块前放题面和提示 |
| 保留题面换行和填空线 | 将 `:::transcript`、题面和 `:::` 分行书写，空格处用 `____` |
| 折叠一组例句 | 将 `:::fold 教材例句`、例句正文和 `:::` 分行书写 |

源码支持标题、段落、表格、列表、引用、强调、课程内链及链接。新增图片可用 PNG、JPG、WebP 或 GIF。含图的离线网页会随图片体积增大。

## 给图谱添加语法点

1. 在相应专题的 Markdown 文件里，找到含有 `{#分支-id}` 的二级标题。复制 `templates/topic.md` 的内容到该分支下，填入新节点的名称和英、罗语术语。
2. 用稳定的英文小写 ID 给节点编号。填写结构、用法、罗语例句和中文译文。用“关联”字段填已有知识点 ID，或在 `relations.md` 中给连线写明关系。例如 `pron-acc-weak` 和 `attribute` 的联系是定语从句中的宾格短形式。
3. 在册次目录的「教材知识点」表里填写这个 ID、印刷页码和原教材标题。网页上的教材位置会自动从目录回填。长讲解、练习和图片可写在该节点的四级标题「拓展」下。

## 补充范例

- 给图谱节点添加范例时，在 `content/examples/` 下的相应 Markdown 中找到该节点的二级标题，如 `## 固定副词词组 {#adv-phrase}`。可加入教材原句、页码和课堂变式。
- 给一课添加搭配例句时，在该册的 `expression-examples.md` 中找到相应课号，如 `{#2-18}`。内容显示在此课「搭配与熟语」页，也可全站检索。
- 教材谚语可在本课 `supplements.md` 中编辑。保留标题锚点 `{#proverbs}`，便于从「搭配与熟语」页直接打开。

## 添加一段录音

1. 把 MP3 放入 `audio/` 里对应的分册与课次文件夹。新增的课文音轨可用 `text-02/reading.mp3` 这样的路径和文件名。
2. 在 `audio/index.json` 的对应课次下登记 `id`、`title`、`tab` 和 `file`。`file` 从 `audio/` 内部开始写，`tab` 使用 `text`、`vocabulary`、`expressions`、`exercises` 或 `supplements`。
3. 运行校验和构建命令。分发时把 `index.html` 与整个 `audio/`、`textbook/` 放在同一目录。

## 校验并生成离线网页

在项目目录打开终端并运行下列命令。

```sh
python3 build.py --check
python3 build.py
```

脚本会检查重复 ID、未知知识点、找不到的词汇、图片或录音，以及主要材料格式。校验通过后，构建会更新顶层 `index.html`，并把两册教材扫描件复制到 `textbook/`；网页首屏因此只加载约 4 MB，教材原页在点击时才按需读取。教师端可以继续编辑 Markdown、录音索引和网页母版。

需要把整站压成一个 HTML 文件分发时，加 `--inline-textbook` 构建，教材扫描件会以 base64 嵌入 `index.html`（体积约 46 MB，首次打开变慢）：

```sh
python3 build.py --inline-textbook
```
