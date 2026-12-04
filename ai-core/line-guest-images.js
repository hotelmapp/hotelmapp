import { detectGuestLanguage } from "../guest-language.js";

const pictures = [
  {
    topic: /停車|車位|智[慧惠]街|parking|駐車|주차/iu,
    original: "parking-map.png",
    preview: "parking-map-preview.jpg",
    copy: {
      "zh-TW": "這是停車場地圖。建議優先停地圖下方的 P，位於青海路全國電子逢甲店隔壁，步行到旅店約 3 分鐘。上方的 P 是智惠街配合停車場，請依櫃檯引導停放。",
      en: "Here’s the parking map. We recommend the lower P, next to All Nation Electronics Fengjia on Qinghai Road, about a 3-minute walk from the hotel. The upper P is our partner lot on Zhihui Street. Please follow the front desk’s directions.",
      ja: "駐車場マップです。青海路の全國電子逢甲店の隣にある下側のPがおすすめです。当館まで徒歩約3分です。上側のPは智惠街の提携駐車場です。",
      ko: "주차장 지도입니다. 호텔에서 도보 약 3분 거리인 칭하이로 전자제품 매장 옆의 아래쪽 P를 추천합니다. 위쪽 P는 즈후이제 제휴 주차장입니다."
    }
  },
  {
    topic: /早餐|早午餐|breakfast|brunch|朝食|조식/iu,
    original: "breakfast-menu.jpg",
    preview: "breakfast-menu-preview.jpg",
    copy: {
      "zh-TW": "這是我們的早餐展示菜單，可以點開看四款套餐的照片。實際餐點以當天供應為準喔。",
      en: "Here’s our breakfast menu. Tap it to see photos of the four sets. The available dishes may vary by day.",
      ja: "朝食メニューです。画像をタップすると4種類のセットの写真をご覧いただけます。内容は当日のメニューをご確認ください。",
      ko: "조식 메뉴입니다. 이미지를 누르면 네 가지 세트의 사진을 볼 수 있어요. 실제 메뉴는 당일 제공되는 메뉴를 확인해 주세요."
    }
  }
];

const visualRequest = /照片|相片|圖片|圖檔|地圖|菜單|餐牌|\bphotos?\b|\bpictures?\b|\bimages?\b|\bmaps?\b|\bmenu\b|写真|地図|メニュー|사진|지도|메뉴/iu;

export function lineGuestImageReply(message, env) {
  if (!visualRequest.test(message)) return null;
  const selected = pictures.filter(picture => picture.topic.test(message));
  if (!selected.length) return null;

  // Use the production alias so LINE can fetch images without preview authentication.
  const host = env.VERCEL_PROJECT_PRODUCTION_URL || env.VERCEL_URL;
  if (!host || !/^[a-z0-9.-]+\.[a-z]{2,}$/iu.test(host)) return null;
  const base = `https://${host}/guest-images/`;
  const language = detectGuestLanguage(message);
  return {
    answer: selected.map(picture => picture.copy[language] || picture.copy["zh-TW"]).join("\n\n"),
    messages: selected.map(({ original, preview }) => ({
      type: "image",
      originalContentUrl: base + original,
      previewImageUrl: base + preview
    }))
  };
}
