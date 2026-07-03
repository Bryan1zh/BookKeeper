(function () {
  const STORAGE_KEY = "auto-ledger.entries.v1";
  const CATEGORIES = ["餐饮", "交通", "购物", "住房", "娱乐", "医疗", "教育", "其他"];
  const CATEGORY_KEYWORDS = {
    "餐饮": ["餐", "饭", "咖啡", "奶茶", "外卖", "美团", "饿了么", "星巴克", "麦当劳", "肯德基", "餐厅", "小吃", "茶饮", "瑞幸", "喜茶"],
    "交通": ["滴滴", "地铁", "公交", "高铁", "火车", "机票", "停车", "加油", "打车", "出行", "单车", "出租车"],
    "购物": ["淘宝", "天猫", "京东", "拼多多", "超市", "便利店", "商场", "购物", "抖音", "快手", "得物", "唯品会"],
    "住房": ["房租", "物业", "水费", "电费", "燃气", "宽带", "供暖"],
    "娱乐": ["电影", "会员", "游戏", "音乐", "视频", "演出", "剧本", "KTV"],
    "医疗": ["医院", "药", "挂号", "体检", "诊所", "医保"],
    "教育": ["课程", "书", "培训", "学费", "考试", "教材"]
  };

  const NOISE_PATTERNS = [
    /^(返回|完成|关闭|更多|查看|删除|复制|投诉|帮助|客服|联系商家|账单详情|交易详情|支付详情|当前状态)$/i,
    /^(微信支付|支付宝|账单|服务通知|交易记录|支付成功|交易成功|付款成功|已支付|当前状态)/,
    /^(订单号|商户单号|交易单号|支付单号|账单分类|付款方式|支付方式|创建时间|交易时间|支付时间|收款时间|备注|商品说明|对方账号)/,
    /^[0-9:：\/\-.年月日\s]+$/,
    /^[A-Z0-9]{12,}$/i,
    /^.{0,2}$/
  ];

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
    if (window.crypto && typeof crypto.randomUUID === "function") return crypto.randomUUID();
    return `entry-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  function toDatetimeLocal(date) {
    const d = date ? new Date(date) : new Date();
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 16);
  }

  function normalizeOcrText(text) {
    return String(text || "")
      .replace(/\\n/g, "\n")
      .replace(/\r/g, "\n")
      .replace(/[￥¥]/g, "¥")
      .replace(/[，]/g, ",")
      .replace(/[：]/g, ":")
      .replace(/[（]/g, "(")
      .replace(/[）]/g, ")")
      .replace(/[　]/g, " ")
      .split("\n")
      .map((line) => line.replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .join("\n");
  }

  function cleanLine(line) {
    return line
      .replace(/^(商户名称|商户|收款方|付款给|商品|商品说明|说明|交易对象|对方|收款账户|店铺名称|项目)[:：]?\s*/, "")
      .replace(/^(当前状态|支付成功|交易成功|付款成功|已支付)\s*/, "")
      .replace(/^(金额|付款金额|支付金额|实付|共计|合计|需付款)[:：]?\s*/, "")
      .trim();
  }

  function isNoiseLine(line) {
    const cleaned = cleanLine(line);
    if (!cleaned) return true;
    return NOISE_PATTERNS.some((pattern) => pattern.test(cleaned));
  }

  function findAmount(lines, compact) {
    const labeledPatterns = [
      /(?:付款金额|支付金额|实付|实付款|消费金额|订单金额|金额|共计|合计|需付款)[^0-9¥-]{0,8}¥?\s*(-?\d+(?:\.\d{1,2})?)/,
      /¥\s*(-?\d+(?:\.\d{1,2})?)/
    ];

    for (const line of lines) {
      for (const pattern of labeledPatterns) {
        const match = line.match(pattern);
        if (match) return Math.abs(Number(match[1]));
      }
    }

    const candidates = [];
    const amountPattern = /(?:¥\s*)?(-?\d+(?:\.\d{1,2})?)\s*(?:元)?/g;
    let match;
    while ((match = amountPattern.exec(compact))) {
      const value = Math.abs(Number(match[1]));
      if (value > 0 && value < 1000000 && !looksLikeDateNumber(match[1], compact, match.index)) {
        candidates.push(value);
      }
    }
    return candidates.length ? candidates[0] : "";
  }

  function looksLikeDateNumber(value, text, index) {
    const nearby = text.slice(Math.max(0, index - 8), index + value.length + 8);
    return /年|月|日|:|：|订单|单号|20\d{2}/.test(nearby) && Number(value) > 31;
  }

  function findPaymentMethod(text) {
    if (/支付宝|花呗|余额宝|蚂蚁/.test(text)) return "支付宝";
    if (/微信|零钱|零钱通|WeChat/i.test(text)) return "微信";
    if (/银行卡|储蓄卡|信用卡|银行/.test(text)) return "银行卡";
    if (/现金/.test(text)) return "现金";
    return "其他";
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

  function findMerchant(lines, amount) {
    const labeled = lines.find((line) => /商户名称|商户|收款方|付款给|商品说明|商品|交易对象|对方|店铺名称/.test(line));
    if (labeled) {
      const cleaned = cleanLine(labeled);
      if (cleaned && !isNoiseLine(cleaned) && !containsAmount(cleaned, amount)) return cleaned.slice(0, 80);
    }

    const useful = lines
      .map(cleanLine)
      .filter((line) => !isNoiseLine(line))
      .filter((line) => !containsAmount(line, amount))
      .filter((line) => !/支付方式|付款方式|时间|分类|订单|单号|账单|成功|当前状态/.test(line));

    useful.sort((a, b) => merchantScore(b) - merchantScore(a));
    return (useful[0] || "未命名消费").slice(0, 80);
  }

  function containsAmount(line, amount) {
    if (!amount) return false;
    return line.includes(String(amount)) || line.includes(Number(amount).toFixed(2));
  }

  function merchantScore(line) {
    let score = 0;
    if (/[\u4e00-\u9fa5]{2,}/.test(line)) score += 4;
    if (Object.values(CATEGORY_KEYWORDS).flat().some((keyword) => line.includes(keyword))) score += 4;
    if (/商店|超市|餐|咖啡|店|公司|平台|出行|药房|便利/.test(line)) score += 3;
    if (line.length >= 4 && line.length <= 24) score += 2;
    if (/[0-9]{6,}/.test(line)) score -= 5;
    return score;
  }

  function inferCategory(text) {
    for (const category of CATEGORIES) {
      const keywords = CATEGORY_KEYWORDS[category] || [];
      if (keywords.some((keyword) => text.includes(keyword))) return category;
    }
    return "其他";
  }

  function parseBillText(text) {
    const normalizedText = normalizeOcrText(text);
    const lines = normalizedText.split("\n").filter(Boolean);
    const compact = normalizedText.replace(/\s+/g, " ");
    const amount = findAmount(lines, compact);
    const merchant = findMerchant(lines, amount);
    const category = inferCategory(`${merchant} ${compact}`);
    const paymentMethod = findPaymentMethod(compact);

    return {
      amount,
      merchant,
      category,
      paymentMethod,
      spentAt: toDatetimeLocal(parseChineseDate(compact)),
      rawText: normalizedText
    };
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
    if ($("parseHint") && data.rawText) {
      $("parseHint").textContent = `已提取：${data.merchant || "未识别商户"} / ${data.amount ? formatMoney(data.amount) : "未识别金额"} / ${data.paymentMethod || "其他"}`;
    }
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
    $("ocrText").value = "9:41\n微信支付\n账单详情\n当前状态 支付成功\n付款给 星巴克咖啡\n付款金额 ¥32.00\n支付方式 零钱\n支付时间 2026年07月04日 09:32:18\n订单号 420000123456789012345678\n完成";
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
    $("importPanel").hidden = false;
    $("ocrText").value = text;
    fillForm(parseBillText(text));
    history.replaceState({}, "", location.pathname);
  }

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }

  resetForm();
  importFromUrl();
  render();
})();
