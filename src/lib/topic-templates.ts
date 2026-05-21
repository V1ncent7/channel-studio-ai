import type {VoicePresetId} from "./voice-presets";
import type {PresenterPresetId} from "./presenter-presets";
import type {ContentType} from "./content-type-classifier";

export type TopicTemplateId =
  | "medicine_reminder"
  | "cognitive_training"
  | "meditation_relaxation"
  | "fall_prevention"
  | "sleep_improvement"
  | "seasonal_health"
  | "dietary_taboo"
  | "chronic_hypertension"
  | "chronic_diabetes"
  | "acupoint_therapy"
  | "tcm_basics"
  | "exercise_taichi"
  | "exercise_home"
  | "industry_supplement"
  | "mental_retirement"
  | "seasonal_diet";

export type TopicTemplate = {
  id: TopicTemplateId;
  label: string;
  headline: string;
  whyItWorks: string;
  contentPresetId: string;
  contentType: ContentType;
  recommendedVoicePresetId: VoicePresetId;
  recommendedPresenterPresetId: PresenterPresetId;
  problemFrame: string;
  sceneFormula: string[];
  shareCue: string;
  promptTemplate: string;
  promptChecklist: string[];
};

export const TOPIC_TEMPLATES: TopicTemplate[] = [
  {
    id: "medicine_reminder",
    label: "吃药喝水提醒",
    headline: "健康习惯类内容要轻、稳、可立刻照着做。",
    whyItWorks: "高频、低风险、日常场景强，适合银龄用户反复观看和收藏。",
    contentPresetId: "health_habit_explainer",
    contentType: "practical_checklist",
    recommendedVoicePresetId: "professional_female",
    recommendedPresenterPresetId: "wellness_professional",
    problemFrame: "忘记喝水、忘记按时吃药，是很多家庭都会遇到的小难题。",
    sceneFormula: [
      "开头先提一个大家熟悉的小困扰。",
      "中间演示手机提醒或语音提醒的设置。",
      "结尾强调轻松坚持、家人更安心。"
    ],
    shareCue: "结尾鼓励\"先收藏，吃药提醒照着设置\"。",
    promptTemplate:
      "做一条适合微信视频号的银龄生活提醒短视频。主题是：用手机设置吃药和喝水提醒。语气要轻松、安心，不要医疗承诺，只强调日常习惯管理和家人放心。",
    promptChecklist: ["药盒和水杯", "手机提醒界面", "明亮居家场景", "不涉及治疗承诺", "收藏型 CTA"]
  },
  {
    id: "cognitive_training",
    label: "每日健脑小练习",
    headline: "每天5分钟做一个小练习，让大脑保持活跃。",
    whyItWorks: "认知健康是中老年人最关注的健康话题之一，内容简单可操作，容易形成每日习惯，收藏率高。",
    contentPresetId: "mental_wellness",
    contentType: "practical_checklist",
    recommendedVoicePresetId: "professional_female",
    recommendedPresenterPresetId: "wellness_professional",
    problemFrame: "很多长辈担心记性越来越差，但不知道有哪些简单有效的日常练习方法。",
    sceneFormula: [
      "开头用一个大家熟悉的\"忘事\"场景引发共鸣。",
      "每个场景只介绍一个简单的健脑动作，例如数字游戏、倒背或手指操。",
      "结尾强调坚持每天做、轻松愉快地保持大脑活跃。"
    ],
    shareCue: "结尾鼓励\"收藏起来，每天做一个，家人也可以一起练\"。",
    promptTemplate:
      "做一条适合微信视频号的银龄心理健康短视频。主题是：教中老年人每天5分钟的健脑小练习。请用轻松愉快的语气，先提一个生活中常见的\"忘事\"小烦恼，然后介绍2-3个简单易学的认知练习，最后鼓励坚持并和家人一起做。",
    promptChecklist: ["中老年人物", "轻松居家场景", "手部或表情动作", "简单可跟做", "每日习惯 CTA"]
  },
  {
    id: "meditation_relaxation",
    label: "5分钟静心放松",
    headline: "每天5分钟深呼吸，帮长辈找回平静和好睡眠。",
    whyItWorks: "压力和睡眠问题在老年人中普遍，冥想内容轻松无门槛，适合收藏后每晚跟着做。",
    contentPresetId: "mental_wellness",
    contentType: "emotional_resonance",
    recommendedVoicePresetId: "professional_female",
    recommendedPresenterPresetId: "wellness_professional",
    problemFrame: "很多长辈晚上睡不好、心里容易烦躁，却不知道有简单的放松方法。",
    sceneFormula: [
      "开头点出\"睡不好或心烦\"的共鸣，告诉大家有一个简单方法。",
      "中间引导做一个简单的深呼吸或放松动作，节奏舒缓。",
      "结尾鼓励每天睡前做，感受宁静和安心。"
    ],
    shareCue: "结尾鼓励\"收藏起来，睡前跟着做一遍\"。",
    promptTemplate:
      "做一条适合微信视频号的银龄冥想放松短视频。主题是：5分钟简单静心练习，帮助中老年人放松身心。语气要极度舒缓、温柔，引导观众跟着做深呼吸或简单放松动作，适合睡前或情绪不好时观看。",
    promptChecklist: ["安静居家环境", "柔和灯光", "舒缓面部表情", "慢节奏动作", "睡前收藏 CTA"]
  },
  {
    id: "fall_prevention",
    label: "居家防跌倒指南",
    headline: "家里这3个地方最容易跌倒，做好这些就安全多了。",
    whyItWorks: "跌倒是老年人最常见的意外伤害，家人强烈希望转发给父母，传播率高。",
    contentPresetId: "safety_daily_living",
    contentType: "counter_intuitive",
    recommendedVoicePresetId: "professional_female",
    recommendedPresenterPresetId: "community_teacher",
    problemFrame: "很多长辈在家里滑倒，但家里其实有很多容易忽视的安全隐患。",
    sceneFormula: [
      "开头用一个真实的\"在家摔倒\"小场景引发重视，但不夸大恐慌。",
      "中间逐一点出3个高风险位置（卫生间、走廊、卧室）和对应的简单改善方法。",
      "结尾强调这些改变很简单，做了就安心。"
    ],
    shareCue: "结尾鼓励\"转给家里长辈，或者让孩子帮忙检查一遍\"。",
    promptTemplate:
      "做一条适合微信视频号的银龄安全提醒短视频。主题是：居家防跌倒实用指南。请用关爱但不恐吓的语气，介绍家中3个最容易跌倒的位置和简单的改善方法，强调改变容易、安全就是最大的安心。",
    promptChecklist: ["居家室内场景", "浴室或走廊", "防滑设施或扶手", "安心表情", "转给家人 CTA"]
  },
  {
    id: "sleep_improvement",
    label: "睡个好觉有妙招",
    headline: "这3个睡前小习惯，帮长辈睡得深、醒得好。",
    whyItWorks: "睡眠问题在中老年人中极为普遍，内容实用、共鸣强，适合收藏后跟着做。",
    contentPresetId: "safety_daily_living",
    contentType: "practical_checklist",
    recommendedVoicePresetId: "professional_female",
    recommendedPresenterPresetId: "wellness_professional",
    problemFrame: "很多长辈半夜容易醒来或难以入睡，白天精神不好，影响整体健康。",
    sceneFormula: [
      "开头共鸣\"睡不好、容易醒\"的困扰，说这个问题很常见但有简单方法。",
      "中间介绍3个容易坚持的睡前小习惯。",
      "结尾强调坚持一周就能感受到改善，不需要吃药。"
    ],
    shareCue: "结尾鼓励\"收藏，今晚就试一个，睡好了告诉我们\"。",
    promptTemplate:
      "做一条适合微信视频号的银龄健康生活短视频。主题是：3个帮助中老年人改善睡眠的简单方法。请用温和舒缓的语气，先共鸣睡不好的烦恼，然后介绍3个无需药物的睡前小习惯，强调自然健康、坚持有效。",
    promptChecklist: ["卧室或温馨夜间场景", "放松状态的人物", "柔和灯光", "睡前动作", "收藏坚持 CTA"]
  },
  {
    id: "seasonal_health",
    label: "时令节气养生",
    headline: "跟着节气吃对、做对，身体自然舒服。",
    whyItWorks: "节气和传统节日在中老年人中认同感极强，兼具文化归属和实用养生价值，转发率和收藏率都高。",
    contentPresetId: "health_habit_explainer",
    contentType: "case_study",
    recommendedVoicePresetId: "professional_female",
    recommendedPresenterPresetId: "wellness_professional",
    problemFrame: "中老年人非常重视时令养生，但面对网上各种说法，不知道哪些靠谱、该怎么做。",
    sceneFormula: [
      "开头结合当前节气或节日习俗，点出大家关心的养生话题。",
      "中间介绍2-3个简单实用的时令养生建议，每个都和传统习俗自然结合。",
      "结尾强调顺应时令、简单坚持，引导收藏和转发给家人。"
    ],
    shareCue: "结尾鼓励'收藏起来照着做，转给家人一起养好身体'。",
    promptTemplate:
      "做一条适合微信视频号的银龄时令养生短视频。请紧密结合用户指定的节气或节日主题，将传统习俗与实用养生建议自然融合。用温暖可信的语气，先讲习俗来历或文化意义，再给出2-3个简单易做的养生要点，最后鼓励收藏和转发。注意：必须以用户指定的具体主题为核心，不要偏离。",
    promptChecklist: ["时令场景（春花/秋叶/节日装饰）", "传统食物或习俗动作", "中老年人物", "温暖自然光", "收藏转发 CTA"]
  },
  {
    id: "dietary_taboo",
    label: "饮食禁忌与搭配",
    headline: "这几种食物千万别一起吃，很多人都不知道。",
    whyItWorks: "饮食禁忌话题天然具有\"反常识\"冲击力，中老年群体传播意愿极强，完播率和转发率高。",
    contentPresetId: "health_habit_explainer",
    contentType: "counter_intuitive",
    recommendedVoicePresetId: "professional_female",
    recommendedPresenterPresetId: "wellness_professional",
    problemFrame: "日常生活中很多常见的食物搭配可能不利于健康，但大多数人并不了解。",
    sceneFormula: [
      "开头抛出一个大家常犯的饮食搭配错误，制造\"原来如此\"的惊讶感。",
      "中间列举2-3个常见的饮食禁忌或最佳搭配，每个配合简单解释。",
      "结尾给出一个简单的饮食搭配口诀，方便记忆和收藏。"
    ],
    shareCue: "结尾鼓励\"收藏这个口诀，转给家人别再吃错了\"。",
    promptTemplate:
      "做一条适合微信视频号的银龄饮食健康短视频。主题是：常见的食物搭配禁忌和正确搭配方法。用轻松科普的语气，先抛出一个大家意想不到的饮食搭配问题，再给出实用建议，最后总结成容易记住的口诀。",
    promptChecklist: ["厨房或餐桌场景", "常见食材展示", "对比搭配", "简单口诀", "转发收藏 CTA"]
  },
  {
    id: "chronic_hypertension",
    label: "高血压日常管理",
    headline: "血压高不可怕，学会这3招在家就能管好。",
    whyItWorks: "高血压是中老年最普遍的慢病之一，涉及每日管理需求，内容实用收藏率极高。",
    contentPresetId: "chronic_disease_education",
    contentType: "practical_checklist",
    recommendedVoicePresetId: "professional_female",
    recommendedPresenterPresetId: "wellness_professional",
    problemFrame: "很多高血压患者只知道吃药，不知道日常生活中的小习惯对控制血压同样重要。",
    sceneFormula: [
      "开头共鸣\"只知道吃药、不会自我管理\"的困扰。",
      "中间介绍3个日常血压管理要点（饮食、运动、监测）。",
      "结尾强调坚持管理比单靠药物更有效，鼓励记录血压变化。"
    ],
    shareCue: "结尾鼓励\"收藏起来，每天对照做，下次看医生有底气\"。",
    promptTemplate:
      "做一条适合微信视频号的银龄慢病管理短视频。主题是：高血压患者在家就能做到的日常管理方法。用专业但亲切的语气，介绍饮食、运动、自测三个方面的实用建议。注意不要替代医嘱，强调配合医生指导。",
    promptChecklist: ["居家场景", "血压计展示", "清淡饮食", "简单运动动作", "记录管理 CTA"]
  },
  {
    id: "chronic_diabetes",
    label: "糖尿病饮食控糖",
    headline: "血糖高了别慌，吃对这些食物稳稳的。",
    whyItWorks: "糖尿病患者对饮食指导需求极高且持续，内容实操性强，形成系列后粉丝粘性高。",
    contentPresetId: "chronic_disease_education",
    contentType: "practical_checklist",
    recommendedVoicePresetId: "professional_female",
    recommendedPresenterPresetId: "wellness_professional",
    problemFrame: "糖尿病患者经常不知道什么能吃、什么不能吃，面对食物选择很焦虑。",
    sceneFormula: [
      "开头共鸣\"面对一桌菜不知道能吃啥\"的日常困扰。",
      "中间分类介绍推荐食物和需要注意的食物，简单明了。",
      "结尾给出一个\"控糖餐盘\"的简单记忆法。"
    ],
    shareCue: "结尾鼓励\"收藏这个控糖餐盘口诀，买菜做饭照着来\"。",
    promptTemplate:
      "做一条适合微信视频号的银龄慢病管理短视频。主题是：糖尿病患者的日常饮食选择和控糖方法。用科普但温暖的语气，帮助观众学会选择合适的食物，强调实用好操作，不要替代医嘱。",
    promptChecklist: ["厨房或菜市场场景", "食物分类展示", "餐盘比例", "血糖仪", "收藏对照 CTA"]
  },
  {
    id: "acupoint_therapy",
    label: "穴位按摩保健",
    headline: "按这3个穴位，头不晕了腿不酸了，在家就能做。",
    whyItWorks: "穴位按摩零成本零门槛，中老年人对中医保健认同度高，跟做型内容收藏率极高。",
    contentPresetId: "health_habit_explainer",
    contentType: "practical_checklist",
    recommendedVoicePresetId: "wise_elder",
    recommendedPresenterPresetId: "neighbor_uncle",
    problemFrame: "很多长辈身体有小不适但不想总吃药，想知道有没有简单的自我保健方法。",
    sceneFormula: [
      "开头点出一个常见的身体小不适（头晕、腰酸、腿沉）。",
      "中间教3个对应穴位的位置和按摩方法，每个穴位配合清晰的手部演示。",
      "结尾强调简单坚持、配合医嘱效果更好。"
    ],
    shareCue: "结尾鼓励\"收藏起来，每天按一按，身体舒服多了\"。",
    promptTemplate:
      "做一条适合微信视频号的银龄中医保健短视频。主题是：教中老年人在家按摩常用穴位缓解身体不适。用亲切专业的语气，清晰指出穴位位置和按摩方法。注意不夸大疗效，强调日常保健和配合医嘱。",
    promptChecklist: ["手部按摩特写", "穴位位置标注", "中老年人物示范", "居家场景", "每日坚持 CTA"]
  },
  {
    id: "tcm_basics",
    label: "中医常识科普",
    headline: "老祖宗留下的养生智慧，简单几句讲明白。",
    whyItWorks: "中医文化在中老年群体中认同感极高，\"老祖宗智慧\"框架天然增强信任感和传播意愿。",
    contentPresetId: "health_habit_explainer",
    contentType: "case_study",
    recommendedVoicePresetId: "wise_elder",
    recommendedPresenterPresetId: "neighbor_uncle",
    problemFrame: "很多长辈听说过\"寒凉温热\"、\"气血\"这些概念，但不知道具体该怎么理解和运用。",
    sceneFormula: [
      "开头用一句经典的中医养生谚语引出话题。",
      "中间用生活化的比喻解释一个中医基础概念。",
      "结尾给出一个简单的日常应用建议。"
    ],
    shareCue: "结尾鼓励\"转给朋友，老祖宗的智慧值得分享\"。",
    promptTemplate:
      "做一条适合微信视频号的银龄中医科普短视频。主题是：用通俗易懂的语言讲解一个中医基础概念。用渊博但亲切的语气，多用生活化比喻，最后给出实用的日常建议。不夸大中医效果，理性客观。",
    promptChecklist: ["传统文化元素", "中药材或养生食材", "书法或古籍画面", "生活化比喻", "分享转发 CTA"]
  },
  {
    id: "exercise_taichi",
    label: "太极/八段锦教学",
    headline: "跟着做一遍，全身舒展精神好。",
    whyItWorks: "太极和八段锦是老年人最普遍的运动形式，教学型内容复看率和收藏率极高。",
    contentPresetId: "health_habit_explainer",
    contentType: "practical_checklist",
    recommendedVoicePresetId: "elderly_standard",
    recommendedPresenterPresetId: "wellness_professional",
    problemFrame: "很多长辈想锻炼身体但担心动作太难或伤膝盖，需要简单安全的运动指导。",
    sceneFormula: [
      "开头告诉观众接下来教一个简单的运动动作，跟着做就行。",
      "中间分步骤示范1-2个太极或八段锦动作，节奏缓慢清晰。",
      "结尾鼓励每天跟着做，感受身体变化。"
    ],
    shareCue: "结尾鼓励\"收藏起来每天跟着练，转给老伴一起做\"。",
    promptTemplate:
      "做一条适合微信视频号的银龄运动教学短视频。主题是：教中老年人做简单的太极或八段锦动作。节奏要缓慢、动作示范要清晰，强调安全和循序渐进。适合零基础的长辈跟着做。",
    promptChecklist: ["公园或客厅开阔场景", "全身动作示范", "慢节奏配乐", "动作要点文字提示", "每日跟练 CTA"]
  },
  {
    id: "exercise_home",
    label: "居家简单运动",
    headline: "不出门也能锻炼，这3个动作坐着就能做。",
    whyItWorks: "天气不好或行动不便时的居家运动需求大，\"坐着就能做\"降低心理门槛，完播率高。",
    contentPresetId: "health_habit_explainer",
    contentType: "practical_checklist",
    recommendedVoicePresetId: "professional_female",
    recommendedPresenterPresetId: "wellness_professional",
    problemFrame: "下雨天、太冷太热、膝盖不好……很多长辈因各种原因不方便出门运动。",
    sceneFormula: [
      "开头点出\"不方便出门但也想活动活动\"的场景。",
      "中间教3个坐着或站着就能做的简单运动，每个30秒。",
      "结尾鼓励在家也能保持活力。"
    ],
    shareCue: "结尾鼓励\"收藏起来，下雨天在家也能动一动\"。",
    promptTemplate:
      "做一条适合微信视频号的银龄居家运动短视频。主题是：不出门也能做的简单运动。教3个坐着或站着就能做的安全运动动作，每个动作简单重复即可。强调安全、轻松、无需器材。",
    promptChecklist: ["客厅或阳台场景", "椅子辅助", "简单重复动作", "安全提示", "居家坚持 CTA"]
  },
  {
    id: "industry_supplement",
    label: "保健品行业真相",
    headline: "这些保健品广告的套路，看完就不容易上当了。",
    whyItWorks: "保健品诈骗是老年人最关心的安全话题之一，\"揭秘套路\"框架激发保护心理，子女转发率极高。",
    contentPresetId: "industry_insider_reveal",
    contentType: "industry_insider",
    recommendedVoicePresetId: "news_female",
    recommendedPresenterPresetId: "community_teacher",
    problemFrame: "市面上保健品广告铺天盖地，很多长辈分不清真正有效的和夸大宣传的。",
    sceneFormula: [
      "开头用一个典型的保健品夸大广告案例引出话题。",
      "中间揭示2-3个常见的虚假宣传套路和辨别方法。",
      "结尾给出简单的判断标准，帮长辈避免上当。"
    ],
    shareCue: "结尾鼓励\"转给爸妈，帮他们远离这些套路\"。",
    promptTemplate:
      "做一条适合微信视频号的银龄防骗科普短视频。主题是：教中老年人辨别保健品虚假宣传。用冷静理性但关爱的语气，揭示常见套路，给出简单的辨别方法，不攻击具体品牌，聚焦通用识别技巧。",
    promptChecklist: ["新闻播报风格", "虚假广告案例（模糊处理）", "对比分析", "判断要点", "转给家人 CTA"]
  },
  {
    id: "mental_retirement",
    label: "退休心理调适",
    headline: "退休后感觉空落落的？这3件事帮你找到新节奏。",
    whyItWorks: "退休适应期的心理困惑是中老年人的普遍经历，情感共鸣强，评论互动率高。",
    contentPresetId: "mental_wellness",
    contentType: "emotional_resonance",
    recommendedVoicePresetId: "professional_female",
    recommendedPresenterPresetId: "wise_aunt",
    problemFrame: "刚退休的长辈常感到生活突然没了方向，失去价值感和社交圈。",
    sceneFormula: [
      "开头共鸣退休后\"不知道干什么\"的空虚感。",
      "中间分享3个帮助找到新生活节奏的实用建议。",
      "结尾传递\"退休是新开始\"的积极信念。"
    ],
    shareCue: "结尾鼓励\"如果你也有这样的感受，评论区聊聊\"。",
    promptTemplate:
      "做一条适合微信视频号的银龄心理健康短视频。主题是：帮助刚退休的长辈调适心理、找到新的生活节奏。用温暖理解的语气，先共鸣退休后的心理变化，再给出实用的生活调整建议，传递积极向上的生活态度。",
    promptChecklist: ["温馨居家或社区场景", "丰富的退休生活画面", "社交互动", "积极表情", "评论互动 CTA"]
  },
  {
    id: "seasonal_diet",
    label: "应季食材推荐",
    headline: "这个季节吃这些最养人，菜市场看到别错过。",
    whyItWorks: "应季食材话题兼具实用性和时效性，买菜做饭是银龄用户最高频的日常行为，转化自然。",
    contentPresetId: "health_habit_explainer",
    contentType: "practical_checklist",
    recommendedVoicePresetId: "professional_female",
    recommendedPresenterPresetId: "wise_aunt",
    problemFrame: "很多长辈想吃得健康但不确定当季该多吃什么、少吃什么。",
    sceneFormula: [
      "开头点出当前季节的养生重点。",
      "中间推荐3-4种应季食材，每种简单说明功效和做法。",
      "结尾给出一个当季\"必买清单\"方便记忆。"
    ],
    shareCue: "结尾鼓励\"截图保存这个买菜清单，下次去菜市场照着买\"。",
    promptTemplate:
      "做一条适合微信视频号的银龄应季饮食短视频。主题是：推荐当季最适合中老年人的食材及简单做法。用亲切实用的语气，结合时令特点推荐食材，每种给出简单的做法提示，最后总结为容易记住的买菜清单。",
    promptChecklist: ["菜市场或厨房场景", "新鲜食材展示", "简单烹饪画面", "营养要点", "截图保存 CTA"]
  }
];

export const DEFAULT_TOPIC_TEMPLATE_ID: TopicTemplateId = "medicine_reminder";

import {createPresetResolver} from "./preset-resolver";

export const resolveTopicTemplate = createPresetResolver(
  TOPIC_TEMPLATES,
  DEFAULT_TOPIC_TEMPLATE_ID
);

/** Keyword-based fallback for topic template inference (no LLM required) */
const inferTopicTemplateIdByKeyword = ({
  idea,
  contentPresetId
}: {
  idea: string;
  contentPresetId?: string;
}): TopicTemplateId => {
  const normalized = idea.toLowerCase();

  // ── Keyword-based inference (most specific first) ──────

  if (/(高血压|降压|血压高|血压管理)/.test(normalized)) {
    return "chronic_hypertension";
  }

  if (/(糖尿病|血糖|控糖|降糖|胰岛素)/.test(normalized)) {
    return "chronic_diabetes";
  }

  if (/(穴位|按摩|推拿|经络|合谷|足三里|百会|涌泉)/.test(normalized)) {
    return "acupoint_therapy";
  }

  if (/(中医|中药|寒凉|温热|气血|阴阳|五行|黄帝内经|本草)/.test(normalized)) {
    return "tcm_basics";
  }

  if (/(太极|八段锦|气功|五禽戏)/.test(normalized)) {
    return "exercise_taichi";
  }

  if (/(居家运动|椅子操|坐着.*运动|在家.*锻炼|室内运动)/.test(normalized)) {
    return "exercise_home";
  }

  if (/(保健品|虚假.*宣传|保健.*骗|保健.*套路|假药)/.test(normalized)) {
    return "industry_supplement";
  }

  if (/(退休|空巢|孤独|退休.*心理|退休.*适应)/.test(normalized)) {
    return "mental_retirement";
  }

  if (/(应季|当季.*食材|时令.*食|买菜|菜市场|当季.*蔬菜|当季.*水果)/.test(normalized)) {
    return "seasonal_diet";
  }

  if (/(食物.*搭配|饮食.*禁忌|不能一起吃|相克|忌口)/.test(normalized)) {
    return "dietary_taboo";
  }

  if (/(吃药|喝水|提醒|作息)/.test(normalized)) {
    return "medicine_reminder";
  }

  if (/(记忆|健脑|脑力|认知|思维训练)/.test(normalized)) {
    return "cognitive_training";
  }

  if (/(冥想|打坐|放松|静心|呼吸练习)/.test(normalized)) {
    return "meditation_relaxation";
  }

  if (/(防跌|摔倒|跌倒|防滑|扶手)/.test(normalized)) {
    return "fall_prevention";
  }

  if (/(节气|养生|清明|端午|中秋|重阳|春分|秋分|立春|立夏|立秋|立冬|冬至|夏至|小寒|大寒|雨水|惊蛰|谷雨|小满|芒种|小暑|大暑|处暑|白露|寒露|霜降|小雪|大雪|时令|踏青|祭祖|艾草|粽子|月饼|腊八|春节|元宵|重阳糕|菊花)/.test(normalized)) {
    return "seasonal_health";
  }

  if (/(睡眠|失眠|入睡|睡觉|安眠)/.test(normalized)) {
    return "sleep_improvement";
  }

  // ── Content preset fallbacks ──────

  if (contentPresetId === "chronic_disease_education") {
    return "chronic_hypertension";
  }

  if (contentPresetId === "health_habit_explainer") {
    return "medicine_reminder";
  }

  if (contentPresetId === "mental_wellness") {
    return "cognitive_training";
  }

  if (contentPresetId === "safety_daily_living") {
    return "fall_prevention";
  }

  if (contentPresetId === "industry_insider_reveal") {
    return "industry_supplement";
  }

  return DEFAULT_TOPIC_TEMPLATE_ID;
};

/** Template ID/label pairs for LLM classification prompt */
const TEMPLATE_OPTIONS = TOPIC_TEMPLATES.map((t) => `${t.id}: ${t.label}`).join("\n");

const CLASSIFY_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["templateId"],
  properties: {
    templateId: {
      type: "string",
      enum: TOPIC_TEMPLATES.map((t) => t.id)
    }
  }
} as const;

/**
 * LLM-based topic template classification. More accurate than keyword matching
 * for ambiguous topics. Falls back to keyword matching on error.
 */
export const classifyTopicTemplate = async ({
  idea,
  contentPresetId,
  provider
}: {
  idea: string;
  contentPresetId?: string;
  provider?: "ark" | "openai";
}): Promise<TopicTemplateId> => {
  try {
    const {requestJson} = await import("./openai");
    const result = await requestJson<{templateId: string}>({
      provider: provider ?? (process.env.VIDEO_SCRIPT_PROVIDER === "ark" ? "ark" : "openai"),
      schemaName: "topic_classify",
      schema: CLASSIFY_SCHEMA,
      temperature: 0.1,
      userPrompt: [
        "Classify this video topic into the best matching template. Pick the single most relevant one.",
        "",
        `Topic: ${idea}`,
        "",
        `Available templates:\n${TEMPLATE_OPTIONS}`
      ].join("\n")
    });
    const matched = TOPIC_TEMPLATES.find((t) => t.id === result.templateId);
    if (matched) return matched.id;
  } catch {
    // Fall through to keyword-based inference
  }
  return inferTopicTemplateIdByKeyword({idea, contentPresetId});
};

/** Synchronous inference — uses keyword matching only (for backwards compat) */
export const inferTopicTemplateId = ({
  idea,
  contentPresetId
}: {
  idea: string;
  contentPresetId?: string;
}): TopicTemplateId => {
  return inferTopicTemplateIdByKeyword({idea, contentPresetId});
};

export const resolveTopicTemplateId = ({
  templateId,
  idea,
  contentPresetId
}: {
  templateId?: string;
  idea: string;
  contentPresetId?: string;
}): TopicTemplateId => {
  return (TOPIC_TEMPLATES.find((template) => template.id === templateId)?.id ??
    inferTopicTemplateId({idea, contentPresetId})) as TopicTemplateId;
};

export const buildTopicTemplateBrief = (templateId?: string): string => {
  const template = resolveTopicTemplate(templateId);
  return [
    `Topic template: ${template.label}.`,
    `High-yield angle: ${template.headline}`,
    `Why this works on WeChat Video Channel: ${template.whyItWorks}`,
    `Problem frame: ${template.problemFrame}`,
    `Scene formula:\n- ${template.sceneFormula.join("\n- ")}`,
    `Share cue: ${template.shareCue}`,
    `Prompt checklist: ${template.promptChecklist.join(" / ")}`
  ].join("\n");
};
