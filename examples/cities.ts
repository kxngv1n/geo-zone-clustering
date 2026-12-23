import { readFileSync } from "node:fs";
import type { Poi, ZoneLabel } from "../src/types.ts";

/**
 * Hand-written zone names from the original itinerary engine. They are only LABEL CANDIDATES:
 * the clusters decide where zones are. Japanese names are added as tokens because the
 * OSM data keeps original-script names (transliteration is why hand-written
 * names never matched POI names: "캠든" vs "캠던 마켓").
 */
export const CITIES: Record<string, { file: string; labels: ZoneLabel[] }> = {
  서울: {
    file: "seoul",
    labels: [
      { name: "종로/광화문", tokens: ["종로", "광화문", "경복궁", "인사동"] },
      { name: "홍대/연남", tokens: ["홍대", "홍익", "연남", "합정", "망원"] },
      { name: "강남/잠실", tokens: ["강남", "잠실", "삼성", "코엑스", "롯데월드"] },
      { name: "이태원/한남", tokens: ["이태원", "한남", "용산", "남산"] },
      { name: "성수/건대", tokens: ["성수", "건대", "건국", "서울숲"] },
    ],
  },
  부산: {
    file: "busan",
    labels: [
      { name: "해운대/광안리", tokens: ["해운대", "광안", "동백", "마린시티"] },
      { name: "남포동/광복", tokens: ["남포", "광복", "자갈치", "용두산"] },
      { name: "감천/송도", tokens: ["감천", "송도", "암남"] },
      { name: "서면/전포", tokens: ["서면", "전포", "부전"] },
      { name: "기장/해동", tokens: ["기장", "해동", "용궁사"] },
    ],
  },
  도쿄: {
    file: "tokyo",
    labels: [
      { name: "신주쿠/시부야", tokens: ["신주쿠", "新宿", "시부야", "渋谷"] },
      { name: "아사쿠사/우에노", tokens: ["아사쿠사", "浅草", "우에노", "上野"] },
      { name: "하라주쿠/오모테산도", tokens: ["하라주쿠", "原宿", "오모테산도", "表参道", "明治神宮"] },
      { name: "아키하바라/도쿄역", tokens: ["아키하바라", "秋葉原", "도쿄역", "東京駅", "丸の内", "日本橋"] },
      { name: "오다이바/시나가와", tokens: ["오다이바", "台場", "시나가와", "品川"] },
    ],
  },
  오사카: {
    file: "osaka",
    labels: [
      { name: "도톤보리/난바", tokens: ["도톤보리", "道頓堀", "난바", "難波", "なんば"] },
      { name: "우메다/기타", tokens: ["우메다", "梅田"] },
      { name: "신세카이/덴노지", tokens: ["신세카이", "新世界", "덴노지", "天王寺", "通天閣"] },
      { name: "아메리카무라/호리에", tokens: ["アメリカ村", "堀江", "心斎橋"] },
      { name: "베이에리어/오사카성", tokens: ["오사카성", "大阪城", "天保山", "海遊館"] },
    ],
  },
};

export function loadCity(file: string): Poi[] {
  return JSON.parse(readFileSync(new URL(`../data/${file}.json`, import.meta.url), "utf8"));
}
