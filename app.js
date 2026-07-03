(function () {
  const STORAGE_KEY = "auto-ledger.entries.v1";
  const CATEGORIES = ["餐饮", "交通", "购物", "住房", "娱乐", "医疗", "教育", "其他"];
  const CATEGORY_KEYWORDS = {
    "餐饮": ["餐", "饭", "咖啡", "奶茶", "外卖", "美团", "饿了么", "星巴克", "麦当劳", "肯德基", "餐厅"],
    "交通": ["滴滴", "地铁", "公交", "高铁", "火车", "机票", "停车", "加油", "打车", "出行"],
    "购物": ["淘宝", "天猫", "京东", "拼多多", "超市", "便利店", "商场", "购物", "抖音"],
    "住房": ["房租", "物业", "水费", "电费", "燃气", "宽带"],
    "娱乐": ["电影", "会员", "游戏", "音乐", "视频", "演出"],
    "医疗": ["医院", "药", "挂号", "体检", "诊所"],
    "教育": ["课程", "书", "培训", "学费", "考试"]
  };

  const $ = (id) => document.getElementById(id);
  const form = $("entryForm");
  const entryList = $("entryList");
  let entries = loadEntries();

  function loadEntries() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    } catch {
      return [];
    }
  }

  function saveEntries() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  }

  function formatMoney(value) {
    return "¥" + Number(value || 0).toFixed(2);
  }

  function localDateKey(date) {
    const d = date ? new Date(date) : new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function createId() {
    if (crypto && typeof crypto.randomUUID === "function") return crypto.randomUUID();
    return `entry-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  function toDatetimeLocal(date) {
    const d = date ? new Date(date) : new Date();
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 16);
  }

  function parseChineseDate(text) {
    const normalized = text.replace(/[年月]/g, "-").replace(/[日]/g, " ");
    const full = normalized.match(/(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (full) {
      return new Date(Number(full[1]), Number(full[2]) - 1, Number(full[3]), Number(full[4]), Number(full[5]), Number(full[6] || 0));
    }
    const monthDay = normalized.match(/(\d{1,2})[-/.](\d{1,2})\s+(\d{1,2}):(\d{2})/);
    if (monthDay) {
      const now = new Date();
      return new Date(now.getFullYear(), Number(monthDay[1]) - 1, Number(monthDay[2]), Number(monthDay[3]), Number(monthDay[4]));
    }
    const time = normalized.match(/(\d{1,2}):(\d{2})/);
    if (time) {
      const now = new Date();
      return new Date(now.getFullYear(), now.getMonth(), now.getDate(), Number(time[1]), Number(time[2]));
    }
    return new Date();
  }

  function parseBillText(text) {
    const normalizedText = text.replace(/\\n/g, "\n");
    const compact = normalizedText.replace(/\s+/g, " ").trim();
    const lines = normalizedText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const amountMatch =
      compact.match(/(?:付款金额|实付|支付金额|金额|合计|共计)[^0-9¥￥-]*(?:¥|￥|RMB|CNY)?\s*(-?\d+(?:\.\d{1,2})?)/) ||
      compact.match(/(?:¥|￥|RMB|CNY)\s*(-?\d+(?:\.\d{1,2})?)/) ||
      compact.match(/(-?\d+(?:\.\d{1,2})?)\s*元/);
    const amount = amountMatch ? Math.abs(Number(amountMatch[1])) : "";
    const method = /支付宝|花呗|余额宝/.test(compact) ? "支付宝" : /微信|零钱|零钱通/.test(compact) ? "微信" : "其他";
    const merchantLine = lines.find((line) => /商户|收款方|付款给|商品|说明|交易对象|对方/.test(line));
    const candidateLine = lines.find((line) => !/[¥￥]\s*\d|支付成功|交易成功|付款成功|当前状态|账单详情|订单号|单号|时间|支付方式/.test(line));
    const merchant = cleanMerchant(merchantLine || candidateLine || "未命名消费");
    return {
      amount,
      merchant,
      category: inferCategory(merchant + " " + compact),
      paymentMethod: method,
      spentAt: toDatetimeLocal(parseChineseDate(compact)),
      rawText: normalizedText
    };
  }

  function cleanMerchant(value) {
    return value
      .replace(/^(商户|收款方|付款给|商品|说明|交易对象|对方)[:：]?\s*/, "")
      .replace(/当前状态|支付成功|交易成功|付款成功/g, "")
      .trim()
      .slice(0, 80) || "未命名消费";
  }

  function inferCategory(text) {
    for (const category of CATEGORIES) {
      const keywords = CATEGORY_KEYWORDS[category] || [];
      if (keywords.some((keyword) => text.includes(keyword))) return category;
    }
    return "其他";
  }

  function fillForm(data) {
    $("entryId").value = data.id || "";
    $("amount").value = data.amount || "";
    $("merchant").value = data.merchant || "";
    $("category").value = data.category || "其他";
    $("paymentMethod").value = data.paymentMethod || "其他";
    $("spentAt").value = data.spentAt || toDatetimeLocal();
    $("rawText").value = data.rawText || "";
    $("formTitle").textContent = data.id ? "编辑记录" : "新增记录";
  }

  function resetForm() {
    form.reset();
    fillForm({ spentAt: toDatetimeLocal(), category: "餐饮", paymentMethod: "微信" });
  }

  function render() {
    entries.sort((a, b) => new Date(b.spentAt) - new Date(a.spentAt));
    renderSummary();
    renderFilters();
    renderList();
  }

  function renderSummary() {
    const now = new Date();
    const monthKey = localDateKey(now).slice(0, 7);
    const todayKey = localDateKey(now);
    const monthExpense = entries.filter((entry) => entry.spentAt.startsWith(monthKey)).reduce((sum, entry) => sum + Number(entry.amount), 0);
    const todayExpense = entries.filter((entry) => entry.spentAt.startsWith(todayKey)).reduce((sum, entry) => sum + Number(entry.amount), 0);
    $("monthExpense").textContent = formatMoney(monthExpense);
    $("todayExpense").textContent = formatMoney(todayExpense);
    $("recordCount").textContent = entries.length;
  }

  function renderFilters() {
    const selected = $("categoryFilter").value;
    $("categoryFilter").innerHTML = '<option value="">全部分类</option>' + CATEGORIES.map((category) => `<option>${category}</option>`).join("");
    $("categoryFilter").value = selected;
  }

  function renderList() {
    const keyword = $("searchBox").value.trim();
    const category = $("categoryFilter").value;
    const visible = entries.filter((entry) => {
      return (!category || entry.category === category) && (!keyword || (entry.merchant + entry.rawText).includes(keyword));
    });
    entryList.innerHTML = "";
    if (!visible.length) {
      entryList.innerHTML = '<p class="empty">还没有记录，导入一条消费账单开始。</p>';
      return;
    }
    const template = $("entryTemplate");
    visible.forEach((entry) => {
      const node = template.content.firstElementChild.cloneNode(true);
      node.querySelector("h3").textContent = entry.merchant;
      node.querySelector("p").textContent = `${entry.category} · ${entry.paymentMethod} · ${new Date(entry.spentAt).toLocaleString("zh-CN", { hour12: false })}`;
      node.querySelector("strong").textContent = "-" + formatMoney(entry.amount);
      node.querySelector(".edit-btn").addEventListener("click", () => fillForm(entry));
      node.querySelector(".delete-btn").addEventListener("click", () => {
        entries = entries.filter((item) => item.id !== entry.id);
        saveEntries();
        render();
      });
      entryList.appendChild(node);
    });
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const record = {
      id: $("entryId").value || createId(),
      amount: Number($("amount").value),
      merchant: $("merchant").value.trim(),
      category: $("category").value,
      paymentMethod: $("paymentMethod").value,
      spentAt: $("spentAt").value,
      rawText: $("rawText").value.trim(),
      updatedAt: new Date().toISOString()
    };
    entries = entries.filter((entry) => entry.id !== record.id).concat(record);
    saveEntries();
    resetForm();
    render();
  });

  $("scanTextBtn").addEventListener("click", () => {
    $("importPanel").hidden = false;
    $("ocrText").focus();
  });
  $("closeImportBtn").addEventListener("click", () => $("importPanel").hidden = true);
  $("parseBtn").addEventListener("click", () => fillForm(parseBillText($("ocrText").value)));
  $("sampleBtn").addEventListener("click", () => {
    $("ocrText").value = "微信支付 支付成功\n星巴克咖啡\n付款金额 ¥32.00\n支付方式 零钱\n支付时间 2026年07月04日 09:32:18";
  });
  $("addBtn").addEventListener("click", resetForm);
  $("resetBtn").addEventListener("click", resetForm);
  $("categoryFilter").addEventListener("change", renderList);
  $("searchBox").addEventListener("input", renderList);
  $("clearBtn").addEventListener("click", () => {
    if (confirm("确定清空所有账本记录吗？")) {
      entries = [];
      saveEntries();
      render();
    }
  });
  $("exportBtn").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(entries, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `auto-ledger-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  });

  function importFromUrl() {
    const params = new URLSearchParams(location.search);
    const text = params.get("import");
    if (!text) return;
    const decoded = text;
    $("importPanel").hidden = false;
    $("ocrText").value = decoded;
    fillForm(parseBillText(decoded));
    history.replaceState({}, "", location.pathname);
  }

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }

  resetForm();
  importFromUrl();
  render();
})();
