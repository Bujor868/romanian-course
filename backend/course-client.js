(() => {
  "use strict";

  const data = globalThis.romanianCourse;
  const localFile = location.protocol === "file:";
  const normalize = value => String(value).toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")
    .replace(/[’‘'"“”。，、.,!?！？·:：/()（）–—-]/gu, " ").replace(/\s+/g, " ").trim();

  async function json(url, options) {
    const reply = await fetch(url, options);
    const result = await reply.json();
    if (!reply.ok) throw new Error(result.message || "课程数据暂时无法读取。");
    return result;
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

  // 检索索引与练习参考答案按需加载，首屏只读取图谱和课次目录需要的数据。
  let recordsReady = Array.isArray(data.searchRecords);
  let recordsLoading = null, recordsFailed = false;
  function ensureRecords() {
    if (recordsReady) return Promise.resolve();
    if (recordsFailed) return Promise.reject(new Error("检索索引不可用"));
    recordsLoading ??= loadScript("./backend/search-index.js")
      .then(() => {
        recordsReady = Array.isArray(data.searchRecords);
        if (!recordsReady) recordsFailed = true;
      }, error => { recordsFailed = true; throw error; })
      .finally(() => { recordsLoading = null; });
    return recordsLoading;
  }

  let practicesLoading = null, practicesFailed = false;
  function ensurePractices() {
    if (data.practiceReferences) return Promise.resolve();
    if (practicesFailed) return Promise.reject(new Error("参考答案不可用"));
    practicesLoading ??= loadScript("./backend/practice.js")
      .catch(error => { practicesFailed = true; throw error; })
      .finally(() => { practicesLoading = null; });
    return practicesLoading;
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
    preloadSearch() {
      ensureRecords().catch(() => {});
    },
    async search(text) {
      try {
        await ensureRecords();
        if (!Array.isArray(data.searchRecords)) throw new Error("检索索引未加载");
        return searchSnapshot(normalize(text));
      } catch (error) {
        if (localFile) throw error;
        return json("./api/search?" + new URLSearchParams({ q: text }));
      }
    },
    async submit(id, attempt) {
      try {
        await ensurePractices();
        const reference = data.practiceReferences?.[id];
        if (!reference) throw new Error("找不到这道题的参考内容。");
        return reference;
      } catch (error) {
        if (localFile) throw error;
        return json("./api/practice", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id, attempt }),
        });
      }
    },
  };
})();
