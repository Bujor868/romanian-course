(() => {
  "use strict";

  const data = globalThis.romanianCourse;
  const localFile = location.protocol === "file:";
  // 静态部署时数据文件自带检索索引，直接在前端检索，不依赖本地服务端接口。
  const offline = localFile || Array.isArray(data.searchRecords);
  const normalize = value => String(value).toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")
    .replace(/[’‘'"“”。，、.,!?！？·:：/()（）–—-]/gu, " ").replace(/\s+/g, " ").trim();

  async function json(url, options) {
    const reply = await fetch(url, options);
    const result = await reply.json();
    if (!reply.ok) throw new Error(result.message || "课程数据暂时无法读取。");
    return result;
  }

  function searchSnapshot(query) {
    const terms = query.split(" ");
    const matches = [];
    for (const record of data.searchRecords) {
      const { key, label, structure, body, ...display } = record;
      if (!terms.every(word => label.includes(word) || structure.includes(word) || body.includes(word))) continue;
      const rank = 30 * (key === query) + 15 * label.includes(query) + 7 * structure.includes(query) + 2 * body.includes(query);
      matches.push({ rank, display });
    }
    matches.sort((a, b) => b.rank - a.rank);
    return { total: matches.length, hits: matches.slice(0, 40).map(hit => hit.display) };
  }

  globalThis.courseClient = {
    data,
    normalize,
    async search(text) {
      return offline ? searchSnapshot(normalize(text)) : json("./api/search?" + new URLSearchParams({ q: text }));
    },
    async submit(id, attempt) {
      if (!offline) {
        return json("./api/practice", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id, attempt }),
        });
      }
      const reference = data.practiceReferences[id];
      if (!reference) throw new Error("找不到这道题的参考内容。");
      return reference;
    },
  };
})();
