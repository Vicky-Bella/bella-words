/* 艾宾浩斯记忆调度 + 今日任务生成 */
const Scheduler = (function () {

  function todayStr(d) {
    const t = d ? new Date(d) : new Date();
    const y = t.getFullYear();
    const m = String(t.getMonth() + 1).padStart(2, '0');
    const day = String(t.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function addDays(dateStr, n) {
    const d = new Date(dateStr + 'T00:00:00');
    d.setDate(d.getDate() + n);
    return todayStr(d);
  }

  function diffDays(a, b) {
    const da = new Date(a + 'T00:00:00'), db = new Date(b + 'T00:00:00');
    return Math.round((db - da) / 86400000);
  }

  const isDue = (dateStr) => dateStr <= todayStr();

  // 单元序号：Unit 1 -> 1, Unit 2 -> 2 ...；无单元的排最后
  function unitNum(u) {
    const m = /Unit\s*(\d+)/i.exec(u || '');
    return m ? parseInt(m[1], 10) : 999;
  }

  // 学习优先级：prio 越小越先学（0 = 3A，1 = 二年级下）
  function prioOf(it) {
    if (it && typeof it.prio === 'number') return it.prio;
    return /2下/.test((it && it.source) || '') ? 1 : 0;
  }

  // 是否为 3A 内容（prio 0：words.docx + 3A学习单 1~7）
  function is3A(it) { return prioOf(it) === 0; }

  // 3A 是否全部已掌握：只要还有 3A 没学过、或学过但没掌握，就返回 false
  function all3AMastered() {
    const records = Store.getRecords();
    for (const it of Store.lexicon()) {
      if (!is3A(it)) continue;
      const r = records[Store.keyOf(it)];
      if (!r || !r.mastered) return false;
    }
    return true;
  }

  // 先按优先级（3A 在前），同优先级再按单元顺序
  function byOrder(a, b) {
    const p = prioOf(a) - prioOf(b);
    return p !== 0 ? p : unitNum(a.unit) - unitNum(b.unit);
  }

  // 今日新学：该类型里还没学过（无记录）的，按优先级+单元顺序取前 limit 个
  // 3A 没全部掌握前，只推 3A 的新词，2下 / 3500 词先按住，等 3A 全部掌握再放开
  function newItems(type, limit) {
    const lex = Store.lexicon().filter(x => x.type === type).sort(byOrder);
    const records = Store.getRecords();
    let fresh = lex.filter(x => !records[Store.keyOf(x)]);
    if (!all3AMastered()) fresh = fresh.filter(is3A);
    return fresh.slice(0, limit);
  }

  // 3A 冲刺模式：3A 新词不够填满新学配额时，用「已学但未掌握」的 3A 内容补齐，当天密集练习
  // exclude：今天已安排复习 / 已做过的 key，避免同一天重复出现
  function sprintFillItems(type, limit, exclude) {
    if (!limit) return [];
    const records = Store.getRecords();
    const out = [];
    for (const it of Store.lexicon()) {
      if (it.type !== type || !is3A(it)) continue;
      const k = Store.keyOf(it);
      if (exclude && exclude.has(k)) continue;
      const r = records[k];
      if (!r || r.mastered) continue;        // 只补未掌握的；真正的新词由 newItems 负责
      out.push(it);
    }
    // 最该先练：进度最低（stage 小）→ 最久没复习（lastReview 早）→ 单元顺序
    out.sort((a, b) => {
      const ra = records[Store.keyOf(a)], rb = records[Store.keyOf(b)];
      const st = (ra.stage || 0) - (rb.stage || 0);
      if (st !== 0) return st;
      const lr = String(ra.lastReview || '').localeCompare(String(rb.lastReview || ''));
      if (lr !== 0) return lr;
      return unitNum(a.unit) - unitNum(b.unit);
    });
    return out.slice(0, limit);
  }

  // 今日复习：到期且未掌握的，按优先级+单元顺序排列
  function reviewItems() {
    const records = Store.getRecords();
    const out = [];
    for (const k in records) {
      const r = records[k];
      if (r.mastered || !r.nextDue) continue;
      if (isDue(r.nextDue)) out.push(r);
    }
    // 记录里没存 prio，按 key 回查词库
    const prioByKey = {};
    for (const it of Store.lexicon()) prioByKey[Store.keyOf(it)] = prioOf(it);
    return out.sort((a, b) => {
      const pa = typeof prioByKey[a.key] === 'number' ? prioByKey[a.key] : 0;
      const pb = typeof prioByKey[b.key] === 'number' ? prioByKey[b.key] : 0;
      if (pa !== pb) return pa - pb;
      const d = unitNum(a.unit) - unitNum(b.unit);
      return d !== 0 ? d : String(a.learnedAt || '').localeCompare(String(b.learnedAt || ''));
    });
  }

  // 按类型限制复习数量（新学的当天不计入复习）
  function cappedReview() {
    const lim = Store.getSettings().dailyReview;
    const groups = { word: [], phrase: [], sentence: [] };
    for (const r of reviewItems()) (groups[r.type] || groups.word).push(r);
    const out = [];
    for (const t of ['word', 'phrase', 'sentence']) {
      out.push(...groups[t].slice(0, lim[t]));
    }
    return out;
  }

  // 学习进度统计
  function stats() {
    const lex = Store.lexicon();
    const records = Store.getRecords();
    const byType = {};
    for (const it of lex) {
      const t = byType[it.type] || (byType[it.type] = { total: 0, learned: 0, mastered: 0 });
      t.total++;
      const r = records[Store.keyOf(it)];
      if (r) t.learned++;
      if (r && r.mastered) t.mastered++;
    }
    return byType;
  }

  function todayProgress() {
    const key = 'day:' + todayStr();
    const log = Store.getLog();
    return log[key] || { learned: 0, reviewed: 0, correct: 0, wrong: 0, optional: 0 };
  }

  return {
    todayStr, addDays, diffDays, isDue,
    newItems, reviewItems, cappedReview, stats, todayProgress,
    all3AMastered, is3A, sprintFillItems,
    typeLabel: (t) => ({ word: '单词', phrase: '词组', sentence: '句子' }[t] || t),
  };
})();
