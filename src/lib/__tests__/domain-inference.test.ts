import {describe, it, expect} from "vitest";
import "../../domains/bootstrap";
import {listDomains, DEFAULT_DOMAIN_ID} from "../../domains";
import {inferDomainFromIdea, scoreDomainForIdea} from "../domain-inference";

describe("domain-inference", () => {
  const domains = listDomains();

  const inferIdea = (idea: string) =>
    inferDomainFromIdea(idea, domains, DEFAULT_DOMAIN_ID);

  it("routes grandparenting topics to retirement-life, not senior-life", () => {
    const result = inferIdea(
      "拒绝中国式带孙，我是奶奶/姥姥，更是我自己。探讨老年人是否应该无条件帮子女带孩子"
    );
    expect(result.domainId).toBe("retirement-life");
    expect(result.confidence).toBeGreaterThan(0.3);
  });

  it("routes cooking topics to family-cooking", () => {
    const result = inferIdea("番茄牛腩面的家常做法，一锅出 30 分钟搞定");
    expect(result.domainId).toBe("family-cooking");
  });

  it("routes anti-scam topics to anti-scam", () => {
    const result = inferIdea("扫码送鸡蛋背后的反诈套路拆解，家里人必看");
    expect(result.domainId).toBe("anti-scam");
  });

  it("routes mobile-tutor topics to mobile-tutor", () => {
    const result = inferIdea("教爸妈用微信视频通话，3 步学会不求人");
    expect(result.domainId).toBe("mobile-tutor");
  });

  it("routes seasonal health topics to senior-life", () => {
    const result = inferIdea("谷雨这周膝盖总酸，3 招护膝避免摔跤");
    expect(result.domainId).toBe("senior-life");
  });

  it("falls back to default domain when no signal is present", () => {
    const result = inferIdea("随便说点什么");
    expect(result.confidence).toBeLessThan(0.2);
    expect(result.domainId).toBe(DEFAULT_DOMAIN_ID);
  });

  it("ranks all domains and surfaces alternatives", () => {
    const result = inferIdea(
      "退休后真正有底气的晚年，守住老本、定期运动、清理无用社交"
    );
    expect(result.ranking.length).toBe(domains.length);
    expect(result.ranking[0].score).toBeGreaterThanOrEqual(result.ranking[1].score);
  });

  it("scoreDomainForIdea returns non-negative scores", () => {
    for (const d of domains) {
      const {score} = scoreDomainForIdea("早上护膝散步", d);
      expect(score).toBeGreaterThanOrEqual(0);
    }
  });
});
