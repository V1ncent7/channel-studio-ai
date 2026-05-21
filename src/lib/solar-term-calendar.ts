/**
 * Solar Term Calendar (节气营销日历)
 *
 * Provides upcoming solar terms and health-related dates for proactive
 * content planning. The strategy identifies solar term content as a
 * "guaranteed traffic source" for elderly audiences.
 *
 * Returns the next N upcoming events with suggested video topics,
 * exposed via /api/config so the workbench UI can display a banner.
 */

// ── Types ───────────────────────────────────────────────────────

export type CalendarEventType = "solar_term" | "health_day" | "festival";

export type CalendarEvent = {
  id: string;
  name: string;
  type: CalendarEventType;
  /** Month (1-12) and approximate day — exact dates shift yearly */
  month: number;
  day: number;
  /** Suggested video topic for this event */
  suggestedTopic: string;
  /** Related health keywords for topic matching */
  healthKeywords: string[];
};

export type UpcomingEvent = CalendarEvent & {
  /** Days until this event from today */
  daysUntil: number;
  /** Formatted date string (MM-DD) */
  dateLabel: string;
};

// ── 24 Solar Terms + Health Days + Festivals ────────────────────

const CALENDAR_EVENTS: CalendarEvent[] = [
  // 24 Solar Terms (approximate Gregorian dates)
  {id: "lichun", name: "立春", type: "solar_term", month: 2, day: 4, suggestedTopic: "立春养生：春天到了，老人最该注意这3件事", healthKeywords: ["春季", "养肝", "过敏"]},
  {id: "yushui", name: "雨水", type: "solar_term", month: 2, day: 19, suggestedTopic: "雨水节气：湿气重的老人，这样祛湿最有效", healthKeywords: ["祛湿", "脾胃", "春困"]},
  {id: "jingzhe", name: "惊蛰", type: "solar_term", month: 3, day: 6, suggestedTopic: "惊蛰后老人容易犯的3个错误", healthKeywords: ["春困", "过敏", "养肝"]},
  {id: "chunfen", name: "春分", type: "solar_term", month: 3, day: 21, suggestedTopic: "春分养生：阴阳平衡，老人饮食这样调", healthKeywords: ["平衡", "饮食", "作息"]},
  {id: "qingming", name: "清明", type: "solar_term", month: 4, day: 5, suggestedTopic: "清明踏青：老人户外活动要注意这些安全要点", healthKeywords: ["踏青", "户外", "过敏", "祭祖"]},
  {id: "guyu", name: "谷雨", type: "solar_term", month: 4, day: 20, suggestedTopic: "谷雨前后，老人养生重点在祛湿健脾", healthKeywords: ["祛湿", "健脾", "茶饮"]},
  {id: "lixia", name: "立夏", type: "solar_term", month: 5, day: 6, suggestedTopic: "立夏养心：老人夏天这样吃，心脏更健康", healthKeywords: ["养心", "降火", "饮食"]},
  {id: "xiaoman", name: "小满", type: "solar_term", month: 5, day: 21, suggestedTopic: "小满节气：老人皮肤瘙痒的真正原因", healthKeywords: ["皮肤", "湿热", "饮食"]},
  {id: "mangzhong", name: "芒种", type: "solar_term", month: 6, day: 6, suggestedTopic: "芒种时节：老人防暑降温3个关键", healthKeywords: ["防暑", "出汗", "补水"]},
  {id: "xiazhi", name: "夏至", type: "solar_term", month: 6, day: 21, suggestedTopic: "夏至养生：老人千万别做这3件事", healthKeywords: ["消暑", "睡眠", "饮食"]},
  {id: "xiaoshu", name: "小暑", type: "solar_term", month: 7, day: 7, suggestedTopic: "小暑来了：老人如何安全度过高温天", healthKeywords: ["高温", "中暑", "空调"]},
  {id: "dashu", name: "大暑", type: "solar_term", month: 7, day: 23, suggestedTopic: "大暑最热：老人心脑血管保护指南", healthKeywords: ["心血管", "高温", "补水"]},
  {id: "liqiu", name: "立秋", type: "solar_term", month: 8, day: 7, suggestedTopic: "立秋后老人不能做的3件事", healthKeywords: ["润燥", "秋燥", "饮食"]},
  {id: "chushu", name: "处暑", type: "solar_term", month: 8, day: 23, suggestedTopic: "处暑养生：秋老虎来了，老人要防这个", healthKeywords: ["秋燥", "早晚温差", "睡眠"]},
  {id: "bailu", name: "白露", type: "solar_term", month: 9, day: 8, suggestedTopic: "白露后早晚凉：老人关节保护3步走", healthKeywords: ["关节", "保暖", "润肺"]},
  {id: "qiufen", name: "秋分", type: "solar_term", month: 9, day: 23, suggestedTopic: "秋分养生：老人润肺养阴，这样吃就对了", healthKeywords: ["润肺", "养阴", "饮食"]},
  {id: "hanlu", name: "寒露", type: "solar_term", month: 10, day: 8, suggestedTopic: "寒露后老人最容易忽视的保暖部位", healthKeywords: ["保暖", "关节", "泡脚"]},
  {id: "shuangjing", name: "霜降", type: "solar_term", month: 10, day: 23, suggestedTopic: "霜降进补：老人秋冬进补的正确打开方式", healthKeywords: ["进补", "膏方", "饮食"]},
  {id: "lidong", name: "立冬", type: "solar_term", month: 11, day: 7, suggestedTopic: "立冬养生：老人冬天保暖，很多人忽略了这里", healthKeywords: ["保暖", "冬补", "血压"]},
  {id: "xiaoxue", name: "小雪", type: "solar_term", month: 11, day: 22, suggestedTopic: "小雪节气：老人情绪低落怎么办", healthKeywords: ["情绪", "日照", "运动"]},
  {id: "daxue", name: "大雪", type: "solar_term", month: 12, day: 7, suggestedTopic: "大雪天老人出行安全指南：防滑防摔3要点", healthKeywords: ["防摔", "保暖", "血压"]},
  {id: "dongzhi", name: "冬至", type: "solar_term", month: 12, day: 22, suggestedTopic: "冬至进补：老人最适合的3种温补食材", healthKeywords: ["进补", "饺子", "温补"]},
  {id: "xiaohan", name: "小寒", type: "solar_term", month: 1, day: 6, suggestedTopic: "小寒大寒：老人心脑血管最危险的时段", healthKeywords: ["心血管", "保暖", "血压"]},
  {id: "dahan", name: "大寒", type: "solar_term", month: 1, day: 20, suggestedTopic: "大寒养生：一年中最冷的日子，老人做好这4件事", healthKeywords: ["保暖", "免疫", "饮食"]},

  // Health awareness days
  {id: "world_sleep", name: "世界睡眠日", type: "health_day", month: 3, day: 21, suggestedTopic: "世界睡眠日：老人失眠的3个真正原因", healthKeywords: ["睡眠", "失眠", "安眠"]},
  {id: "world_health", name: "世界卫生日", type: "health_day", month: 4, day: 7, suggestedTopic: "世界卫生日：老人体检最该查的5个项目", healthKeywords: ["体检", "健康", "预防"]},
  {id: "world_hypertension", name: "世界高血压日", type: "health_day", month: 5, day: 17, suggestedTopic: "高血压日：老人量血压最容易犯的3个错", healthKeywords: ["高血压", "血压计", "用药"]},
  {id: "world_heart", name: "世界心脏日", type: "health_day", month: 9, day: 29, suggestedTopic: "心脏日：老人保护心脏，每天做这3个小动作", healthKeywords: ["心脏", "心血管", "运动"]},
  {id: "world_osteoporosis", name: "世界骨质疏松日", type: "health_day", month: 10, day: 20, suggestedTopic: "骨质疏松日：老人补钙，90%的人方法不对", healthKeywords: ["骨密度", "补钙", "维D"]},
  {id: "world_diabetes", name: "联合国糖尿病日", type: "health_day", month: 11, day: 14, suggestedTopic: "糖尿病日：老人控糖的3个常见误区", healthKeywords: ["糖尿病", "血糖", "饮食"]},
  {id: "world_alzheimer", name: "世界阿尔茨海默病日", type: "health_day", month: 9, day: 21, suggestedTopic: "老年痴呆日：这些早期信号，子女一定要知道", healthKeywords: ["认知", "记忆", "痴呆"]},

  // Traditional festivals (health angle)
  {id: "chunjie", name: "春节", type: "festival", month: 1, day: 28, suggestedTopic: "春节期间老人饮食安全指南：这3样别贪多", healthKeywords: ["春节", "饮食", "血压", "团圆"]},
  {id: "yuanxiao", name: "元宵节", type: "festival", month: 2, day: 12, suggestedTopic: "元宵节：老人吃汤圆的3个安全要点", healthKeywords: ["汤圆", "消化", "噎食"]},
  {id: "duanwu", name: "端午节", type: "festival", month: 6, day: 10, suggestedTopic: "端午养生：艾草和粽子，老人这样用最好", healthKeywords: ["艾草", "粽子", "消化"]},
  {id: "zhongqiu", name: "中秋节", type: "festival", month: 9, day: 17, suggestedTopic: "中秋节：老人吃月饼的正确方式", healthKeywords: ["月饼", "血糖", "消化"]},
  {id: "chongyang", name: "重阳节", type: "festival", month: 10, day: 11, suggestedTopic: "重阳节：带父母登高，这些安全要点一定要知道", healthKeywords: ["登高", "关节", "防跌倒"]},
  {id: "laba", name: "腊八节", type: "festival", month: 1, day: 10, suggestedTopic: "腊八粥怎么煮最适合老人？这3种食材别放太多", healthKeywords: ["腊八粥", "消化", "血糖"]}
];

// ── Calendar logic ──────────────────────────────────────────────

const dayOfYear = (month: number, day: number): number => {
  // Approximate day-of-year for comparison (non-leap-year baseline)
  const monthStarts = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  return monthStarts[month - 1] + day;
};

const todayDayOfYear = (): number => {
  const now = new Date();
  const start = new Date(now.getFullYear(), 0, 0);
  const diff = now.getTime() - start.getTime();
  return Math.floor(diff / (1000 * 60 * 60 * 24));
};

/**
 * Get the next N upcoming calendar events from today.
 * Events wrap around year boundary (e.g., if today is Dec 20, Jan events are "next").
 */
export const getUpcomingEvents = (count = 5): UpcomingEvent[] => {
  const today = todayDayOfYear();

  const withDistance = CALENDAR_EVENTS.map((event) => {
    const eventDay = dayOfYear(event.month, event.day);
    let daysUntil = eventDay - today;
    if (daysUntil < -7) {
      // Event passed more than a week ago — show next year's occurrence
      daysUntil += 365;
    }
    const dateLabel = `${String(event.month).padStart(2, "0")}-${String(event.day).padStart(2, "0")}`;
    return {...event, daysUntil, dateLabel};
  });

  return withDistance
    .sort((a, b) => a.daysUntil - b.daysUntil)
    .slice(0, count);
};

/**
 * Get the single nearest upcoming solar term.
 */
export const getNextSolarTerm = (): UpcomingEvent | undefined => {
  return getUpcomingEvents(30).find((e) => e.type === "solar_term");
};

/**
 * Get all events for a specific month (for calendar view).
 */
export const getEventsForMonth = (month: number): CalendarEvent[] => {
  return CALENDAR_EVENTS.filter((e) => e.month === month);
};

/**
 * Detect if a video topic aligns with an upcoming calendar event.
 * Checks healthKeywords overlap between the idea and upcoming events within lookAheadDays.
 * Returns a seasonal context clause for injection into the plan generation prompt.
 */
export const detectSeasonalAlignment = (
  idea: string,
  lookAheadDays = 14
): {
  matched: boolean;
  event?: UpcomingEvent;
  seasonalClause?: string;
} => {
  const upcoming = getUpcomingEvents(10).filter(
    (e) => e.daysUntil >= -7 && e.daysUntil <= lookAheadDays
  );
  const normalized = idea.toLowerCase();

  for (const event of upcoming) {
    const keywordHits = event.healthKeywords.filter((kw) =>
      normalized.includes(kw.toLowerCase())
    );

    // Also check if the event name itself appears in the idea
    const nameMatch = normalized.includes(event.name.toLowerCase());

    if (keywordHits.length >= 1 || nameMatch) {
      const timeDesc = event.daysUntil <= 0
        ? "正值当下"
        : event.daysUntil <= 3
          ? `即将到来（${event.daysUntil}天后）`
          : `${event.daysUntil}天后`;

      const typeGuide = event.type === "festival"
        ? "将节日习俗和家庭团聚主题自然融入健康建议"
        : event.type === "solar_term"
          ? "融入传统节气养生智慧和时令健康贴士"
          : "结合健康意识日的主题进行科普宣传";

      const clause = [
        `SEASONAL CONTEXT（${event.name}，${event.dateLabel}，${timeDesc}）：`,
        `本期视频与${event.name}时令高度吻合。`,
        `推荐切入角度：${event.suggestedTopic}`,
        `${typeGuide}。`,
        `钩子参考："这几天正是${event.name}……"`,
        `CTA参考："${event.name}前后最关键，赶紧收藏照着做"`
      ].join("\n");

      return {matched: true, event, seasonalClause: clause};
    }
  }

  return {matched: false};
};
