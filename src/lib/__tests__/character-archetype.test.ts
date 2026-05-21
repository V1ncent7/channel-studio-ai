import {describe, it, expect} from "vitest";
import {
  CHARACTER_ARCHETYPES,
  pickCharacterArchetype,
  type CharacterArchetypeId
} from "../character-workshop";

describe("CHARACTER_ARCHETYPES registry", () => {
  it("has at least 6 archetypes covering both genders", () => {
    const ids = Object.keys(CHARACTER_ARCHETYPES) as CharacterArchetypeId[];
    expect(ids.length).toBeGreaterThanOrEqual(6);
    const genders = new Set(ids.map((id) => CHARACTER_ARCHETYPES[id].gender));
    expect(genders.has("女性")).toBe(true);
    expect(genders.has("男性")).toBe(true);
  });

  it("every archetype has the required shape", () => {
    for (const archetype of Object.values(CHARACTER_ARCHETYPES)) {
      expect(archetype.id).toBeTruthy();
      expect(archetype.label).toBeTruthy();
      expect(["女性", "男性"]).toContain(archetype.gender);
      expect(archetype.ageRangeHint).toMatch(/\d+-\d+岁/);
      expect(archetype.appearanceHint.length).toBeGreaterThan(10);
      expect(archetype.clothingHint.length).toBeGreaterThan(5);
      expect(archetype.settingHint.length).toBeGreaterThan(5);
    }
  });
});

describe("pickCharacterArchetype — deterministic routing", () => {
  it("routes walking/knee topics to the robust elder man", () => {
    expect(pickCharacterArchetype("散步护膝", "health_habit_explainer")).toBe(
      "robust_elder_man"
    );
    expect(pickCharacterArchetype("老人走路膝盖疼", "safety_daily_living")).toBe(
      "robust_elder_man"
    );
  });

  it("routes peer-circle cues to the vibrant elder woman", () => {
    expect(pickCharacterArchetype("广场舞前3个拉伸", "health_habit_explainer")).toBe(
      "robust_elder_man"
    ); // "拉伸" wins over "广场舞" — movement archetype
    expect(pickCharacterArchetype("老姐妹聚会常聊的养生偏方", "health_habit_explainer")).toBe(
      "vibrant_elder_woman"
    );
  });

  it("routes knowledge/scholar topics to scholarly_elder_man", () => {
    expect(pickCharacterArchetype("记性差防痴呆3件事", "health_habit_explainer")).toBe(
      "scholarly_elder_man"
    );
    expect(pickCharacterArchetype("老祖宗留下的养生智慧", "health_habit_explainer")).toBe(
      "scholarly_elder_man"
    );
  });

  it("routes seasonal topics to seasoned_elder_woman", () => {
    expect(pickCharacterArchetype("谷雨养生三件事", "health_habit_explainer")).toBe(
      "seasoned_elder_woman"
    );
    expect(pickCharacterArchetype("清明节气出行安全", "safety_daily_living")).toBe(
      "seasoned_elder_woman"
    );
  });

  it("routes kitchen/diet topics to caring_elder_woman", () => {
    expect(pickCharacterArchetype("这5种菜伤肾又伤胃", "health_habit_explainer")).toBe(
      "caring_elder_woman"
    );
    expect(pickCharacterArchetype("老人补钙吃什么", "health_habit_explainer")).toBe(
      "caring_elder_woman"
    );
  });

  it("routes middle-aged / 50+ cues to active_middle_aged_man", () => {
    expect(pickCharacterArchetype("50岁后要警惕的3个信号", "chronic_disease_education")).toBe(
      "active_middle_aged_man"
    );
  });

  it("is deterministic — same input yields same archetype", () => {
    const a = pickCharacterArchetype("老人补钙避坑", "health_habit_explainer");
    const b = pickCharacterArchetype("老人补钙避坑", "health_habit_explainer");
    expect(a).toBe(b);
  });

  it("distributes unrouted topics across all archetypes (not always female)", () => {
    // A set of neutral topics with no keyword hits — verify hash rotation
    // produces at least two different genders across them.
    const neutralTopics = [
      "一个很普通的健康话题",
      "随便一个主题A",
      "随便一个主题B",
      "随便一个主题C",
      "完全无关的随机话题甲",
      "完全无关的随机话题乙"
    ];
    const genders = new Set<string>();
    for (const topic of neutralTopics) {
      const archetype = CHARACTER_ARCHETYPES[pickCharacterArchetype(topic, "")];
      genders.add(archetype.gender);
    }
    expect(genders.size).toBeGreaterThanOrEqual(2);
  });
});
