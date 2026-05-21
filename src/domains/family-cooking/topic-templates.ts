import type {TopicTemplateSpec} from "../types";

export const FAMILY_COOKING_TOPIC_TEMPLATES: TopicTemplateSpec[] = [
  {
    id: "home_dish_step",
    label: "家常菜做法",
    headline: "一道菜，3 步做到位，家常味就出来了。",
    whyItWorks: "家常菜做法是最稳的长尾内容，复看率极高，观众做完会主动收藏。",
    riskLevel: "safe",
    contentPresetId: "daily_home_dish",
    problemFrame: "外卖吃腻了、饭馆里点不对，不如自己在家简简单单做一道。",
    sceneFormula: [
      "开头一个生活场景引出今天要做什么菜。",
      "买菜/备料用一个镜头交代完。",
      "做菜分 3 步：关键火候 + 关键步骤 + 最后一勺魂。",
      "结尾一碗端上桌，家人夹第一筷。"
    ],
    shareCue: "结尾鼓励'收藏备用，今晚就照着做'。",
    promptTemplate:
      "做一条适合微信视频号的家常菜做法短视频。镜头走家庭厨房真实感，声画匹配刀工和火候，动作分 3 步说清楚，不做营养说教。",
    promptChecklist: ["家庭厨房", "真实火候", "分步字幕", "上桌镜头", "收藏 CTA"],
    seedKeywords: ["番茄炒蛋", "红烧", "清蒸", "家常"]
  },
  {
    id: "market_pick",
    label: "买菜挑选",
    headline: "菜市场这招学会，不被摊主糊弄。",
    whyItWorks: "挑菜技巧是强需求高共鸣内容，尤其是 40+ 家庭主力观众，完播和分享都好。",
    riskLevel: "safe",
    contentPresetId: "market_guide",
    problemFrame: "每次买菜都怕买到不新鲜的，但不知道怎么一眼分辨。",
    sceneFormula: [
      "开头：菜市场画面 + 一句 '每次买 X 你是不是也犯过这个错？'",
      "亮出两个对比样本（新鲜 vs 不新鲜），给出 1 个判断标志。",
      "讲一句怎么保存，回家放冰箱多久还能用。",
      "结尾：自己买的那把，下一顿就做了什么菜。"
    ],
    shareCue: "结尾鼓励'下次去菜市场前先翻出来看一眼'。",
    promptTemplate:
      "做一条买菜挑选短视频，菜市场真实场景，一手拿起食材一手讲判断标准，节奏快，整条控制在 60 秒以内。",
    promptChecklist: ["菜市场实景", "食材特写对比", "判断标志字幕", "价格信息", "复看 CTA"],
    seedKeywords: ["买菜", "挑选", "新鲜", "菜市场"]
  },
  {
    id: "seasonal_shopping_list",
    label: "应季菜单清单",
    headline: "这周菜市场最划算的 5 样，照着买不踩雷。",
    whyItWorks: "每周更新的清单类内容天然适合订阅式追更，粉丝粘性高。",
    riskLevel: "safe",
    contentPresetId: "seasonal_menu",
    problemFrame: "进了菜市场眼花缭乱，不知道哪些正当季最划算。",
    sceneFormula: [
      "开头：报出当前节气或时间节点。",
      "依次展示 3-5 样应季食材，每样 5 秒：样子 / 价格 / 一道对应菜。",
      "把清单做成一张截图，鼓励截屏带去菜市场。"
    ],
    shareCue: "结尾鼓励'截图保存，周末买菜照着选'。",
    promptTemplate:
      "做一条应季食材清单短视频，紧贴当前节气。用户可以直接截图去菜市场使用。每种食材给 1 个实用做法建议。",
    promptChecklist: ["节气字幕", "食材清单卡片", "价格标注", "对应菜式", "截图 CTA"],
    seedKeywords: ["应季", "时令", "菜单", "清单"]
  },
  {
    id: "leftover_remix",
    label: "剩菜改造",
    headline: "昨晚的剩菜，今天加一样变新菜。",
    whyItWorks: "中国家庭几乎每天都面对剩菜问题，这类内容节约感强、上手门槛低、转发率高。",
    riskLevel: "safe",
    contentPresetId: "leftover_makeover",
    problemFrame: "剩菜不想浪费，直接吃又腻，不知道怎么换花样。",
    sceneFormula: [
      "冰箱打开镜头：昨晚剩了什么。",
      "加 1 样简单食材。",
      "一锅一火，3-5 分钟出新菜。",
      "端上桌家人一口一句'跟昨晚不一样'。"
    ],
    shareCue: "结尾鼓励'留言告诉我你家最常剩的菜'。",
    promptTemplate:
      "做一条剩菜改造短视频。开头是昨晚剩菜，加一样简单食材后变成今天的一顿新餐。强调节约、不浪费、零难度。",
    promptChecklist: ["冰箱剩菜镜头", "加料特写", "一锅一火", "家人反应", "评论互动 CTA"],
    seedKeywords: ["剩菜", "改造", "不浪费"]
  },
  {
    id: "kitchen_fix",
    label: "厨房小窍门",
    headline: "这一步做对，炒菜不糊、煎鱼不破。",
    whyItWorks: "厨房翻车救星类内容命中真实日常痛点，收藏价值高。",
    riskLevel: "safe",
    contentPresetId: "home_kitchen_hack",
    problemFrame: "每次做菜总有那么一下翻车，其实只是少了一个小步骤。",
    sceneFormula: [
      "开头抛出一个大家都翻过车的厨房场景。",
      "正反对比：一锅糊 vs 一锅香。",
      "讲出关键的那一步（通常在火候或顺序）。"
    ],
    shareCue: "结尾鼓励'收藏起来下次做就不会翻车'。",
    promptTemplate:
      "做一条厨房小窍门短视频。选一个日常翻车点，用正反对比给出答案。节奏要快，整条不超过 45 秒。",
    promptChecklist: ["翻车对比", "关键一步特写", "手持拍摄", "字幕提示", "收藏 CTA"],
    seedKeywords: ["窍门", "小技巧", "翻车", "省时"]
  },
  {
    id: "one_pot_meal",
    label: "一锅出全家饭",
    headline: "一口砂锅/铁锅，20 分钟搞定一家人一顿饭。",
    whyItWorks: "\"一锅出\" 精准切中下班后要做饭的上班族妈妈，执行门槛低。",
    riskLevel: "safe",
    contentPresetId: "daily_home_dish",
    problemFrame: "下班回家累，但还要做全家饭，时间和精力都紧张。",
    sceneFormula: [
      "开头交代时间：几点到家、几点开饭。",
      "把所有食材集中备料。",
      "一锅到底，按顺序下锅。",
      "20 分钟计时条走完，上桌。"
    ],
    shareCue: "结尾鼓励'下班路上就能构思今晚做什么'。",
    promptTemplate:
      "做一条'一锅出'快手家常菜视频。强调时间压力和一锅到底。要有真实计时感。",
    promptChecklist: ["时钟/计时", "食材集合", "一锅顺序", "热气腾腾", "复用 CTA"],
    seedKeywords: ["一锅出", "快手", "下班", "晚饭"]
  }
];

export const FAMILY_COOKING_DEFAULT_TOPIC_TEMPLATE_ID = "home_dish_step";
